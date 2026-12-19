//! Adapted from FAIBBase. Scalar inputs, explicit missing results and SI units.
//! See NOTICE. Projected height (m), breast and inside-bark diameter (cm).
use crate::{Result, Stem, AREA, EPS};
use std::{collections::HashMap, sync::OnceLock};
#[derive(Clone, Copy, Debug)]
pub enum Source {
    Lambert2005,
    Ung2008,
}
#[derive(Clone, Copy, Debug)]
pub struct Mass {
    pub wood: f64,
    pub bark: f64,
    pub branches: f64,
    pub foliage: f64,
    pub generic: bool,
}
impl Mass {
    pub fn kg(&self) -> f64 {
        self.wood + self.bark + self.foliage + self.branches
    }
}
pub fn species_name(source: &str, genus: &str, code: &str) -> Result<&'static str> {
    let mut seen = false;
    for row in include_str!("species.csv").lines() {
        let mut r = row.split(',');
        if r.next() != Some(source) {
            continue;
        }
        seen = true;
        let g = r.next().unwrap();
        if (g.is_empty() || g == genus) && r.next() == Some(code) {
            return Ok(r.next().unwrap());
        }
    }
    if seen {
        Ok("unknown")
    } else {
        Err("unknown inventory source")
    }
}
/// Unsupported species without height return None. The height model uses an
/// explicit generic equation for unsupported species, as in the upstream source.
pub fn biomass(name: &str, dbh: f64, height: Option<f64>, source: Source) -> Result<Option<Mass>> {
    if !(dbh > 0. && dbh.is_finite() && height.is_none_or(|x| x > 0. && x.is_finite())) {
        return Err("invalid diameter or height");
    }
    let form = match (source, height) {
        (Source::Lambert2005, None) => "LD",
        (Source::Lambert2005, _) => "L",
        (Source::Ung2008, None) => "UD",
        _ => "U",
    };
    type Bio = HashMap<(&'static str, &'static str), [f64; 12]>;
    static EQ: OnceLock<Bio> = OnceLock::new();
    let eq = EQ.get_or_init(|| {
        include_str!("biomass.csv")
            .lines()
            .map(|line| {
                let mut it = line.split(',');
                let key = (it.next().unwrap(), it.next().unwrap());
                (
                    key,
                    std::array::from_fn(|_| it.next().unwrap().parse().unwrap()),
                )
            })
            .collect()
    });
    let specific = eq.get(&(name, form));
    let Some(c) = specific.or_else(|| eq.get(&("*", form))) else {
        return Ok(None);
    };
    let f = |j: usize| c[j] * dbh.powf(c[j + 1]) * height.unwrap_or(1.).powf(c[j + 2]);
    let m = Mass {
        wood: f(0),
        bark: f(3),
        branches: f(6),
        foliage: f(9),
        generic: specific.is_none() || name == "*",
    };
    if !m.kg().is_finite() {
        return Err("biomass overflow");
    }
    Ok(Some(m))
}
/// Ordered Dave SI equations. Inputs are heights in metres by species,
/// not yield curves or age projections.
pub fn site_index(
    target: &str,
    zone: &str,
    subzone: &str,
    available: &[(&str, f64)],
) -> Result<Option<f64>> {
    let valid = |s: &str| {
        "sw sx se bl pl fd hw ss cw at lw sb ba bg pw lt hm pa dr py"
            .split_whitespace()
            .any(|v| v == s)
    };
    let to = target.to_ascii_lowercase();
    let t = to.as_str();
    if !valid(t) {
        return Err("invalid site-index target");
    }
    let mut values = HashMap::new();
    for &(k, x) in available {
        let k = k.to_ascii_lowercase();
        if !valid(&k) || !x.is_finite() || x <= 0. || values.insert(k, x).is_some() {
            return Err("bad or repeated site index");
        }
    }
    let coast = matches!(zone, "CWH" | "CDF" | "MH");
    let lookup = |rule: &str| -> Option<f64> {
        for row in include_str!("si.csv").lines() {
            let mut r = row.split(',');
            if r.next() != Some(rule) {
                continue;
            }
            let check = r.next()?;
            let region = r.next()?;
            if !check.is_empty() && !values.contains_key(check) {
                continue;
            }
            if !match region {
                "coast" => coast,
                "inland" => !coast,
                "dry" => coast && matches!(subzone, "ds" | "db" | "xm"),
                _ => true,
            } {
                continue;
            }
            let x = values.get(r.next()?)?;
            return Some(r.next()?.parse::<f64>().unwrap() + x * r.next()?.parse::<f64>().unwrap());
        }
        None
    };
    let suffix = match t {
        "hw" | "fd" => {
            if coast {
                "c"
            } else {
                "i"
            }
        }
        "sx" if coast => "c",
        _ => "",
    };
    let mut result = lookup(&format!("{t}{suffix}_si"));
    if result.is_none() {
        if matches!(t, "sw" | "ss" | "se" | "sx") {
            let donor = if t == "sw" && values.contains_key("se") {
                "se"
            } else if values.contains_key("sx") {
                "sx"
            } else {
                "sw"
            };
            if values.contains_key(donor) {
                result = lookup(&format!("{t}_from_{donor}"))
            }
        } else {
            result = lookup(t)
        }
    }
    if result.is_none() && matches!(t, "pw" | "ss") && values.contains_key("fd") {
        result = lookup(&format!("{t}_from_fd"))
    }
    Ok(result)
}
pub fn projected_height(value: Option<f64>) -> Result<Option<f64>> {
    if value.is_some_and(|h| !h.is_finite() || h <= 0.) {
        Err("invalid projected height")
    } else {
        Ok(value)
    }
}
/// Reconstruct potential height from the break's height and inside-bark diameter.
pub fn broken_height(
    model: &str,
    zone: &str,
    sp: &str,
    dbh: f64,
    h: f64,
    dib: f64,
    mult: f64,
    legacy: bool,
) -> Result<Option<f64>> {
    if ![h, dib, dbh, mult].iter().all(|v| v.is_finite() && *v > 0.) {
        return Err("invalid broken top");
    }
    if dib > dbh || !(1.4..=60.).contains(&h) {
        return Ok(None);
    }
    let mut x = if legacy {
        ((h * dbh / (dbh - dib) + 0.3) * 3.).min(76.)
    } else {
        (66.6 + h) / 2.
    };
    let mut step = if legacy { (x - h - 0.1) / 10. } else { x - h };
    let mut last = x;
    let mut reported = x;
    for _ in 0..50 {
        reported = x;
        if (legacy && (step < 0.101 || x < h)) || (!legacy && step < 0.1 - EPS) {
            break;
        }
        let delta = Stem::new(model, zone, sp, dbh, x, mult)?.dib(h)? - dib;
        if delta.abs() < if legacy { 0.0005 } else { 0.01 - EPS } {
            break;
        }
        if legacy {
            if delta > 0. {
                last = x;
                x -= step
            } else {
                x = last;
                step /= 2.
            }
        } else {
            step /= 2.;
            x -= step * delta.signum()
        }
    }
    Ok(Some(reported))
}
#[derive(Clone, Copy, Debug)]
pub enum Break {
    Height(f64),
    Diameter(f64),
}
#[derive(Clone, Copy, Debug, Default)]
pub struct Section {
    pub end_m: f64,
    pub dib: f64,
    pub gross: f64,
    pub merchantable: f64,
}
#[derive(Debug, Default)]
pub struct Accounting {
    pub stump: f64,
    pub whole: f64,
    pub below_top: f64,
    pub above_top: f64,
    pub top_m: Option<f64>,
    pub below_break: f64,
    pub above_break: f64,
    pub break_log: Option<usize>,
    pub top_log: Option<usize>,
    pub logs: Vec<Section>,
    pub sections: Vec<Section>,
    /// Sum over available eligible sections.
    pub psp_merchantable: f64,
    /// Strict R matrix result. NA propagates through a sum of unfilled cells.
    pub psp_reported: Option<f64>,
}
impl Stem {
    /// Volume over decimetre slices. Break volumes exclude the stump. The
    /// upstream log matrix includes stump at column 0. Supply only wood lengths here.
    pub fn account(
        &self,
        stump: f64,
        breast: f64,
        top: f64,
        broken: Option<Break>,
        logs: &[f64],
        min_length: f64,
    ) -> Result<Accounting> {
        if !(stump >= 0.
            && stump <= breast
            && breast < self.h
            && top > 0.
            && top.is_finite()
            && min_length >= 0.
            && min_length.is_finite())
            || logs.iter().any(|x| !x.is_finite() || *x <= 0.)
        {
            return Err("invalid dimensions");
        }
        match broken {
            Some(Break::Height(x)) if !(x >= stump && x <= self.h) => {
                return Err("invalid break height")
            }
            Some(Break::Diameter(x)) if !(x.is_finite() && x > 0.) => {
                return Err("invalid break diameter")
            }
            _ => (),
        }
        let bh = self.dib(breast)?;
        let mut prev = self.dib(stump)?.max(bh);
        let mut a = Accounting::default();
        a.stump = AREA * stump * prev * prev;
        a.whole = a.stump;
        a.logs.push(Section {
            end_m: stump,
            dib: prev,
            gross: a.stump,
            merchantable: 0.,
        });
        let mut id = 1;
        let mut bound = stump + logs.first().copied().unwrap_or(f64::INFINITY);
        for i in 1..=((self.h - stump) * 10. - EPS).ceil() as usize {
            let at = stump + i as f64 / 10.;
            let mut d = self.dib(at)?;
            if at < breast {
                d = d.max(bh)
            }
            let v = AREA * 0.05 * (prev * prev + d * d);
            prev = d;
            a.whole += v;
            let mv = if d + EPS >= top {
                a.below_top += v;
                a.top_m = Some(at);
                v
            } else {
                a.above_top += v;
                0.
            };
            a.sections.push(Section {
                end_m: at,
                dib: d,
                gross: v,
                merchantable: mv,
            });
            if let Some(b) = broken {
                if match b {
                    Break::Height(x) => at + EPS < x,
                    Break::Diameter(x) => d + EPS >= x,
                } {
                    a.below_break += v;
                    if !logs.is_empty() {
                        a.break_log = Some(id)
                    }
                } else {
                    a.above_break += v
                }
            }
            if !logs.is_empty() {
                if id > logs.len() {
                    return Err("log matrix shorter than profile");
                }
                if a.logs.len() == id {
                    a.logs.push(Section::default())
                }
                let s = &mut a.logs[id];
                s.gross += v;
                s.merchantable += mv;
                s.end_m = at;
                s.dib = d;
                a.top_log = Some(id);
                // Upstream advances only after booking the slice that first exceeds the boundary.
                if at > bound + EPS {
                    id += 1;
                    bound += logs.get(id - 1).copied().unwrap_or(0.)
                }
            }
        }
        a.psp_merchantable = a
            .logs
            .iter()
            .skip(1)
            .zip(logs)
            .filter(|(_, l)| **l + EPS >= min_length)
            .map(|(s, _)| s.merchantable)
            .sum();
        if !logs.is_empty()
            && logs.iter().enumerate().all(|(i, &len)| {
                len + EPS < min_length || a.logs.get(i + 1).is_some_and(|s| s.merchantable > 0.)
            })
        {
            a.psp_reported = Some(a.psp_merchantable);
        }
        if a.top_m.is_some_and(|h| h + EPS < stump + min_length) {
            a.below_top = 0.
        }
        Ok(a)
    }
    /// treeProfile/treeVolume use completed 10 cm sections and a strict break cutoff.
    pub fn tree_volumes(
        &self,
        stump: f64,
        breast: f64,
        top: f64,
        break_m: Option<f64>,
    ) -> Result<(f64, f64, f64)> {
        if break_m.is_some_and(|v| !v.is_finite() || v <= 0.) {
            return Err("invalid break");
        }
        let a = self.account(stump, breast, top, None, &[], 0.)?;
        let limit = break_m
            .filter(|&v| v <= self.h + EPS)
            .unwrap_or(f64::INFINITY);
        let mut w = if stump + EPS < limit { a.stump } else { 0. };
        let mut m = 0.;
        for s in a.sections {
            if s.end_m <= self.h + EPS && s.end_m + EPS < limit {
                w += s.gross;
                m += s.merchantable
            }
        }
        Ok((a.stump, w, m))
    }
}
