//! A filter for early centimetre packing only. Where an interval straddles
//! a rounding boundary, the caller uses the normal per-return projection.
use super::{tm_snyder, Albers, AlbersLattice};

const STEP: f64 = 4.;
const CM: f64 = 0.01;
const GUARD: f64 = 0.0005;

pub(super) struct Filter {
    grid: AlbersLattice,
    bounds: [f64; 4],
}

impl Filter {
    pub(super) fn new(a: &Albers, zone: i32, bounds: [f64; 4]) -> Option<Self> {
        let [x0, y0, x1, y1] = bounds;
        // Restrict both the derivative bound and the size of the temporary grid.
        if tm_snyder()
            || !(7..=11).contains(&zone)
            || !(100_000.0 <= x0 && x1 <= 900_000.0 && (0.0..=3000.0).contains(&(x1 - x0)))
            || !(5_300_000.0 <= y0 && y1 <= 6_800_000.0 && (0.0..=3000.0).contains(&(y1 - y0)))
        {
            return None;
        }
        Some(Self {
            grid: AlbersLattice::new(a, zone, x0, y0, x1, y1, STEP),
            bounds,
        })
    }

    /// With each pure second derivative below 1e-4 / m over the supported
    /// box, two linear interpolations cost at most 2 * STEP^2 / 8 * 1e-4
    /// = 0.4 mm. Leave another 0.1 mm for numerical error. See the PAVICS
    /// trial notes for the derivative bounds in normalized coordinates.
    #[inline]
    pub(super) fn interior(&self, x: f64, y: f64) -> Option<(f64, f64)> {
        let [x0, y0, x1, y1] = self.bounds;
        if !(x0 <= x && x <= x1 && y0 <= y && y <= y1) {
            return None;
        }
        let (u, v) = self.grid.at(x, y);
        let safe = |f: f64| (f - (f / CM).round() * CM).abs() < CM / 2.0 - GUARD;
        (safe(u) && safe(v)).then_some((u, v))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compare_interior_and_ambiguous_points_across_bc() {
        let a = Albers::new();
        let mut hits = 0;
        let mut total = 0;
        for z in 7..=11 {
            for x0 in [100_000., 470_100., 899_950.] {
                for y0 in [5_300_000., 6_000_000., 6_799_950.] {
                    let f = Filter::new(&a, z, [x0, y0, x0 + 50., y0 + 50.]).unwrap();
                    assert!(f.interior(x0 - 0.001, y0).is_none());
                    for i in 0..8000 {
                        let x = x0 + (i * 33 % 50001) as f64 / 1000.;
                        let y = y0 + (i * 173 % 50001) as f64 / 1000.;
                        let (u, v) = a.from_utm(x, y, z);
                        let (s, t) = f.grid.at(x, y);
                        assert!((u - s).abs().max((v - t).abs()) < GUARD);
                        if let Some((s, t)) = f.interior(x, y) {
                            assert_eq!(
                                ((s / CM).round(), (t / CM).round()),
                                ((u / CM).round(), (v / CM).round())
                            );
                            hits += 1;
                        }
                        total += 1;
                    }
                }
            }
        }
        assert!(hits > total / 2 && hits < total);
    }

    #[test]
    fn invalid_or_large_bounds_never_build_a_table() {
        let a = Albers::new();
        for b in [
            [0., 0., 1., 1.],
            [200000., 5400000., 500000., 5410000.],
            [f64::NAN, 5500000., 200000., 5510000.],
        ] {
            assert!(Filter::new(&a, 10, b).is_none());
        }
    }
}
