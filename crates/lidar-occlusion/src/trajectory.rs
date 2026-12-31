//! Local line intersection for multi-return airborne LiDAR.
//! Uses a least-squares sensor position per short time interval, not scan angles.
use crate::{geometry::*, Return};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Key {
    pub source: u16,
    pub channel: u8,
    pub time: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct Estimate {
    pub key: Key,
    pub origin: Point,
    pub support: usize,
    /// RMS distance from the fitted position to the supporting beam lines.
    pub rms: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct Beam {
    pub key: Key,
    pub origin: Point,
    pub last: Point,
    pub ground: bool,
}
#[derive(Default)]
pub struct Reconstruction {
    pub track: Vec<Estimate>,
    pub beams: Vec<Beam>,
    pub groups: usize,
    pub incomplete: usize,
}

// Allow for the beam footprint and LAS rounding when comparing measured echoes.
// This distance is local to the pulse, unlike the residual at aircraft height.
fn near_segment(echo: Point, start: Point, end: Point) -> bool {
    const ECHO_TOLERANCE_M: f64 = 1.0;
    closest_segments(start, end, echo, echo)
        .is_ok_and(|(nearest, _)| length(sub(nearest, echo)) <= ECHO_TOLERANCE_M)
}

struct Pulse {
    key: Key,
    first: Point,
    last: Point,
    ground: bool,
}
impl Pulse {
    fn from_group(group: &[Return]) -> Option<Self> {
        let first = group[0];
        let last = group.last()?;
        // A crop may remove part of a pulse. Never treat the last remaining
        // echo as the true last return without the LAS numbering to prove it.
        if group.len() != first.count as usize
            || group
                .iter()
                .enumerate()
                .any(|(i, p)| p.number as usize != i + 1 || p.count != first.count)
            || group.windows(2).any(|w| w[0].xyz[2] < w[1].xyz[2])
            || (group.len() > 2
                && group[1..group.len() - 1]
                    .iter()
                    .any(|p| !near_segment(p.xyz, first.xyz, last.xyz)))
        {
            return None;
        }
        Some(Self {
            key: first.key,
            first: first.xyz,
            last: last.xyz,
            ground: last.ground,
        })
    }
    fn line(&self) -> Option<Line> {
        let d = sub(self.first, self.last);
        let n = length(d);
        // Short baselines magnify coordinate quantization at aircraft height.
        if n < 1.0 || d[2] < 0.25 * n {
            return None;
        }
        Some(Line {
            at: self.first,
            unit: d.map(|v| v / n),
            time: self.key.time,
        })
    }
}

#[derive(Clone, Copy)]
struct Line {
    at: Point,
    unit: Point,
    time: f64,
}
impl Line {
    fn miss(&self, p: Point) -> f64 {
        let v = sub(p, self.at);
        length(offset(v, self.unit, -dot(v, self.unit)))
    }
}

// Each line contributes its perpendicular projection I - uuᵀ. Center first so
// a large map northing does not affect the fit. Reject nearly parallel beams.
fn intersection(lines: &[Line]) -> Option<Point> {
    if lines.len() < 4 {
        return None;
    }
    let anchor = lines[0].at;
    let mut m = [[0.0; 4]; 3];
    for line in lines {
        let u = line.unit;
        let v = sub(line.at, anchor);
        let r = offset(v, u, -dot(u, v));
        for i in 0..3 {
            for j in 0..3 {
                m[i][j] += f64::from(i == j) - u[i] * u[j];
            }
            m[i][3] += r[i];
        }
    }
    // Gaussian elimination with partial pivoting.
    for i in 0..3 {
        let mut k = i;
        for j in i + 1..3 {
            if m[j][i].abs() > m[k][i].abs() {
                k = j;
            }
        }
        m.swap(i, k);
        let pivot = m[i][i];
        if pivot.abs() < 1e-4 * lines.len() as f64 {
            return None;
        }
        for c in &mut m[i] {
            *c /= pivot;
        }
        let row = m[i];
        for (j, r) in m.iter_mut().enumerate() {
            if i == j {
                continue;
            }
            let v = r[i];
            for c in i..4 {
                r[c] -= v * row[c];
            }
        }
    }
    Some(std::array::from_fn(|i| anchor[i] + m[i][3]))
}

const MAX_MISS: f64 = 3.0;
fn fit(pulses: &[Pulse]) -> Option<Estimate> {
    let candidates: Vec<_> = pulses.iter().filter_map(Pulse::line).collect();
    let mut lines = candidates.clone();
    let mut origin = intersection(&lines)?;
    // Trim gross outliers before enforcing the absolute residual limit.
    for round in 0..3 {
        let mut misses: Vec<_> = lines.iter().map(|l| l.miss(origin)).collect();
        let mid = misses.len() / 2;
        let median = *misses.select_nth_unstable_by(mid, f64::total_cmp).1;
        let mut cutoff = (median * 3.0).max(0.1);
        if round >= 1 {
            cutoff = cutoff.min(MAX_MISS);
        }
        // A line rejected by the initial biased fit may agree with the refined one.
        lines.clear();
        lines.extend(
            candidates
                .iter()
                .copied()
                .filter(|l| l.miss(origin) <= cutoff),
        );
        origin = intersection(&lines)?;
    }
    // The last refit can shift a residual just past the limit.
    for _ in 0..3 {
        let n = lines.len();
        lines.retain(|l| l.miss(origin) <= MAX_MISS);
        if lines.len() == n {
            break;
        }
        origin = intersection(&lines)?;
    }
    let n = lines.len() as f64;
    let start = lines[0].time;
    let time = start + lines.iter().map(|l| l.time - start).sum::<f64>() / n;
    if !valid(origin)
        || lines
            .iter()
            .any(|l| origin[2] <= l.at[2] || l.miss(origin) > MAX_MISS)
    {
        return None;
    }
    let rms = (lines.iter().map(|l| l.miss(origin).powi(2)).sum::<f64>() / n).sqrt();
    Some(Estimate {
        key: Key {
            time,
            ..pulses[0].key
        },
        origin,
        support: lines.len(),
        rms,
    })
}

fn estimate_source(pulses: &[Pulse], window: f64, out: &mut Reconstruction) {
    let start = out.track.len();
    let mut rest = pulses;
    while let Some(p) = rest.first() {
        let end = rest.partition_point(|q| q.key.time - p.key.time < window);
        if let Some(f) = fit(&rest[..end]) {
            out.track.push(f);
        }
        rest = &rest[end..];
    }
    let track = &out.track[start..];
    for p in pulses {
        let t = p.key.time;
        let right = track.partition_point(|s| s.key.time < t);
        let before = right.checked_sub(1).map(|i| &track[i]);
        let after = track.get(right);
        let origin = match (before, after) {
            (Some(a), Some(b)) if b.key.time - a.key.time <= 2.0 * window => {
                let fraction = (t - a.key.time) / (b.key.time - a.key.time);
                offset(a.origin, sub(b.origin, a.origin), fraction)
            }
            (Some(a), _) if t - a.key.time <= window * 0.5 => a.origin,
            (_, Some(b)) if b.key.time - t <= window * 0.5 => b.origin,
            _ => continue,
        };
        // A short or shallow baseline can borrow an origin only if its first
        // echo agrees with the resulting ray. Single returns need no such check.
        let consistent = match p.line() {
            Some(line) => line.miss(origin) <= MAX_MISS,
            None => p.first == p.last || near_segment(p.first, origin, p.last),
        };
        if origin[2] <= p.first[2] || !consistent {
            continue;
        }
        out.beams.push(Beam {
            key: p.key,
            origin,
            last: p.last,
            ground: p.ground,
        });
    }
}

/// Sort by scanner and emission time. A complete single return can be traced
/// near a fitted track but cannot constrain that track by itself.
pub fn reconstruct(returns: &[Return], window: f64) -> Result<Reconstruction, &'static str> {
    if !(0.001..=2.0).contains(&window) {
        return Err("Use a fit window between 0.001 and 2 seconds");
    }
    if returns.is_empty()
        || returns.iter().any(|p| {
            !valid(p.xyz)
                || !p.key.time.is_finite()
                || p.key.time.abs() > 1e12
                || p.key.channel > 3
                || p.number == 0
                || p.number > p.count
                || p.count > 15
        })
    {
        return Err(
            "Expected finite metre coordinates, GPS time and valid LAS return numbers and channels",
        );
    }
    let mut sorted = returns.to_vec();
    sorted.sort_unstable_by(|a, b| {
        (a.key.source, a.key.channel)
            .cmp(&(b.key.source, b.key.channel))
            .then_with(|| a.key.time.partial_cmp(&b.key.time).unwrap())
            .then(a.number.cmp(&b.number))
    });
    let mut out = Reconstruction::default();
    let mut pulses = Vec::new();
    for group in sorted.chunk_by(|a, b| a.key == b.key) {
        out.groups += 1;
        if let Some(p) = Pulse::from_group(group) {
            pulses.push(p);
        } else {
            out.incomplete += 1;
        }
    }
    for strip in
        pulses.chunk_by(|a, b| a.key.source == b.key.source && a.key.channel == b.key.channel)
    {
        estimate_source(strip, window, &mut out);
    }
    if out.beams.is_empty() {
        return Err("No supported beams. Check GPS times, complete pulse numbering and scan angles. Need at least four distinct, nonparallel multi-return pulses per window with ≥1 m separation.");
    }
    Ok(out)
}
