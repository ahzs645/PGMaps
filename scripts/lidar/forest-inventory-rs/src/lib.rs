//! BC stem mensuration for compiled, already measured tree lists.
//! Taper and mensuration equations adapted from bcgov/FAIBBase by Yong Luo,
//! © Province of British Columbia. See NOTICE and LICENSE-FAIBBase.txt.
//! The bucking objective and inventory estimators are separate PGMaps experiments.
use std::{collections::HashMap, f64::consts::PI, sync::OnceLock};

pub mod inventory;
pub mod products;
const EPS: f64 = 1.4901161193847656e-8;
const AREA: f64 = PI / 40000.0;
pub type Result<T> = std::result::Result<T, &'static str>;

/// Index the bundled R exports once. ID numbers in keys.csv are local to each model.
type Index = HashMap<&'static str, HashMap<&'static str, HashMap<&'static str, [f64; 11]>>>;
fn index() -> &'static Index {
    static TABLES: OnceLock<Index> = OnceLock::new();
    TABLES.get_or_init(|| {
        let mut data: HashMap<_, Vec<_>> = HashMap::new();
        for row in include_str!("coeff.csv").lines() {
            let mut fields = row.split(',');
            let name = fields.next().unwrap();
            let mut a = [0.; 11];
            for (i, s) in fields.enumerate() {
                if !s.is_empty() {
                    a[i] = s.parse().expect("bad taper constant")
                }
            }
            data.entry(name).or_default().push(a);
        }
        let mut tables = Index::new();
        for row in include_str!("keys.csv").lines().skip(1) {
            let mut fields = row.split(',');
            let name = fields.next().unwrap();
            let zone = fields.next().unwrap();
            let sp = fields.next().unwrap();
            let id = fields.next().unwrap().parse::<usize>().unwrap();
            assert!(tables
                .entry(name)
                .or_default()
                .entry(zone)
                .or_default()
                .insert(sp, data[name][id - 1])
                .is_none());
        }
        tables
    })
}

/// Only explicit field aliases used by this trial. Prefer upstream group codes.
pub fn group(code: &str) -> &str {
    match code {
        "SW" | "SE" | "SB" | "SX" => "S",
        "BL" => "B",
        "EP" => "E",
        _ => code,
    }
}
#[derive(Debug, Clone, Copy)]
enum Form {
    Kozak,
    Old,
    Fiz,
}
#[derive(Debug, Clone, Copy)]
pub struct Stem {
    form: Form,
    coeff: [f64; 11],
    h: f64,
    d: f64,
    scale: f64,
    denom: f64,
    constant: f64,
}
#[derive(Debug, Clone)]
pub struct Profile {
    pub stump_dm: usize,
    pub diameter: Vec<f64>,
    // Integral over the bole above the stump. Both arrays start at the stump.
    pub cumulative: Vec<f64>,
    pub stump_m3: f64,
    pub whole_m3: f64,
    pub gross_m3: f64,
    pub merchant_top_dm: Option<usize>,
}

impl Stem {
    /// Height in m, DBH in cm. Use a broad BEC code, or a FIZ letter for KFIZ3.
    pub fn new(
        model: &str,
        zone: &str,
        species: &str,
        dbh: f64,
        height: f64,
        multiplier: f64,
    ) -> Result<Self> {
        let a = taper_coefficients(model, zone, species)?;
        Self::with_coefficients(model, a, dbh, height, multiplier)
    }
    /// Supply a row with the coefficient order and zero padding used by src/coeff.csv.
    pub fn with_coefficients(
        model: &str,
        a: [f64; 11],
        dbh: f64,
        height: f64,
        multiplier: f64,
    ) -> Result<Self> {
        if !matches!(
            model,
            "KBEC" | "KBEC_OLD" | "KBECQCI" | "KBECQCI_OLD" | "KFIZ3"
        ) || !a.iter().all(|v| v.is_finite())
        {
            return Err("unknown form or invalid taper parameters");
        }
        if !(dbh > 1.
            && dbh <= 1000.
            && height > 1.4
            && height <= 90.
            && multiplier.is_finite()
            && multiplier > 0.)
        {
            return Err("invalid DBH, height or multiplier");
        }
        let (form, scale, denom, constant) = match model {
            "KFIZ3" => (
                Form::Fiz,
                a[1] * dbh.powf(a[2]) * a[3].powf(dbh),
                1. - a[0].sqrt(),
                a[7] * dbh / height,
            ),
            "KBEC_OLD" | "KBECQCI_OLD" => (
                Form::Old,
                multiplier * a[10] * a[0] * dbh.powf(a[1]) * a[2].powf(dbh),
                0.9,
                a[3] + a[9] * height,
            ),
            _ => (
                Form::Kozak,
                multiplier * a[9] * a[0] * dbh.powf(a[1]) * height.powf(a[2]),
                1. - (1.3 / height).cbrt(),
                a[4] / (dbh / height).exp() + a[6] / dbh,
            ),
        };
        if !scale.is_finite() || !constant.is_finite() || !denom.is_finite() || denom <= 0. {
            return Err("invalid taper coefficient combination");
        }
        Ok(Self {
            form,
            coeff: a,
            h: height,
            d: dbh,
            scale,
            denom,
            constant,
        })
    }
    pub fn dib(&self, at: f64) -> Result<f64> {
        if !(at >= 0. && at <= self.h + 0.1) {
            return Err("invalid height along bole");
        }
        if at > self.h - 0.1 + EPS {
            return Ok(0.);
        }
        let a = &self.coeff;
        let z = at / self.h;
        let (x, p) = match self.form {
            Form::Kozak => {
                let q = 1. - z.cbrt();
                let x = q / self.denom;
                (
                    x,
                    self.constant
                        + a[3] * z.powi(4)
                        + a[5] * x.powf(0.1)
                        + a[7] * self.h.powf(q)
                        + a[8] * x,
                )
            }
            Form::Old => {
                let q = 1. - z.sqrt();
                (
                    q / self.denom,
                    self.constant
                        + a[4] * z.sqrt().sqrt()
                        + a[5] * z.cbrt()
                        + a[6] * z.sqrt()
                        + a[7] * q.asin()
                        + a[8] / (z + self.d / self.h),
                )
            }
            Form::Fiz => {
                let x = (1. - z.sqrt()) / self.denom;
                (
                    x,
                    self.constant
                        + a[4] * z * z
                        + a[5] * (z + 0.001).ln()
                        + a[6] * x.sqrt()
                        + a[8] * z.exp(),
                )
            }
        };
        let value = self.scale * x.powf(p);
        if !value.is_finite() || value < 0. {
            return Err("unstable taper");
        }
        Ok(value)
    }
    /// BC 10 cm sections. Integer indices avoid floating-point drift at cut positions.
    pub fn profile(&self, stump_dm: usize, top_cm: f64) -> Result<Profile> {
        if stump_dm > 13 || !(top_cm.is_finite() && top_cm > 0.) {
            return Err("invalid stump or minimum top");
        }
        let end = (self.h * 10. - EPS).ceil() as usize;
        let breast = self.dib(1.3)?;
        let mut diameter = Vec::with_capacity(end - stump_dm + 1);
        let mut cumulative = Vec::with_capacity(end - stump_dm + 1);
        let (mut gross, mut last, mut sum, mut merchant_top_dm) = (0., 0., 0., None);
        for i in stump_dm..=end {
            let mut d = self.dib(i as f64 / 10.)?;
            if i < 13 {
                d = d.max(breast)
            }
            if i > stump_dm {
                let slice = AREA * 0.05 * (d * d + last * last);
                if d + EPS >= top_cm {
                    gross += slice;
                    merchant_top_dm = Some(i)
                }
                sum += slice;
            }
            last = d;
            diameter.push(d);
            cumulative.push(sum);
        }
        let stump_m3 = AREA * diameter[0].powi(2) * stump_dm as f64 / 10.;
        Ok(Profile {
            stump_dm,
            diameter,
            cumulative,
            stump_m3,
            whole_m3: stump_m3 + sum,
            gross_m3: gross,
            merchant_top_dm,
        })
    }
}

/// Crosswalk two aligned sets of point IDs. Provide the same original returns in both arrays.
/// Zero and negative IDs are unassigned. They count against the other crown's overlap.
/// Return (primary ID, best secondary ID, shared returns, point IoU), sorted by primary ID.
pub fn agreement(a: &[i32], b: &[i32]) -> Result<Vec<(i32, i32, usize, f64)>> {
    use std::collections::BTreeMap;
    if a.len() != b.len() {
        return Err("point arrays are not aligned");
    }
    let mut left = HashMap::<i32, usize>::new();
    let mut right = HashMap::<i32, usize>::new();
    let mut shared = HashMap::<(i32, i32), usize>::new();
    for (&x, &y) in a.iter().zip(b) {
        if x > 0 {
            *left.entry(x).or_default() += 1
        }
        if y > 0 {
            *right.entry(y).or_default() += 1
        }
        if x > 0 && y > 0 {
            *shared.entry((x, y)).or_default() += 1
        }
    }
    let mut best: BTreeMap<i32, (i32, usize, f64)> =
        left.keys().map(|&id| (id, (0, 0, 0.))).collect();
    for ((i, j), count) in shared {
        let score = count as f64 / (left[&i] + right[&j] - count) as f64;
        let current = best.get_mut(&i).unwrap();
        if score > current.2 || (score == current.2 && j < current.0) {
            *current = (j, count, score)
        }
    }
    Ok(best
        .into_iter()
        .map(|(i, (j, c, s))| (i, j, c, s))
        .collect())
}

pub mod forestry;
/// Exported coefficient sets, keyed by original taper form, geographic code and species group.
pub fn taper_coefficients(model: &str, zone: &str, species: &str) -> Result<[f64; 11]> {
    index()
        .get(model)
        .and_then(|z| z.get(zone))
        .and_then(|s| s.get(group(species)))
        .copied()
        .ok_or("unknown taper key")
}
#[cfg(feature = "gdal")]
pub mod gis;
pub mod survey;
pub mod tables;
