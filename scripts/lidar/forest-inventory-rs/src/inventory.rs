//! Numeric plot operations. Coordinates are planar metres and azimuth is clockwise from north.
use super::Result;
pub fn region(bec: &str) -> Option<char> {
    match bec {
        "CDF" | "CWH" | "MH" | "CMA" => Some('C'),
        "AT" | "PP" | "BWBS" | "ESSF" | "ICH" | "BG" | "IDF" | "MS" | "SBPS" | "SBS" | "SWB"
        | "IMA" | "BAFA" => Some('I'),
        _ => None,
    }
}
pub fn stem_xy(bearing: f64, distance: f64) -> Result<(f64, f64)> {
    if !bearing.is_finite() || !distance.is_finite() || distance < 0. {
        return Err("invalid bearing or distance");
    }
    let (s, c) = bearing.to_radians().sin_cos();
    Ok((distance * s, distance * c))
}
pub fn dbh_class(d: f64, interval: f64, max: f64) -> Result<f64> {
    if !(d.is_finite() && d >= 0. && interval > 0. && max.is_finite() && max >= interval) {
        return Err("invalid diameter class");
    }
    let d = if d > max - interval / 2. + super::EPS {
        max
    } else {
        d
    };
    // FAIBBase 2.0.0 returns class zero below the first half-interval.
    // The last data.table expression in DBHClassifier does not clamp this to one.
    Ok(((d + interval / 2.) / interval).floor() * interval)
}
/// None for fixed area. Variable radius plots need a positive tree basal area.
pub fn per_ha(
    blow_up: f64,
    tree_weight: f64,
    plot_weight: f64,
    basal_m2: Option<f64>,
) -> Result<f64> {
    let divisor = basal_m2.unwrap_or(1.);
    if !(divisor.is_finite()
        && divisor > 0.
        && [blow_up, tree_weight, plot_weight]
            .iter()
            .all(|v| v.is_finite() && *v >= 0.))
    {
        return Err("invalid plot factor");
    }
    Ok(blow_up * tree_weight * plot_weight / divisor)
}
pub fn annual_growth(
    d_cm: f64,
    inc_mm: f64,
    years: f64,
    bark_mm: Option<f64>,
) -> Result<Option<f64>> {
    let bark = bark_mm.unwrap_or(0.05);
    if ![d_cm, inc_mm, years, bark].iter().all(|n| n.is_finite())
        || d_cm <= 0.
        || inc_mm < 0.
        || years <= 0.
        || bark < 0.
    {
        return Err("invalid growth data");
    }
    let radius = d_cm / 2. - bark / 10.;
    let past = radius - inc_mm / 10.;
    let past = if past > -0.001 { past.abs() } else { past };
    Ok(if past <= 0. || inc_mm == 0. {
        None
    } else {
        Some(((radius / past).powi(2)).powf(1. / years) - 1.)
    })
}
/// Area-weighted through-zero calibration of canopy predictor to field m³/ha.
pub fn slope(plots: &[(f64, f64, f64)]) -> Result<f64> {
    let (mut xy, mut xx) = (0., 0.);
    for &(ha, x, y) in plots {
        if !(ha > 0. && x >= 0. && y >= 0. && ha.is_finite() && x.is_finite() && y.is_finite()) {
            return Err("invalid calibration row");
        }
        xy += ha * x * y;
        xx += ha * x * x;
    }
    if xx == 0. {
        return Err("no canopy support");
    }
    Ok(xy / xx)
}

/// Reference observations grouped by BEC zone and 2 m height class.
/// DBH counts refer to <12.5, [12.5,17.5), [17.5,25), [25,30), [30,35), >=35 cm.
#[derive(Debug)]
pub struct HeightBin {
    pub zone: String,
    pub lower_m: f64,
    pub sum_dbh: f64,
    pub counts: [u64; 6],
}
#[derive(Debug)]
pub struct DiameterEstimate {
    pub mean_cm: f64,
    pub shares: [f64; 6],
    pub pooled: bool,
}
/// Smooth measured heights with a 1.5 m Gaussian bandwidth. Use the full pool
/// for sparse zones. The support is a kernel weight, not a count of independent plots.
pub fn estimate(bins: &[HeightBin], zone: &str, height: f64) -> Result<DiameterEstimate> {
    if !(5.0..=90.0).contains(&height) || zone.is_empty() {
        return Err("invalid height or zone");
    }
    for pooled in [false, true] {
        let mut mass = [0.; 6];
        let mut sum = 0.;
        for bin in bins {
            if !pooled && bin.zone != zone {
                continue;
            }
            if !bin.lower_m.is_finite() || !bin.sum_dbh.is_finite() || bin.sum_dbh <= 0. {
                return Err("bad calibration bin");
            }
            let weight = (-0.5 * ((bin.lower_m + 1. - height) / 1.5).powi(2)).exp();
            for (x, n) in mass.iter_mut().zip(bin.counts) {
                *x += weight * n as f64
            }
            sum += weight * bin.sum_dbh;
        }
        let support = mass.iter().sum::<f64>();
        if support >= 30. {
            return Ok(DiameterEstimate {
                mean_cm: sum / support,
                shares: mass.map(|x| x / support),
                pooled,
            });
        }
    }
    Err("insufficient measured height support")
}

/// A measured tree or a crown proxy. Size must use the same units across a plot.
#[derive(Clone, Copy, Debug)]
pub struct Neighbour<'a> {
    pub x: f64,
    pub y: f64,
    pub size: f64,
    pub species: &'a str,
}

/// Adapted from FAIBBase HegyiCICalculator. One plot per call. Intra- and
/// interspecific sums in input order. Callers supply a complete neighbourhood,
/// including adjacent buffers if needed. Use a common code for unknown species.
pub fn hegyi(
    trees: &[Neighbour<'_>],
    radius: f64,
    distance_weight: f64,
    size_weight: f64,
) -> Result<Vec<[f64; 2]>> {
    use std::collections::HashMap;
    if !(radius.is_finite()
        && radius > 0.
        && distance_weight.is_finite()
        && size_weight.is_finite())
    {
        return Err("invalid competition parameters");
    }
    let mut grid: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    let key = |t: &Neighbour<'_>| ((t.x / radius).floor() as i64, (t.y / radius).floor() as i64);
    let mut min = f64::INFINITY;
    let mut max = 0f64;
    for (i, t) in trees.iter().enumerate() {
        if !(t.size.is_finite()
            && t.size > 0.
            && (t.x / radius).abs() < 1e15
            && (t.y / radius).abs() < 1e15
            && !t.species.is_empty())
        {
            return Err("invalid competition tree");
        }
        min = min.min(t.size);
        max = max.max(t.size);
        grid.entry(key(t)).or_default().push(i);
    }
    if size_weight != 0. && min == max {
        return Err("nonzero scaling requires variable tree sizes");
    }
    let mut values = Vec::with_capacity(trees.len());
    for (i, t) in trees.iter().enumerate() {
        let (u, v) = key(t);
        let mut sums = [0.; 2];
        for x in (u - 1)..=(u + 1) {
            for y in (v - 1)..=(v + 1) {
                let Some(indices) = grid.get(&(x, y)) else {
                    continue;
                };
                for &j in indices {
                    if i == j {
                        continue;
                    }
                    let q = trees[j];
                    let distance = (q.x - t.x).hypot(q.y - t.y);
                    if distance <= radius {
                        sums[usize::from(t.species != q.species)] +=
                            q.size / (t.size * (distance + 0.01).powf(distance_weight));
                    }
                }
            }
        }
        if size_weight != 0. {
            let factor = ((max - t.size - (max - min).ln()) * size_weight).exp();
            for k in &mut sums {
                *k *= factor;
            }
        }
        if sums.iter().any(|k| !k.is_finite()) {
            return Err("competition overflow");
        }
        values.push(sums);
    }
    Ok(values)
}
