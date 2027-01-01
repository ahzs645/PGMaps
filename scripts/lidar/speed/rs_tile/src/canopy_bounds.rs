//! CPU fast path for the 1 m, early-centimetre, maximum-only raster.
//! Keep the same TIN. A cell's terrain cannot be lower than the lowest
//! vertex of any face that could cover it. Test high returns first, then
//! skip a lookup only if its upper bound already loses to a valid height.
use super::{
    DelaunayTriangulation, Point2, PositionInTriangulation, Returns, Triangulation, G, MAX_HEIGHT,
    NOCHM, OVER,
};
use spade::HintGenerator;

type Tin = DelaunayTriangulation<G>;
const CM: f64 = 0.01;
const MARGIN: f64 = 0.1;

#[inline]
fn index(v: f64, n: usize) -> usize {
    (v.floor() as usize).min(n - 1)
}

#[inline]
fn row(down: f64, h: usize) -> usize {
    super::row_of(down, true).clamp(0, h as isize - 1) as usize
}

fn floors(tri: &Tin, w: usize, h: usize) -> Option<Vec<f64>> {
    if tri.num_inner_faces() == 0 {
        return None;
    }
    let mut lower = vec![f64::INFINITY; w * h];
    let mut budget = w * h * 128;
    for face in tri.inner_faces() {
        let [a, b, c] = face.vertices().map(|v| *v.data());
        let [p, q, r] = [a.p, b.p, c.p];
        let limits =
            |a: f64, b: f64, c: f64, n| (index(a.min(b).min(c), n), index(a.max(b).max(c), n));
        let (x0, x1) = limits(p.x, q.x, r.x, w);
        // At an exact row boundary the original rule chooses the row above.
        let y0 = row(-p.y.max(q.y).max(r.y), h);
        let y1 = row(-p.y.min(q.y).min(r.y), h);
        budget = budget.checked_sub((x1 - x0 + 1) * (y1 - y0 + 1))?;
        // Mark every cell touched by ill-conditioned faces as unprunable.
        // Local coordinates are bounded by the 250 m chunk and its buffer.
        let det = (q.y - r.y) * (p.x - r.x) + (r.x - q.x) * (p.y - r.y);
        let floor = if det.abs() >= 0.01 {
            a.z.min(b.z).min(c.z) - MARGIN
        } else {
            f64::NEG_INFINITY
        };
        for y in y0..=y1 {
            for v in &mut lower[y * w + x0..=y * w + x1] {
                *v = v.min(floor);
            }
        }
    }
    Some(lower)
}

#[inline]
fn height(z: f64, g: f64) -> Option<f32> {
    let above = z - g;
    if above as f32 > MAX_HEIGHT {
        None
    } else {
        Some(((above / CM).round() * CM).max(0.) as f32)
    }
}

fn sample(tri: &Tin, p: Point2<f64>, z: f64) -> Result<Option<f32>, ()> {
    let g = match tri.locate(p) {
        PositionInTriangulation::OnVertex(v) => tri.vertex(v).data().z,
        PositionInTriangulation::OnFace(f) => {
            let face = tri.face(f);
            let [a, b, c] = face.vertices();
            let w = face.barycentric_interpolation(p);
            a.data().z * w[0] + b.data().z * w[1] + c.data().z * w[2]
        }
        PositionInTriangulation::OnEdge(e) => {
            // Lookup order can change the directed edge returned by Spade.
            // Only use the reordered traversal if both orientations agree.
            let [a, b] = tri.directed_edge(e).vertices().map(|v| *v.data());
            let d =
                |u: Point2<f64>, v: Point2<f64>| ((u.x - v.x).powi(2) + (u.y - v.y).powi(2)).sqrt();
            let len = d(a.p, b.p);
            let at = |u: G, v: G| {
                let s = d(u.p, p) / len;
                height(z, u.z * (1.0 - s) + v.z * s)
            };
            let v = at(a, b);
            return if v == at(b, a) { Ok(v) } else { Err(()) };
        }
        _ => return Ok(None),
    };
    Ok(height(z, g))
}

pub(super) fn fill(
    tri: &Tin,
    r: &Returns,
    ids: &[u32],
    ox: f64,
    oy: f64,
    w: usize,
    out: &mut [f32],
) -> bool {
    if w == 0 || out.is_empty() || ids.len() < out.len() * 4 {
        return false;
    }
    let h = out.len() / w;
    if tri
        .vertices()
        .any(|v| v.data().p.x.abs() > 300. || v.data().p.y.abs() > 300.)
    {
        return false;
    }
    let Some(lower) = floors(tri, w, h) else {
        return false;
    };
    let hint = tri.hint_generator().get_hint(Point2::new(0.0, 0.0));
    let position = |i| Point2::new(r.xf(i) - ox, r.yf(i) - oy);
    let cell = |p: Point2<f64>| row(-p.y, h) * w + index(p.x, w);
    let mut high = vec![usize::MAX; out.len()];
    for &id in ids {
        let i = id as usize;
        if r.flags[i] & (OVER | NOCHM) != 0 {
            continue;
        }
        let k = cell(position(i));
        if high[k] == usize::MAX || r.z[i] > r.z[high[k]] {
            high[k] = i;
        }
    }
    let mut update = |k: usize, i: usize, p: Point2<f64>| {
        let z = r.zf(i);
        // The margin covers interpolation roundoff, half a centimetre of
        // height rounding and conversion to f32. A missing/outlying winner
        // leaves NaN, so neither a valid zero nor the runner-up is lost.
        if lower[k].is_finite() && z - lower[k] <= out[k] as f64 {
            return Ok(());
        }
        if let Some(value) = sample(tri, p, z)? {
            if out[k].is_nan() || value > out[k] {
                out[k] = value;
            }
        }
        Ok::<(), ()>(())
    };
    let mut visit = || {
        for (k, &i) in high.iter().enumerate() {
            if i != usize::MAX {
                update(k, i, position(i))?;
            }
        }
        for &id in ids {
            let i = id as usize;
            if r.flags[i] & (OVER | NOCHM) != 0 {
                continue;
            }
            let p = position(i);
            let k = cell(p);
            if i != high[k] {
                update(k, i, p)?;
            }
        }
        Ok::<(), ()>(())
    };
    if visit().is_err() {
        HintGenerator::<f64>::notify_vertex_lookup(tri.hint_generator(), hint);
        out.fill(f32::NAN);
        return false;
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{height_and_edge, z_units};
    #[test]
    fn opposite_boundary_rules_for_rows_and_columns() {
        assert_eq!(row(1., 8), 0);
        assert_eq!(index(1., 8), 1);
        assert_eq!(row(1. + f64::EPSILON, 8), 1);
        assert_eq!(row(0., 8), 0);
        assert_eq!(row(8., 8), 7);
        let v = |x, y| G {
            p: Point2::new(x, y),
            z: 0.,
        };
        let tri = Tin::bulk_load(vec![v(0., -1.), v(1., -1.), v(0., -2.)]).unwrap();
        let lo = floors(&tri, 3, 3).unwrap();
        assert!(lo[0].is_finite() && lo[1].is_finite() && lo[3].is_finite());
        assert!(!lo[6].is_finite());
    }
    #[test]
    fn maxima_match_slopes_edges_empty_cells_and_invalid_high_points() {
        let mut r = Returns::new(0., 0.);
        let v = |x: f64, y: f64| G {
            p: Point2::new(x, -y),
            z: 300. + x * 0.2 + y * 0.5,
        };
        let tri =
            Tin::bulk_load(vec![v(0., 0.), v(5., 0.), v(0., 5.), v(5., 5.), v(3., 2.)]).unwrap();
        let mut expected = vec![f32::NAN; 64];
        for i in 0..20000 {
            let x = i * 97 % 800;
            let y = i * 31 % 800;
            let flag = match i % 13 {
                0 => NOCHM,
                1 => OVER,
                _ => 0,
            };
            r.x.push(x);
            r.y.push(-y);
            r.z.push(z_units(if i % 7 == 0 {
                500.
            } else {
                299. + ((i * 29) % 450) as f64 * 0.01
            }));
            r.flags.push(flag);
            let j = i as usize;
            if flag != 0 {
                continue;
            }
            let p = Point2::new(r.xf(j), r.yf(j));
            if let Some((g, _)) = height_and_edge(&tri, p) {
                let k = ((-p.y).ceil() as usize).saturating_sub(1).min(7) * 8 + index(p.x, 8);
                if let Some(h) = height(r.zf(j), g) {
                    expected[k] = expected[k].max(h);
                }
            }
        }
        let mut actual = vec![f32::NAN; 64];
        let ids: Vec<_> = (0..20000).collect();
        assert!(fill(&tri, &r, &ids, 0., 0., 8, &mut actual));
        assert_eq!(
            actual.iter().map(|v| v.to_bits()).collect::<Vec<_>>(),
            expected.iter().map(|v| v.to_bits()).collect::<Vec<_>>()
        );
    }
    #[test]
    fn reject_degenerate_tin_and_unstable_bounds() {
        let v = |x, y| G {
            p: Point2::new(x, y),
            z: 0.,
        };
        let tri = Tin::bulk_load(vec![v(0., 0.), v(0., 1.), v(0., 2.)]).unwrap();
        assert!(floors(&tri, 1, 1).is_none());
        let tri = Tin::bulk_load(vec![v(0., 0.), v(0., 0.01), v(0.01, 0.)]).unwrap();
        assert_eq!(floors(&tri, 1, 1).unwrap(), vec![f64::NEG_INFINITY]);
    }
}
