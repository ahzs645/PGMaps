//! Experimental value-maximizing cuts on an intact stem. Prices must be supplied by the caller.
use super::{Profile, Result, EPS};
#[derive(Clone, Debug)]
pub struct Product {
    pub length_dm: usize,
    pub trim_dm: usize,
    pub min_top_cm: f64,
    pub value_per_m3: f64,
    pub cut_cost: f64,
}
#[derive(Clone, Debug)]
pub struct Log {
    pub product: usize,
    pub start_dm: usize,
    pub end_dm: usize,
    pub gross_m3: f64,
    pub value: f64,
}
impl Profile {
    /// Defects are half-open, rejected height intervals in dm above ground.
    /// Allow skipping sections at zero recovery to avoid defects. Trim follows each cut.
    /// Check the minimum top over the entire used interval including trim.
    pub fn optimize(&self, products: &[Product], defects: &[(usize, usize)]) -> Result<Vec<Log>> {
        let n = self.diameter.len() - 1;
        if products.is_empty()
            || products.iter().any(|p| {
                p.length_dm == 0
                    || p.length_dm > 900
                    || p.trim_dm > 900
                    || !(p.min_top_cm > 0.
                        && p.min_top_cm.is_finite()
                        && p.value_per_m3 > 0.
                        && p.value_per_m3.is_finite()
                        && p.cut_cost >= 0.
                        && p.cut_cost.is_finite())
            })
        {
            return Err("invalid product");
        }
        let mut reject = vec![false; n];
        for &(s, e) in defects {
            if s >= e || e > n + self.stump_dm {
                return Err("invalid defect interval");
            }
            reject[s.saturating_sub(self.stump_dm)..e.saturating_sub(self.stump_dm)].fill(true);
        }
        let mut best = vec![0.; n + 1];
        let mut choice = vec![None; n];
        // Number of consecutive available slices from each start position, per product.
        let mut free = vec![0usize; products.len()];
        for i in (0..n).rev() {
            best[i] = best[i + 1];
            for (j, p) in products.iter().enumerate() {
                free[j] = if reject[i]
                    || self.diameter[i].min(self.diameter[i + 1]) + EPS < p.min_top_cm
                {
                    0
                } else {
                    1 + free[j]
                };
                let width = p.length_dm + p.trim_dm;
                if width > free[j] {
                    continue;
                }
                let value = (self.cumulative[i + p.length_dm] - self.cumulative[i])
                    * p.value_per_m3
                    - p.cut_cost
                    + best[i + width];
                if !value.is_finite() {
                    return Err("non-finite product value");
                }
                if value > best[i] + 1e-12 {
                    best[i] = value;
                    choice[i] = Some(j)
                }
            }
        }
        let mut out = vec![];
        let mut i = 0;
        while i < n {
            if let Some(j) = choice[i] {
                let p = &products[j];
                let end = i + p.length_dm;
                let gross_m3 = self.cumulative[end] - self.cumulative[i];
                out.push(Log {
                    product: j,
                    start_dm: i + self.stump_dm,
                    end_dm: end + self.stump_dm,
                    gross_m3,
                    value: gross_m3 * p.value_per_m3 - p.cut_cost,
                });
                i = end + p.trim_dm;
            } else {
                i += 1
            }
        }
        Ok(out)
    }
}
