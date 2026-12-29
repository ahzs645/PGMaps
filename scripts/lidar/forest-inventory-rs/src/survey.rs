//! Planar field sampling. Points are (east,north) in metres. Angles clockwise from north.
use crate::{inventory::stem_xy, Result, EPS};
use std::f64::consts::{PI, TAU};
pub type Point = (f64, f64);
pub fn grow_season(
    year: i32,
    month: u32,
    day: u32,
    start: (u32, u32),
    end: (u32, u32),
) -> Result<f64> {
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let lengths = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    let ordinal = |(m, d): (u32, u32)| -> Result<f64> {
        if !(1..=12).contains(&m) || d == 0 || d > lengths[m as usize - 1] {
            return Err("invalid calendar day");
        }
        Ok((lengths[..m as usize - 1].iter().sum::<u32>() + d) as f64)
    };
    let current = ordinal((month, day))?;
    let a = ordinal(start)?;
    let b = ordinal(end)?;
    if b < a {
        return Err("end before start");
    }
    if month >= 9 {
        return Ok(year as f64);
    }
    let prior = year as f64 - 1.;
    Ok(if month <= 4 {
        prior
    } else {
        prior + ((current - a + 1.) * 100. / (b - a + 2.)).round_ties_even() / 100.
    })
}
#[derive(Debug, Clone, Copy)]
pub enum Shape {
    Circle(f64),
    Rectangle(f64, f64),
}
impl Shape {
    fn valid(self) -> bool {
        let (w, h) = match self {
            Self::Circle(r) => (r, r),
            Self::Rectangle(w, h) => (w, h),
        };
        w.is_finite() && w > 0. && h.is_finite() && h > 0.
    }
    pub fn outline(self) -> Result<Vec<Point>> {
        if !self.valid() {
            return Err("invalid plot size");
        }
        Ok(match self {
            Self::Circle(r) => circle((0., 0.), r, 720),
            Self::Rectangle(w, h) => vec![
                (w / 2., h / 2.),
                (w / 2., -h / 2.),
                (-w / 2., -h / 2.),
                (-w / 2., h / 2.),
            ],
        })
    }
    fn inside(self, (x, y): Point) -> bool {
        match self {
            Self::Circle(r) => x.hypot(y) <= r + EPS,
            Self::Rectangle(w, h) => x.abs() <= w / 2. + EPS && y.abs() <= h / 2. + EPS,
        }
    }
}
fn circle((x, y): Point, r: f64, n: usize) -> Vec<Point> {
    (0..n)
        .map(|i| {
            let (s, c) = (i as f64 * TAU / n as f64).sin_cos();
            (x + r * s, y + r * c)
        })
        .collect()
}
fn edges(v: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    v.iter()
        .copied()
        .zip(v.iter().copied().cycle().skip(1))
        .take(v.len())
}
fn area(v: &[Point]) -> f64 {
    edges(v).map(|(a, b)| a.0 * b.1 - b.0 * a.1).sum::<f64>() / 2.
}
fn side(a: Point, b: Point, q: Point) -> f64 {
    (b.0 - a.0) * (q.1 - a.1) - (b.1 - a.1) * (q.0 - a.0)
}
/// Intersect the same 359-sided focal polygon with a convex base polygon.
pub fn area_proportion(bearing: f64, distance: f64, radius: f64, base: &[Point]) -> Result<f64> {
    if !radius.is_finite()
        || radius <= 0.
        || base.len() < 3
        || !area(base).is_finite()
        || area(base).abs() < 1e-12
    {
        return Err("invalid geometry");
    }
    let mut poly = circle(stem_xy(bearing, distance)?, radius, 359);
    let full = area(&poly).abs();
    let sign = area(base).signum();
    for (a, b) in edges(base) {
        if base.iter().any(|&p| side(a, b, p) * sign < -EPS) {
            return Err("base must be convex");
        }
        let mut next = vec![];
        for (x, y) in edges(&poly) {
            let u = side(a, b, x) * sign;
            let v = side(a, b, y) * sign;
            if u >= 0. {
                next.push(x)
            }
            if (u >= 0.) != (v >= 0.) {
                let t = u / (u - v);
                next.push((x.0 + t * (y.0 - x.0), x.1 + t * (y.1 - x.1)))
            }
        }
        poly = next;
        if poly.is_empty() {
            return Ok(0.);
        }
    }
    Ok((area(&poly).abs() / full).clamp(0., 1.))
}
pub fn circular_area_proportion(
    bearing: f64,
    distance: f64,
    radius: f64,
    base: f64,
) -> Result<f64> {
    if !base.is_finite() || base <= 0. {
        return Err("invalid radius");
    }
    area_proportion(bearing, distance, radius, &circle((0., 0.), base, 359))
}
#[derive(Clone, Copy, Debug)]
pub struct Boundary {
    pub bearing: f64,
    pub distance: f64,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Flag {
    Ordinary,
    Walk,
    Outside,
    Error,
}
#[derive(Debug)]
pub struct Pins {
    pub normal: f64,
    pub bearings: [Option<f64>; 4],
}
impl Boundary {
    /// Bearing follows the boundary. The outward normal is 90° to its left.
    pub fn pins(self, r: f64) -> Result<Pins> {
        if !(r > 0.
            && r.is_finite()
            && self.distance.is_finite()
            && self.distance >= 0.
            && self.bearing.is_finite())
        {
            return Err("invalid boundary");
        }
        let n = (self.bearing - 90.).rem_euclid(360.);
        let pin =
            |s: f64| (self.distance < s * r).then(|| (self.distance / (s * r)).acos().to_degrees());
        let plus = |a: f64| (n + a).rem_euclid(360.);
        let minus = |a: f64| (n - a).rem_euclid(360.);
        Ok(Pins {
            normal: n,
            bearings: [
                pin(1.).map(plus),
                pin(2.).map(plus),
                pin(2.).map(minus),
                pin(1.).map(minus),
            ],
        })
    }
}
#[derive(Clone, Copy, Debug)]
pub enum Correction {
    WalkThrough,
    Mirage,
}
pub fn boundary_flags(
    bounds: &[Boundary],
    r: f64,
    points: &[Point],
    method: Correction,
) -> Result<Vec<Flag>> {
    if !r.is_finite() || r <= 0. {
        return Err("invalid plot");
    }
    let mut lines = vec![];
    for b in bounds {
        let p = b.pins(r)?;
        lines.push((stem_xy(p.normal, 1.)?, b.distance))
    }
    points
        .iter()
        .map(|&(x, y)| {
            if !x.is_finite() || !y.is_finite() {
                return Err("nonfinite coordinates");
            }
            if x.hypot(y) > r + EPS {
                return Ok(Flag::Error);
            }
            let mut flag = Flag::Ordinary;
            for &((u, v), d) in &lines {
                let t = x * u + y * v;
                if t + EPS >= d {
                    return Ok(Flag::Outside);
                }
                if match method {
                    Correction::WalkThrough => 2. * t + EPS >= d,
                    Correction::Mirage => (x - 2. * d * u).hypot(y - 2. * d * v) <= r + EPS,
                } {
                    flag = Flag::Walk
                }
            }
            Ok(flag)
        })
        .collect()
}
pub fn field_flags(b: Boundary, r: f64, trees: &[(usize, f64, f64)]) -> Result<(Pins, Vec<Flag>)> {
    let map = stem_map(trees)?;
    Ok((
        b.pins(r)?,
        boundary_flags(
            &[b],
            r,
            &map.iter().map(|v| v.xy).collect::<Vec<_>>(),
            Correction::WalkThrough,
        )?,
    ))
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mapped {
    pub id: usize,
    pub copy: usize,
    pub xy: Point,
}
pub fn stem_map(trees: &[(usize, f64, f64)]) -> Result<Vec<Mapped>> {
    let mut seen = std::collections::HashSet::new();
    trees
        .iter()
        .map(|&(id, b, d)| {
            if !seen.insert(id) {
                return Err("duplicate tree identifier");
            }
            Ok(Mapped {
                id,
                copy: 0,
                xy: stem_xy(b, d)?,
            })
        })
        .collect()
}
struct Seed(u64);
impl Seed {
    fn draw(&mut self) -> f64 {
        self.0 = self
            .0
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        (self.0 >> 11) as f64 / 9007199254740992.
    }
}
pub fn random_stems(
    trees: &[(usize, f64)],
    groups: usize,
    plot_m2: f64,
    map_m2: f64,
    seed: u64,
) -> Result<Vec<Mapped>> {
    if trees.is_empty()
        || groups == 0
        || !(plot_m2 > 0. && map_m2 > 0. && plot_m2.is_finite() && map_m2.is_finite())
        || trees.iter().any(|x| !x.1.is_finite())
    {
        return Err("invalid sampling design");
    }
    let mut rng = Seed(seed);
    let mut x = trees.to_vec();
    x.sort_by(|a, b| a.1.total_cmp(&b.1));
    let g = if groups > x.len() { 1 } else { groups };
    let mut out = vec![];
    for j in 0..g {
        let lo = if j == 0 { 0 } else { 1 + j * (x.len() - 1) / g };
        let hi = 1 + (j + 1) * (x.len() - 1) / g;
        let n = ((hi - lo) as f64 * map_m2 / plot_m2).round_ties_even();
        if !n.is_finite() || n > usize::MAX as f64 {
            return Err("invalid simulated count");
        }
        out.try_reserve(n as usize)
            .map_err(|_| "simulation too large")?;
        for _ in 0..n as usize {
            let id = x[lo + (rng.draw() * (hi - lo) as f64) as usize].0;
            out.push(Mapped {
                id,
                copy: out.len(),
                xy: (
                    (rng.draw() - 0.5) * map_m2.sqrt(),
                    (rng.draw() - 0.5) * map_m2.sqrt(),
                ),
            });
        }
    }
    Ok(out)
}
/// Extend circular plots via the largest inscribed hexagon or tile square plots.
/// All distances in metres. Target area in hectares.
pub fn extend(
    trees: &[(usize, f64, f64)],
    source: Shape,
    target_ha: f64,
    circular: bool,
    rotate_seed: Option<u64>,
) -> Result<Vec<Mapped>> {
    let area = target_ha * 10000.;
    if !source.valid() || !(area > 0. && area.is_finite()) {
        return Err("invalid plot");
    }
    let target = if circular {
        Shape::Circle((area / PI).sqrt())
    } else {
        Shape::Rectangle(area.sqrt(), area.sqrt())
    };
    let extent = if circular {
        (area / PI).sqrt()
    } else {
        area.sqrt() / 2.
    };
    let mut mapped = stem_map(trees)?;
    let mut centers = vec![(0., 0.)];
    let turns = match source {
        Shape::Rectangle(w, h) => {
            if w != h {
                return Err("extension requires square source");
            }
            let n = (extent / w).ceil() as i32;
            for j in -n..=n {
                for i in -n..=n {
                    if i != 0 || j != 0 {
                        centers.push((i as f64 * w, j as f64 * w))
                    }
                }
            }
            4
        }
        Shape::Circle(r) => {
            let pitch = 3f64.sqrt() * r;
            let hex: Vec<_> = (0..6)
                .map(|i| stem_xy(30. + i as f64 * 60., r).unwrap())
                .collect();
            mapped.retain(|t| edges(&hex).all(|(a, b)| side(a, b, t.xy) <= EPS));
            if mapped.is_empty() {
                return Ok(vec![]);
            }
            let limit = if circular {
                extent
            } else {
                extent * 2f64.sqrt()
            };
            let rings = ((limit + r) * 2. / (pitch * 3f64.sqrt())).ceil() as usize;
            for n in 1..=rings {
                let v = circle((0., 0.), n as f64 * pitch, 6);
                centers.extend_from_slice(&v);
                for (a, b) in edges(&v) {
                    for j in 1..n {
                        let k = j as f64 / n as f64;
                        centers.push((a.0 + k * (b.0 - a.0), a.1 + k * (b.1 - a.1)))
                    }
                }
            }
            6
        }
    };
    let mut out = vec![];
    let mut rng = Seed(rotate_seed.unwrap_or(0));
    for (copy, (x, y)) in centers.into_iter().enumerate() {
        let angle = if copy == 0 || rotate_seed.is_none() {
            0.
        } else {
            (rng.draw() * turns as f64).floor() * TAU / turns as f64
        };
        let (s, c) = angle.sin_cos();
        for t in &mapped {
            let (a, b) = t.xy;
            let xy = (x + c * a - s * b, y + s * a + c * b);
            if target.inside(xy) {
                out.push(Mapped { id: t.id, copy, xy })
            }
        }
    }
    Ok(out)
}

/// Standalone, north-up plot for field review. Red = outside, gold = count twice,
/// grey = geometry error. Pin locations are labelled with their bearing in degrees.
pub fn plot_svg(
    trees: &[Mapped],
    shape: Shape,
    bounds: &[Boundary],
    correction: Correction,
    show_id: bool,
) -> Result<String> {
    let outline = shape.outline()?;
    let r = match shape {
        Shape::Circle(r) => r,
        Shape::Rectangle(w, h) if bounds.is_empty() => w.max(h) / 2.,
        _ => return Err("boundary correction needs a circular plot"),
    };
    let points: Vec<_> = trees.iter().map(|t| t.xy).collect();
    let flags = if bounds.is_empty() {
        if points.iter().any(|p| !p.0.is_finite() || !p.1.is_finite()) {
            return Err("invalid tree");
        }
        points
            .iter()
            .map(|&p| {
                if shape.inside(p) {
                    Flag::Ordinary
                } else {
                    Flag::Error
                }
            })
            .collect()
    } else {
        boundary_flags(bounds, r, &points, correction)?
    };
    let loc = |(x, y): Point| (300. + 240. * x / r, 300. - 240. * y / r);
    let mut s = String::from(
        r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" font-family="sans-serif" font-size="12"><rect width="600" height="600" fill="white"/><text x="294" y="19">N</text>"##,
    );
    let ring = outline
        .into_iter()
        .map(|v| {
            let (x, y) = loc(v);
            format!("{x:.2},{y:.2}")
        })
        .collect::<Vec<_>>()
        .join(" ");
    s.push_str(&format!(
        r##"<polygon points="{ring}" fill="#f4f8f8" stroke="#136260"/>"##
    ));
    for &b in bounds {
        let p = b.pins(r)?;
        let (u, v) = stem_xy(p.normal, 1.)?;
        let end = |d: f64| loc((u * b.distance + d * v, v * b.distance - d * u));
        let (x, y) = end(-r);
        let (a, c) = end(r);
        s.push_str(&format!(
            r##"<path d="M{x},{y}L{a},{c}" stroke="#c0633a"/>"##
        ));
        for angle in p.bearings.into_iter().flatten() {
            let (x, y) = loc(stem_xy(angle, 1.08 * r)?);
            s.push_str(&format!(
                r#"<text x="{x}" y="{y}" text-anchor="middle">{angle:.1}°</text>"#
            ));
        }
    }
    for (t, f) in trees.iter().zip(flags) {
        let (x, y) = loc(t.xy);
        let fill = match f {
            Flag::Ordinary => "#156e59",
            Flag::Error => "#777",
            Flag::Walk => "#da9d23",
            Flag::Outside => "#b81531",
        };
        s.push_str(&format!(r#"<circle cx="{x}" cy="{y}" r="4" fill="{fill}"><title>Tree {} copy {} {f:?}</title></circle>"#,t.id,t.copy));
        if show_id {
            s.push_str(&format!(r#"<text x="{}" y="{y}">{}</text>"#, x + 6., t.id))
        }
    }
    s.push_str("</svg>");
    Ok(s)
}
