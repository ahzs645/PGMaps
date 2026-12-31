//! Command line for simple unquoted numeric/code CSVs. See README for units.
use pgmaps_forest::{inventory::slope, products::Product, Stem};
use std::{
    collections::{HashMap, HashSet},
    env, fs,
    io::{self, Write},
    time::Instant,
};
type E = Box<dyn std::error::Error>;
fn rows(name: &str, header: &str) -> Result<Vec<Vec<String>>, E> {
    let data = fs::read_to_string(name)?;
    let mut lines = data.lines();
    if lines.next() != Some(header) {
        return Err(format!("{name} expected header {header}").into());
    }
    let mut records = vec![];
    for (i, line) in lines.enumerate() {
        let r: Vec<String> = line.split(',').map(|s| s.trim().to_owned()).collect();
        if r.len() != header.split(',').count() || r.iter().any(|s| s.is_empty() || s.contains('"'))
        {
            return Err(format!("{name} invalid record on line {}", i + 2).into());
        }
        records.push(r);
    }
    if records.is_empty() {
        return Err(format!("{name} empty file").into());
    }
    Ok(records)
}
fn main() -> Result<(), E> {
    let args: Vec<_> = env::args().skip(1).collect();
    let mut out = io::BufWriter::new(io::stdout().lock());
    if args.len() == 3 && args[0] == "hegyi" {
        use pgmaps_forest::inventory::{hegyi, Neighbour};
        let data = rows(&args[1], "id,x,y,size,code")?;
        let mut seen = HashSet::new();
        let mut trees = vec![];
        for row in &data {
            if !seen.insert(&row[0]) {
                return Err("duplicate tree ID".into());
            }
            trees.push(Neighbour {
                x: row[1].parse()?,
                y: row[2].parse()?,
                size: row[3].parse()?,
                species: &row[4],
            });
        }
        let values = hegyi(&trees, args[2].parse()?, 1., 0.)?;
        writeln!(out, "id,intra,inter")?;
        for (t, v) in data.iter().zip(values) {
            writeln!(out, "{},{},{}", t[0], v[0], v[1])?;
        }
        return Ok(out.flush()?);
    }
    if args.len() == 3 && args[0] == "diameters" {
        use pgmaps_forest::inventory::{estimate, HeightBin};
        let mut bins = vec![];
        for t in rows(&args[1],"zone,species,height_min_m,trees,sum_dbh,sum_d2,sum_gross,sum_net,lt12,to17,to25,to30,to35,large35")?{
            let mut counts=[0u64;6];
            for (dst,v)in counts.iter_mut().zip(&t[8..]){*dst=v.parse()?}
            if counts.iter().sum::<u64>()!=t[3].parse::<u64>()?{return Err("size counts do not balance".into())}
            bins.push(HeightBin{zone:t[0].clone(),lower_m:t[2].parse()?,sum_dbh:t[4].parse()?,counts});
        }
        writeln!(out, "id,mean_cm,eligible_share,large_share,pooled")?;
        let mut seen = HashSet::new();
        for t in rows(&args[2], "id,zone,height")? {
            if !seen.insert(t[0].clone()) {
                return Err("duplicate candidate ID".into());
            }
            let x = estimate(&bins, &t[1], t[2].parse()?).map_err(|e| format!("{}: {e}", t[0]))?;
            writeln!(
                out,
                "{},{},{},{},{}",
                t[0],
                x.mean_cm,
                x.shares[2..].iter().sum::<f64>(),
                x.shares[4..].iter().sum::<f64>(),
                x.pooled
            )?;
        }
        return Ok(out.flush()?);
    }
    if args.len() == 2 && args[0] == "scale" {
        let mut blocks = HashSet::new();
        let mut footprints = HashSet::new();
        let (mut area, mut volume, mut obs, mut ae) = (0., 0., 0., 0.);
        let mut definition = None;
        let mut checked = Vec::new();
        let header = "block,footprint_id,scale_footprint_id,definition,scale_definition,net_ha,forecast_m3,scaled_m3";
        for t in rows(&args[1], header)? {
            if !blocks.insert(t[0].clone()) {
                return Err("duplicate block".into());
            }
            if t[1] != t[2] || !footprints.insert(t[1].clone()) {
                return Err("duplicate or inconsistent footprint ID".into());
            }
            if t[3] != t[4] || definition.as_ref().is_some_and(|s| s != &t[3]) {
                return Err("inconsistent volume definition".into());
            }
            definition = Some(t[3].clone());
            let ha: f64 = t[5].parse()?;
            let y: f64 = t[6].parse()?;
            let o: f64 = t[7].parse()?;
            if !(ha > 0. && y >= 0. && o >= 0. && [ha, y, o].iter().all(|v| v.is_finite())) {
                return Err("invalid volume or area".into());
            }
            area += ha;
            volume += y;
            obs += o;
            ae += (y - o).abs();
            let per_ha = (y - o) / ha;
            if ![area, volume, obs, ae, per_ha]
                .iter()
                .all(|v| v.is_finite())
            {
                return Err("scale arithmetic overflow".into());
            }
            checked.push((t[0].clone(), ha, y, o, per_ha));
        }
        if obs <= 0. {
            return Err("zero total scale".into());
        }
        let bias = (volume - obs) / obs * 100.;
        let absolute = ae / obs * 100.;
        if !bias.is_finite() || !absolute.is_finite() {
            return Err("scale percentage overflow".into());
        }
        // A failed reconciliation must never leave a plausible partial report.
        writeln!(
            out,
            "block,net_ha,forecast_m3,scaled_m3,error_m3,error_m3ha"
        )?;
        for (block, ha, y, o, per_ha) in checked {
            writeln!(out, "{block},{ha},{y},{o},{},{per_ha}", y - o)?;
        }
        eprintln!("net_ha={area} volume_bias_pct={bias} absolute_error_pct={absolute}");
        return Ok(out.flush()?);
    }
    if args.len() == 3 && args[0] == "canopy" {
        let data = rows(&args[1], "ha,predictor,net_m3ha")?;
        let mut inputs = vec![];
        for r in data {
            inputs.push((r[0].parse()?, r[1].parse()?, r[2].parse()?))
        }
        let b = slope(&inputs)?;
        let mut seen = HashSet::new();
        writeln!(out, "id,area_ha,net_m3ha,net_m3")?;
        for r in rows(&args[2], "id,ha,predictor")? {
            let ha: f64 = r[1].parse()?;
            let x: f64 = r[2].parse()?;
            if !seen.insert(r[0].clone())
                || !(ha > 0. && ha.is_finite() && x >= 0. && x.is_finite())
            {
                return Err("bad or duplicate unit".into());
            }
            writeln!(out, "{},{ha},{},{}", r[0], b * x, b * x * ha)?;
        }
        return Ok(out.flush()?);
    }
    if !(5..=8).contains(&args.len()) {
        return Err("usage: pgmaps-forest MODEL trees.csv stump_dm top_cm min_dbh_cm [products.csv|-] [defects.csv|-] [repeats] OR pgmaps-forest canopy plots.csv units.csv".into());
    }
    let stump: usize = args[2].parse()?;
    let top: f64 = args[3].parse()?;
    let min: f64 = args[4].parse()?;
    if !min.is_finite() || min < 0. {
        return Err("invalid eligibility threshold".into());
    }
    let repeats: usize = args.get(7).map(|s| s.parse()).transpose()?.unwrap_or(1);
    if repeats == 0 {
        return Err("need one or more repetitions".into());
    }
    let mut ids = HashSet::new();
    let mut trees = vec![];
    for t in rows(&args[1], "id,zone,code,dbh,height")? {
        if !ids.insert(t[0].clone()) {
            return Err("duplicate tree ID".into());
        }
        let d = t[3].parse()?;
        let s = Stem::new(&args[0], &t[1], &t[2], d, t[4].parse()?, 1.)
            .map_err(|e| format!("{}: {e}", t[0]))?;
        trees.push((t[0].clone(), s, d >= min));
    }
    let mut labels = vec![];
    let mut products = vec![];
    if let Some(path) = args.get(5).filter(|s| *s != "-") {
        for r in rows(path, "name,length_dm,trim_dm,top_cm,value_per_m3,cut_cost")? {
            if labels.contains(&r[0]) || r[0].contains(['@', '|']) {
                return Err("invalid product name".into());
            }
            labels.push(r[0].clone());
            let p = Product {
                length_dm: r[1].parse()?,
                trim_dm: r[2].parse()?,
                min_top_cm: r[3].parse()?,
                value_per_m3: r[4].parse()?,
                cut_cost: r[5].parse()?,
            };
            if p.min_top_cm < top {
                return Err("product top must meet the stem minimum".into());
            }
            products.push(p);
        }
    }
    let mut defects = HashMap::new();
    if let Some(path) = args.get(6).filter(|s| *s != "-") {
        if products.is_empty() {
            return Err("defect intervals require a product schedule".into());
        }
        for r in rows(path, "id,from_dm,to_dm")? {
            if !ids.contains(&r[0]) {
                return Err("unknown tree in defect file".into());
            }
            defects
                .entry(r[0].clone())
                .or_insert_with(Vec::new)
                .push((r[1].parse()?, r[2].parse()?));
        }
    }
    let mut times = vec![];
    let mut results = Vec::with_capacity(trees.len());
    for _ in 0..repeats {
        results.clear();
        let start = Instant::now();
        for (id, stem, eligible) in &trees {
            let p = stem.profile(stump, top)?;
            let limits = defects.get(id).map(Vec::as_slice).unwrap_or(&[]);
            let mut logs = if products.is_empty() {
                vec![]
            } else {
                p.optimize(&products, limits)?
            };
            if !eligible {
                logs.clear()
            }
            results.push((
                id,
                *eligible,
                p.whole_m3,
                p.stump_m3,
                p.gross_m3,
                p.merchant_top_dm,
                logs,
            ));
        }
        std::hint::black_box(&results);
        times.push(start.elapsed().as_secs_f64());
    }
    times.sort_by(f64::total_cmp);
    eprintln!(
        "trees={} repeats={} median_seconds={:.9}",
        trees.len(),
        repeats,
        times[repeats / 2]
    );
    writeln!(out,"id,eligible,whole_m3,stump_m3,gross_above_stump_m3,eligible_m3,top_dm,logs,log_m3,objective,pattern")?;
    for (id, eligible, whole, st, vol, h, logs) in results {
        let y: f64 = logs.iter().map(|l| l.gross_m3).sum();
        let value: f64 = logs.iter().map(|l| l.value).sum();
        let pattern = logs
            .iter()
            .map(|l| format!("{}@{}-{}", labels[l.product], l.start_dm, l.end_dm))
            .collect::<Vec<_>>()
            .join("|");
        writeln!(
            out,
            "{id},{eligible},{whole},{st},{vol},{},{},{},{y},{value},{pattern}",
            if eligible { vol } else { 0. },
            h.map(|h| h.to_string()).unwrap_or_default(),
            logs.len()
        )?;
    }
    Ok(out.flush()?)
}
