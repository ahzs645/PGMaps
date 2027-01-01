//! FAIB's 20 m canopy structure metrics (the 60 bands of `_csm_*.tif`) and treetops, from the heights
//! the engine has already made, in the readings FAIB's own files hold (`../../basics/README.md`,
//! `docs/research/lidar-chm-methods-and-sources-2026-12-03.md`, "Made again band by band"):
//!
//! - returns of classes 1, 3, 4 and 5; withheld dropped, but counted in `chm_all`; heights clamped
//!   below 0 and dropped above 90 m;
//! - `chm_b02`…`b98`: the share of the cell's returns (from 0 m) at or below that share of its highest;
//! - the moments, percentiles and vertical complexity on returns at or above 1.37 m: sample SD,
//!   skewness m3 / (var · SD sample) and kurtosis m4 / (var · var sample) on the population variance,
//!   linear percentiles, Shannon entropy of bins counted from 1.37 m over ln of the bins holding
//!   returns (1 and 5 m) or of ceil(range / bin) (10 and 15 m), as FAIB's files measured;
//! - `cov_gap` and `dns_gap`: first and all returns below 1.37 m over all of them;
//! - treetops: a 3 × 3 mean of the CHM skipping empty cells, each cell taller than its eight
//!   neighbours and 4 m or more on the CHM, not on ground steeper than 70°; their 12 bands per cell.
//!
//! Values are rounded as FAIB rounds them (heights and moments to 0.01 m, fractions to 0.001), and a
//! cell with no return above the cutoff holds 0, as FAIB writes it. Treetop bands are NaN on cells
//! with no treetop.

use rayon::prelude::*;

pub const HELD: u8 = 8;
const FIRST: u8 = 4;
const CUTOFF: f32 = 1.37;
pub const MAX_Z: f32 = 90.0;
const PERCENTS: [u32; 17] = [2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95, 98];

/// The 60 band names in FAIB's order.
pub fn band_names() -> Vec<String> {
    let mut n: Vec<String> = PERCENTS.iter().map(|p| format!("chm_b{p:02}")).collect();
    for s in ["chm_all", "chm_avg", "chm_kur", "chm_max", "chm_min", "chm_qav", "chm_ske", "chm_std", "cov_gap", "dns_gap"] {
        n.push(s.into());
    }
    n.extend(PERCENTS.iter().map(|p| format!("chm_p{p:02}")));
    for s in ["TTall", "TTavg", "TTkur", "TTmax", "TTmin", "TTp25", "TTp50", "TTp75", "TTp85", "TTqav", "TTske", "TTstd"] {
        n.push(s.into());
    }
    n.extend((0..4).map(|k| format!("chm_vc{k}")));
    n
}

#[derive(Clone, Copy)]
pub struct Cells {
    pub x0: f64,
    pub y1: f64,
    pub res: f64,
    pub w: usize,
    pub h: usize,
}

impl Cells {
    pub fn of(&self, x: f64, y: f64) -> Option<u32> {
        let c = ((x - self.x0) / self.res).floor();
        let r = ((self.y1 - y) / self.res).floor();
        if c >= 0.0 && r >= 0.0 && (c as usize) < self.w && (r as usize) < self.h {
            Some((r as usize * self.w + c as usize) as u32)
        } else {
            None
        }
    }
}

/// A metric return: its cell and height packed so a sort orders by cell, then height, and its flags.
/// The step heights are rounded to before the metrics: FAIB's `lasheight -replace_z` writes each
/// height back into the LAS file at its z scale (0.01 m on LidarBC's tiles), so `lascanopy` reads
/// heights on that lattice. It matters only where a cell's tallest return is centimetres high, where
/// the `b` bands compare heights a few millimetres apart. Set from the file's z scale.
static HEIGHT_STEP: std::sync::OnceLock<f64> = std::sync::OnceLock::new();

pub fn set_height_step(step: f64) {
    let _ = HEIGHT_STEP.set(step);
}

pub fn key(cell: u32, h: f32) -> u64 {
    let step = *HEIGHT_STEP.get().unwrap_or(&0.01);
    let h = if step > 0.0 { ((h.max(0.0) as f64 / step).round() * step) as f32 } else { h.max(0.0) };
    ((cell as u64) << 32) | h.to_bits() as u64
}

fn r2(v: f64) -> f32 {
    ((v * 100.0).round() / 100.0) as f32
}
fn r3(v: f64) -> f32 {
    ((v * 1000.0).round() / 1000.0) as f32
}

fn linear(zs: &[f32], q: f64) -> f64 {
    let h = (zs.len() - 1) as f64 * q;
    let lo = h.floor() as usize;
    let hi = (lo + 1).min(zs.len() - 1);
    zs[lo] as f64 + (h - lo as f64) * (zs[hi] as f64 - zs[lo] as f64)
}

/// Mean, then (SD sample, skewness, kurtosis) in FAIB's forms; 0 where they are undefined.
fn moments(zs: &[f32]) -> (f64, f64, f64, f64, f64) {
    let n = zs.len() as f64;
    let mean = zs.iter().map(|&z| z as f64).sum::<f64>() / n;
    let (mut m2, mut m3, mut m4, mut sq) = (0.0, 0.0, 0.0, 0.0);
    for &z in zs {
        let d = z as f64 - mean;
        m2 += d * d;
        m3 += d * d * d;
        m4 += d * d * d * d;
        sq += (z as f64) * (z as f64);
    }
    let (m2, m3, m4) = (m2 / n, m3 / n, m4 / n);
    let var_s = if zs.len() > 1 { m2 * n / (n - 1.0) } else { f64::NAN };
    let flat = m2 <= 0.0;
    let sd = if zs.len() > 1 { var_s.sqrt() } else { f64::NAN };
    let ske = if flat { f64::NAN } else { m3 / (m2 * var_s.sqrt()) };
    let kur = if flat { f64::NAN } else { m4 / (m2 * var_s) };
    (mean, sq / n, sd, ske, kur)
}

fn entropy_band(above: &[f32], bin: f32, occupied: bool) -> f64 {
    let max = *above.last().unwrap();
    let nb = (MAX_Z / bin) as usize + 2;
    let mut counts = vec![0u32; nb];
    for &z in above {
        counts[(((z - CUTOFF) / bin).floor().max(0.0) as usize).min(nb - 1)] += 1;
    }
    let n = above.len() as f64;
    let e: f64 = counts.iter().filter(|&&c| c > 0).map(|&c| {
        let p = c as f64 / n;
        -p * p.ln()
    }).sum();
    let bins = if occupied { counts.iter().filter(|&&c| c > 0).count() as f64 } else { ((max - CUTOFF) / bin).ceil() as f64 };
    if bins > 1.0 { e / bins.ln() } else { 0.0 }
}

/// The 48 point-cloud bands of every cell, band-major (`bands[b * ncell + cell]`), from the metric
/// returns sorted by `key`. The 12 treetop bands are left NaN for `treetop_bands` to fill.
pub fn point_bands(sorted: &[(u64, u8)], ncell: usize) -> Vec<f32> {
    let mut bounds = vec![0usize; ncell + 1];
    {
        let mut i = 0;
        for (c, b) in bounds.iter_mut().enumerate().take(ncell) {
            while i < sorted.len() && ((sorted[i].0 >> 32) as usize) < c {
                i += 1;
            }
            *b = i;
        }
        bounds[ncell] = sorted.len();
    }
    let per_cell: Vec<[f32; 60]> = (0..ncell)
        .into_par_iter()
        .map(|c| {
            let mut out = [f32::NAN; 60];
            let seg = &sorted[bounds[c]..bounds[c + 1]];
            out[17] = seg.len() as f32; // chm_all: withheld counted, as FAIB's are
            let zs: Vec<f32> = seg.iter().filter(|s| s.1 & HELD == 0).map(|s| f32::from_bits(s.0 as u32)).collect();
            if zs.is_empty() {
                // FAIB writes 0, not no-data, where a cell has no return
                for (i, v) in out.iter_mut().enumerate() {
                    if !(44..56).contains(&i) {
                        *v = 0.0;
                    }
                }
                out[17] = seg.len() as f32;
                return out;
            }
            let max = *zs.last().unwrap();
            // on the height lattice, in whole steps, so a height exactly at the threshold is judged
            // the same way every time: at or below it, which matched FAIB's best once heights are on
            // the lattice (`B_BELOW=1`: strictly below, the best fit on unrounded heights)
            let step = *HEIGHT_STEP.get().unwrap_or(&0.01);
            let at_or_below = std::env::var("B_BELOW").map(|v| v != "1").unwrap_or(true);
            for (k, p) in PERCENTS.iter().enumerate() {
                let below = if step > 0.0 {
                    let mc = (max as f64 / step).round() as i64;
                    zs.iter().filter(|&&z| {
                        let (a, b) = ((z as f64 / step).round() as i64 * 100, *p as i64 * mc);
                        if mc <= 0 { true } else if at_or_below { a <= b } else { a < b }
                    }).count()
                } else {
                    let lim = *p as f32 / 100.0;
                    zs.iter().filter(|&&z| if max > 0.0 { z / max < lim } else { true }).count()
                };
                out[k] = r3(below as f64 / zs.len() as f64);
            }
            let first: Vec<f32> = seg.iter().filter(|s| s.1 & HELD == 0 && s.1 & FIRST != 0).map(|s| f32::from_bits(s.0 as u32)).collect();
            out[25] = if first.is_empty() { 0.0 } else { r3(first.iter().filter(|&&z| z < CUTOFF).count() as f64 / first.len() as f64) };
            out[26] = r3(zs.iter().filter(|&&z| z < CUTOFF).count() as f64 / zs.len() as f64);
            let start = zs.partition_point(|&z| z < CUTOFF);
            let above = &zs[start..];
            if above.is_empty() {
                for i in [18, 19, 20, 21, 22, 23, 24] {
                    out[i] = 0.0;
                }
                for i in 27..44 {
                    out[i] = 0.0;
                }
                for i in 56..60 {
                    out[i] = 0.0;
                }
                return out;
            }
            let (mean, qav, sd, ske, kur) = moments(above);
            let z0 = |v: f64| if v.is_nan() { 0.0 } else { r2(v) };
            out[18] = r2(mean);
            out[19] = z0(kur);
            out[20] = r2(*above.last().unwrap() as f64);
            out[21] = r2(above[0] as f64);
            out[22] = r2(qav);
            out[23] = z0(ske);
            out[24] = z0(sd);
            for (k, p) in PERCENTS.iter().enumerate() {
                out[27 + k] = r2(linear(above, *p as f64 / 100.0));
            }
            out[56] = r3(entropy_band(above, 1.0, true));
            out[57] = r3(entropy_band(above, 5.0, true));
            out[58] = r3(entropy_band(above, 10.0, false));
            out[59] = r3(entropy_band(above, 15.0, false));
            out
        })
        .collect();
    let mut bands = vec![f32::NAN; 60 * ncell];
    for (c, v) in per_cell.iter().enumerate() {
        for b in 0..60 {
            bands[b * ncell + c] = v[b];
        }
    }
    bands
}

/// FAIB's treetops on the 1 m CHM and bare earth (row-major, `w` × `h`): (row, col, CHM, BEM).
pub fn treetops(chm: &[f32], bem: &[f32], w: usize, h: usize, res: f64) -> Vec<(usize, usize, f32, f32)> {
    let at = |r: isize, c: isize, v: &[f32]| if r < 0 || c < 0 || r >= h as isize || c >= w as isize { f32::NAN } else { v[r as usize * w + c as usize] };
    // the 3 × 3 mean skipping empty cells; -inf where all nine are empty
    let sm: Vec<f64> = (0..w * h)
        .into_par_iter()
        .map(|i| {
            let (r, c) = ((i / w) as isize, (i % w) as isize);
            let (mut s, mut n) = (0.0f64, 0u32);
            for dr in -1..=1 {
                for dc in -1..=1 {
                    let v = at(r + dr, c + dc, chm);
                    if !v.is_nan() {
                        s += v as f64;
                        n += 1;
                    }
                }
            }
            if n > 0 { s / n as f64 } else { f64::NEG_INFINITY }
        })
        .collect();
    let valid_bem: Vec<f64> = bem.iter().filter(|v| !v.is_nan()).map(|&v| v as f64).collect();
    let fill = if valid_bem.is_empty() { 0.0 } else { valid_bem.iter().sum::<f64>() / valid_bem.len() as f64 };
    let z = |r: isize, c: isize| {
        let (r, c) = (r.clamp(0, h as isize - 1), c.clamp(0, w as isize - 1));
        let v = bem[r as usize * w + c as usize];
        if v.is_nan() { fill } else { v as f64 }
    };
    (0..w * h)
        .into_par_iter()
        .filter_map(|i| {
            let (r, c) = ((i / w) as isize, (i % w) as isize);
            let v = chm[i];
            if v.is_nan() || v < 4.0 {
                return None;
            }
            let s = sm[i];
            for dr in -1..=1isize {
                for dc in -1..=1isize {
                    if dr == 0 && dc == 0 {
                        continue;
                    }
                    let (rr, cc) = (r + dr, c + dc);
                    let n = if rr < 0 || cc < 0 || rr >= h as isize || cc >= w as isize { f64::NEG_INFINITY } else { sm[rr as usize * w + cc as usize] };
                    if s <= n {
                        return None;
                    }
                }
            }
            let dzdx = ((z(r - 1, c + 1) + 2.0 * z(r, c + 1) + z(r + 1, c + 1)) - (z(r - 1, c - 1) + 2.0 * z(r, c - 1) + z(r + 1, c - 1))) / (8.0 * res);
            let dzdy = ((z(r + 1, c - 1) + 2.0 * z(r + 1, c) + z(r + 1, c + 1)) - (z(r - 1, c - 1) + 2.0 * z(r - 1, c) + z(r - 1, c + 1))) / (8.0 * res);
            if dzdx.hypot(dzdy).atan().to_degrees() > 70.0 {
                return None;
            }
            Some((r as usize, c as usize, v, bem[i]))
        })
        .collect()
}

/// The 12 treetop bands (45–56) of every cell from the treetops, each at its 1 m cell's centre.
pub fn treetop_bands(bands: &mut [f32], tops: &[(usize, usize, f32, f32)], x0: f64, y1: f64, res: f64, cells: &Cells) {
    let ncell = cells.w * cells.h;
    let mut by: Vec<Vec<f32>> = vec![vec![]; ncell];
    for &(r, c, v, _) in tops {
        if let Some(k) = cells.of(x0 + (c as f64 + 0.5) * res, y1 - (r as f64 + 0.5) * res) {
            by[k as usize].push(v);
        }
    }
    for (k, hs) in by.iter_mut().enumerate() {
        if hs.is_empty() {
            continue;
        }
        hs.sort_by(f32::total_cmp);
        let n = hs.len();
        let mean = hs.iter().map(|&v| v as f64).sum::<f64>() / n as f64;
        let var: f64 = hs.iter().map(|&v| (v as f64 - mean).powi(2)).sum::<f64>() / n as f64;
        let qav = hs.iter().map(|&v| (v as f64).powi(2)).sum::<f64>() / n as f64;
        let (sd, ske, kur) = if n == 1 {
            (0.0, 0.0, 0.0)
        } else {
            let var_s = var * n as f64 / (n as f64 - 1.0);
            let m3: f64 = hs.iter().map(|&v| (v as f64 - mean).powi(3)).sum::<f64>() / n as f64;
            let m4: f64 = hs.iter().map(|&v| (v as f64 - mean).powi(4)).sum::<f64>() / n as f64;
            if var == 0.0 { (var_s.sqrt(), 0.0, 0.0) } else { (var_s.sqrt(), m3 / (var * var_s.sqrt()), m4 / (var * var_s)) }
        };
        let vals = [n as f64, mean, kur, hs[n - 1] as f64, hs[0] as f64, linear(hs, 0.25), linear(hs, 0.5), linear(hs, 0.75), linear(hs, 0.85), qav, ske, sd];
        for (j, v) in vals.iter().enumerate() {
            bands[(44 + j) * ncell + k] = if j == 0 { *v as f32 } else { r2(*v) };
        }
    }
}
