//! Euclidean geometry in projected metres. Keep absolute coordinates in f64.
pub type Point = [f64; 3];

pub(crate) fn sub(a: Point, b: Point) -> Point {
    std::array::from_fn(|i| a[i] - b[i])
}
pub(crate) fn offset(a: Point, d: Point, t: f64) -> Point {
    std::array::from_fn(|i| a[i] + t * d[i])
}
pub(crate) fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: Point, b: Point) -> Point {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
pub(crate) fn length(a: Point) -> f64 {
    dot(a, a).sqrt()
}
pub(crate) fn valid(a: Point) -> bool {
    a.iter().all(|x| x.abs() <= 1e9)
}

/// Nearest pair on two closed, finite beam segments, including point segments.
/// Check all four edges of the parameter square plus its interior stationary point.
pub fn closest_segments(
    a: Point,
    b: Point,
    c: Point,
    d: Point,
) -> Result<(Point, Point), &'static str> {
    if ![a, b, c, d].into_iter().all(valid) {
        return Err("Invalid segment coordinates");
    }
    let (u, v, w) = (sub(b, a), sub(d, c), sub(a, c));
    let (uu, vv, uv, uw, vw) = (dot(u, u), dot(v, v), dot(u, v), dot(u, w), dot(v, w));
    let clamp = |x: f64, n: f64| {
        if n > 0.0 {
            (x / n).clamp(0.0, 1.0)
        } else {
            0.0
        }
    };
    let mut best = (a, c);
    let mut score = dot(w, w);
    let mut test = |s: f64, t: f64| {
        let (p, q) = (offset(a, u, s), offset(c, v, t));
        let r = sub(p, q);
        let dist = dot(r, r);
        if dist < score {
            score = dist;
            best = (p, q);
        }
    };
    test(0.0, clamp(vw, vv));
    test(1.0, clamp(vw + uv, vv));
    test(clamp(-uw, uu), 0.0);
    test(clamp(uv - uw, uu), 1.0);
    // Direct cross products avoid subtracting nearly equal squared lengths.
    let n = cross(u, v);
    let det = dot(n, n);
    if det > 0.0 {
        let s = dot(cross(v, w), n) / det;
        let t = dot(cross(u, w), n) / det;
        if (0.0..=1.0).contains(&s) && (0.0..=1.0).contains(&t) {
            test(s, t);
        }
    }
    Ok(best)
}
