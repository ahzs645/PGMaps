//! Factor the inverse Krüger series by LAS coordinate. Coordinates are exact
//! integer keys. No interpolation or change in the order of the arithmetic.
use super::{tm_snyder, Albers};
use rayon::prelude::*;

struct Axis {
    start: i32,
    rows: Vec<[f64; 12]>,
}

impl Axis {
    fn range(lo: f64, hi: f64, scale: f64, offset: f64) -> Option<(i32, usize)> {
        if !(scale > 0.0 && lo <= hi) {
            return None;
        }
        let first = ((lo - offset) / scale).floor();
        let last = ((hi - offset) / scale).ceil();
        if !(first >= i32::MIN as f64 && last <= i32::MAX as f64) {
            return None;
        }
        let count = (last - first + 1.0) as usize;
        // Under 48 MiB across both axes, regardless of scale or file size.
        (1..=250_000)
            .contains(&count)
            .then_some((first as i32, count))
    }

    fn make(
        (start, count): (i32, usize),
        scale: f64,
        offset: f64,
        row: impl Fn(f64) -> [f64; 12] + Sync,
    ) -> Self {
        let rows = (0..count)
            .into_par_iter()
            .map(|i| row((start + i as i32) as f64 * scale + offset))
            .collect();
        Self { start, rows }
    }

    #[inline]
    fn get(&self, key: i32) -> Option<&[f64; 12]> {
        self.rows.get((key as i64 - self.start as i64) as usize)
    }
}

pub(super) struct Cache {
    x: Axis,
    y: Axis,
}

impl Cache {
    pub(super) fn new(
        a: &Albers,
        scale: [f64; 3],
        offset: [f64; 3],
        bounds: [f64; 4],
        points: usize,
    ) -> Option<Self> {
        if tm_snyder() {
            return None;
        }
        let xr = Axis::range(bounds[0], bounds[2], scale[0], offset[0])?;
        let yr = Axis::range(bounds[1], bounds[3], scale[1], offset[1])?;
        if points < 4 * (xr.1 + yr.1) {
            return None;
        }
        let x = Axis::make(xr, scale[0], offset[0], |x| {
            let eta = (x - 500000.0) / (0.9996 * a.big_a);
            let mut result = [0.0; 12];
            for j in 0..6 {
                let angle = (2.0 * (j as f64 + 1.0)) * eta;
                result[2 * j] = angle.cosh();
                result[2 * j + 1] = angle.sinh();
            }
            result
        });
        let y = Axis::make(yr, scale[1], offset[1], |y| {
            let xi = y / (0.9996 * a.big_a);
            let mut result = [0.0; 12];
            for (j, b) in a.beta.iter().enumerate() {
                let angle = (2.0 * (j as f64 + 1.0)) * xi;
                result[2 * j] = b * angle.sin();
                result[2 * j + 1] = b * angle.cos();
            }
            result
        });
        Some(Self { x, y })
    }

    #[inline]
    pub(super) fn project(
        &self,
        a: &Albers,
        raw: [i32; 2],
        x: f64,
        y: f64,
        zone: i32,
    ) -> (f64, f64) {
        let (Some(cx), Some(cy)) = (self.x.get(raw[0]), self.y.get(raw[1])) else {
            return a.from_utm(x, y, zone);
        };
        let mut xp = y / (0.9996 * a.big_a);
        let mut ep = (x - 500000.0) / (0.9996 * a.big_a);
        for j in 0..6 {
            xp -= cy[2 * j] * cx[2 * j];
            ep -= cy[2 * j + 1] * cx[2 * j + 1];
        }
        let (phi, lam) = a.finish_utm(xp, ep, zone);
        a.project(phi, lam)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_at_las_keys_and_outside_bounds() {
        let a = Albers::new();
        let scale = [0.01, 0.01, 0.001];
        let offset = [368123.456, 5632891.22, 0.0];
        let cache = Cache::new(
            &a,
            scale,
            offset,
            [368121.0, 5632888.0, 368129.0, 5632897.0],
            500000,
        )
        .unwrap();
        for zone in 7..=11 {
            for i in -500..1000 {
                let keys = [i, (i * 37 % 500) - 30];
                let x = keys[0] as f64 * scale[0] + offset[0];
                let y = keys[1] as f64 * scale[1] + offset[1];
                assert_eq!(cache.project(&a, keys, x, y, zone), a.from_utm(x, y, zone));
            }
        }
    }
    #[test]
    fn skip_large_or_invalid_tables() {
        assert_eq!(Axis::range(0., 1e6, 0.001, 0.), None);
        assert_eq!(Axis::range(0., 1., 0., 0.), None);
        assert_eq!(Axis::range(0., 1., 0.01, f64::NAN), None);
        assert_eq!(Axis::range(1., 0., 0.01, 0.), None);
    }
}
