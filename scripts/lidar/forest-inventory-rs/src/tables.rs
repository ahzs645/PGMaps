//! Typed equivalents of FAIBBase table and remeasurement helpers.
//! Each history belongs to one subject. Each survey time must be unique.
use crate::{Result, EPS};
use std::collections::{BTreeMap, BTreeSet};
pub fn append_text(first: &str, previous: Option<&str>) -> String {
    previous.map_or_else(|| first.to_owned(), |s| format!("{s}\n\n{first}"))
}
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Gap {
    Middle,
    Tail,
}
fn history(obs: &[(i32, bool)]) -> Result<BTreeMap<i32, bool>> {
    let t: BTreeMap<_, _> = obs.iter().copied().collect();
    if t.len() != obs.len() || t.is_empty() {
        return Err("empty history or duplicate measurement");
    }
    Ok(t)
}
/// Status true means dead.
pub fn check_ld(obs: &[(i32, bool)]) -> Result<bool> {
    let mut dead = false;
    for (_, status) in history(obs)? {
        if dead && !status {
            return Ok(false);
        }
        dead = status
    }
    Ok(true)
}
pub fn missing(
    obs: &[(i32, bool)],
    intended: &[i32],
    stop_at_death: bool,
) -> Result<Vec<(i32, Gap)>> {
    let h = history(obs)?;
    if stop_at_death && !check_ld(obs)? {
        return Err("invalid transition after death");
    }
    let s: BTreeSet<_> = intended.iter().copied().collect();
    if s.is_empty() || s.len() != intended.len() {
        return Err("empty or duplicate schedule");
    }
    let first = *h.keys().next().unwrap();
    let last = *h.keys().next_back().unwrap();
    let cutoff = if stop_at_death {
        h.iter().find(|(_, v)| **v).map(|(n, _)| *n)
    } else {
        None
    };
    Ok(s.into_iter()
        .filter(|&t| t >= first && cutoff.is_none_or(|d| t <= d) && !h.contains_key(&t))
        .map(|t| (t, if t > last { Gap::Tail } else { Gap::Middle }))
        .collect())
}
#[derive(Debug, Clone, Copy)]
pub enum Tolerance {
    Both,
    Either,
    Absolute,
    Relative,
}
#[derive(Debug, PartialEq)]
pub enum Check {
    First,
    Pass,
    Missing,
    Tolerance,
    Rate,
}
#[derive(Debug)]
pub struct SizeCheck {
    pub time: f64,
    pub abs: Option<f64>,
    pub relative: Option<f64>,
    pub rate: Option<f64>,
    pub status: Check,
}
pub fn sizes(
    history: &[(f64, Option<f64>)],
    increase: bool,
    method: Tolerance,
    abs: f64,
    rel: f64,
    max_rate: Option<f64>,
) -> Result<Vec<SizeCheck>> {
    if ![abs, rel].iter().all(|x| x.is_finite() && *x >= 0.)
        || max_rate.is_some_and(|x| !x.is_finite() || x < 0.)
        || history
            .iter()
            .any(|&(t, d)| !t.is_finite() || d.is_some_and(|x| !x.is_finite() || x < 0.))
    {
        return Err("invalid sizes or tolerances");
    }
    let mut v = history.to_vec();
    v.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut result = vec![];
    for (i, &(time, size)) in v.iter().enumerate() {
        let mut row = SizeCheck {
            time,
            abs: None,
            relative: None,
            rate: None,
            status: Check::First,
        };
        if i > 0 {
            let (prev, d) = v[i - 1];
            if time == prev {
                return Err("duplicate measurement time");
            }
            row.status = if size.is_none() {
                Check::Missing
            } else {
                Check::Pass
            };
            if let (Some(a), Some(b)) = (d, size) {
                let delta = b - a;
                let r = delta / a;
                let rate = delta / (time - prev);
                let dir = if increase { 1. } else { -1. };
                row.abs = Some(delta);
                row.relative = (!r.is_nan()).then_some(r);
                row.rate = Some(rate);
                let x = dir * delta <= -abs + EPS;
                let y = dir * r <= -rel + EPS;
                if match method {
                    Tolerance::Both => x && y,
                    Tolerance::Either => x || y,
                    Tolerance::Absolute => x,
                    Tolerance::Relative => y,
                } {
                    row.status = Check::Tolerance
                }
                if max_rate.is_some_and(|lim| dir * rate > lim + EPS) {
                    row.status = Check::Rate
                }
            }
        }
        result.push(row);
    }
    Ok(result)
}
pub type Row = BTreeMap<String, Option<String>>;
#[derive(Clone, Copy)]
pub enum Join {
    Inner,
    Left,
    Right,
    Outer,
}
/// Merge matching key combinations. An explicit missing right value is an update.
pub fn merge_update(
    x: &[Row],
    y: &[Row],
    keys: &[&str],
    join: Join,
    update: bool,
) -> Result<Vec<Row>> {
    if keys.is_empty() {
        return Err("no join keys");
    }
    let make_key = |r: &Row| {
        keys.iter()
            .map(|&k| r.get(k).cloned().ok_or("missing key column"))
            .collect::<Result<Vec<_>>>()
    };
    let cols = |t: &[Row]| {
        t.iter()
            .flat_map(|r| r.keys().cloned())
            .filter(|s| !keys.contains(&s.as_str()))
            .collect::<BTreeSet<_>>()
    };
    let (a, b) = (cols(x), cols(y));
    let mut table = BTreeMap::new();
    for (i, t) in [x, y].into_iter().enumerate() {
        for r in t {
            table
                .entry(make_key(r)?)
                .or_insert_with(|| [Vec::new(), Vec::new()])[i]
                .push(r);
        }
    }
    let mut out = vec![];
    for (key, [left, right]) in table {
        if left.is_empty() && !matches!(join, Join::Right | Join::Outer)
            || right.is_empty() && !matches!(join, Join::Left | Join::Outer)
        {
            continue;
        }
        for i in 0..left.len().max(1) {
            for j in 0..right.len().max(1) {
                let mut row = keys
                    .iter()
                    .zip(&key)
                    .map(|(&k, v)| (k.to_owned(), v.clone()))
                    .collect::<Row>();
                for (set, other, r, suffix) in
                    [(&a, &b, left.get(i), "x"), (&b, &a, right.get(j), "y")]
                {
                    for k in set {
                        let field = if !update && other.contains(k) {
                            format!("{k}.{suffix}")
                        } else {
                            k.clone()
                        };
                        if update && row.contains_key(k) && r.is_none() {
                            continue;
                        }
                        row.insert(field, r.and_then(|v| v.get(k)).cloned().flatten());
                    }
                }
                out.push(row);
            }
        }
    }
    Ok(out)
}
#[derive(Debug)]
pub struct Fit {
    pub coefficients: Vec<f64>,
    pub rss: f64,
    pub n: usize,
}
/// Grouped ordinary least squares by Householder QR. Pass a column of ones for an intercept.
/// A group key may contain multiple columns. Factor coding belongs to the caller.
pub fn lm_group<K: Ord + Clone>(data: &[(K, Vec<f64>, f64)]) -> Result<BTreeMap<K, Fit>> {
    let mut sets: BTreeMap<K, Vec<Vec<f64>>> = BTreeMap::new();
    let p = data.first().ok_or("no observations")?.1.len();
    for (g, row, y) in data {
        if row.len() != p || p == 0 || !row.iter().all(|x| x.is_finite()) || !y.is_finite() {
            return Err("invalid regression data");
        }
        let mut v = row.clone();
        v.push(*y);
        sets.entry(g.clone()).or_default().push(v);
    }
    let mut fits = BTreeMap::new();
    for (g, mut m) in sets {
        let n = m.len();
        if n < p {
            return Err("too few observations");
        }
        for j in 0..p {
            let mut u: Vec<_> = m[j..].iter().map(|r| r[j]).collect();
            let norm = u.iter().fold(0f64, |a, &b| a.hypot(b));
            if norm <= 1e-12 {
                return Err("singular regression");
            }
            u[0] += norm.copysign(u[0]);
            let d = u.iter().map(|v| v * v).sum::<f64>();
            for k in j..=p {
                let factor = 2. * u.iter().zip(&m[j..]).map(|(x, r)| x * r[k]).sum::<f64>() / d;
                for (v, r) in u.iter().zip(&mut m[j..]) {
                    r[k] -= factor * v
                }
            }
        }
        let mut coefficients = vec![0.; p];
        for j in (0..p).rev() {
            coefficients[j] =
                (m[j][p] - (j + 1..p).map(|i| m[j][i] * coefficients[i]).sum::<f64>()) / m[j][j]
        }
        if !coefficients.iter().all(|x| x.is_finite()) {
            return Err("unstable regression");
        }
        fits.insert(
            g,
            Fit {
                coefficients,
                rss: m[p..].iter().map(|r| r[p] * r[p]).sum(),
                n,
            },
        );
    }
    Ok(fits)
}
