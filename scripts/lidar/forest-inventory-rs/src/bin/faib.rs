//! Small command-line entry points for field and batch integration testing.
use pgmaps_forest::{forestry::*, survey::*, Stem};
use std::error::Error;
const USAGE: &str = r#"faib biomass 2005|2008 "white spruce" DBH_cm [height_m]
faib species source genus code
faib site target zone subzone from site_index_m [from site_index_m ...]
faib broken form zone species DBH_cm break_m break_dib_cm [legacy]
faib account form zone species DBH_cm height_m stump_m top_cm break_m|- [log_m ...]
faib field radius_m boundary_bearing distance_m walk|mirage ID bearing distance [ID bearing distance ...]
With --features gdal
faib xy from_epsg to_epsg x y
faib attributes dataset layer_index epsg x y bec|tsa|fiz|tfl|own
faib raster directory epsg x y species [species ...]"#;
fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let a: Vec<_> = args.iter().map(String::as_str).collect();
    let number = |v: &str| v.parse::<f64>();
    match a.as_slice() {
        [] | ["--help"] => println!("{USAGE}"),
        ["biomass", year, name, d, h @ ..] if h.len() <= 1 => {
            let source = match *year {
                "2005" => Source::Lambert2005,
                "2008" => Source::Ung2008,
                _ => return Err("unknown source".into()),
            };
            let m = biomass(
                name,
                number(d)?,
                h.first().map(|v| number(v)).transpose()?,
                source,
            )?
            .ok_or("no applicable biomass equation")?;
            println!(
                "wood_kg,bark_kg,branches_kg,foliage_kg,total_kg,generic\n{},{},{},{},{},{}",
                m.wood,
                m.bark,
                m.branches,
                m.foliage,
                m.kg(),
                m.generic
            );
        }
        ["species", source, genus, code] => println!("{}", species_name(source, genus, code)?),
        ["site", target, zone, sub, t @ ..] if !t.is_empty() && t.len() % 2 == 0 => {
            let mut values = vec![];
            for w in t.chunks_exact(2) {
                values.push((w[0], number(w[1])?))
            }
            println!(
                "{}",
                site_index(target, zone, sub, &values)?.ok_or("no applicable conversion")?
            );
        }
        ["broken", form, zone, sp, d, h, dib, m @ ..] if m.is_empty() || m == ["legacy"] => {
            println!(
                "{}",
                broken_height(
                    form,
                    zone,
                    sp,
                    number(d)?,
                    number(h)?,
                    number(dib)?,
                    1.,
                    !m.is_empty()
                )?
                .ok_or("invalid break location")?
            )
        }
        ["account", form, zone, sp, d, h, stump, top, br, t @ ..] => {
            let stem = Stem::new(form, zone, sp, number(d)?, number(h)?, 1.)?;
            let b = if *br == "-" {
                None
            } else {
                Some(Break::Height(number(br)?))
            };
            let logs = t.iter().map(|x| number(x)).collect::<Result<Vec<_>, _>>()?;
            let m = stem.account(number(stump)?, 1.3, number(top)?, b, &logs, 3.)?;
            println!("whole_m3,stump_m3,below_top_m3,above_top_m3,below_break_m3,above_break_m3,psp_m3\n{},{},{},{},{},{},{}",m.whole,m.stump,m.below_top,m.above_top,if b.is_some(){m.below_break.to_string()}else{String::new()},if b.is_some(){m.above_break.to_string()}else{String::new()},m.psp_reported.map(|v|v.to_string()).unwrap_or_default());
        }
        ["field", r, b, d, how, t @ ..] if !t.is_empty() && t.len() % 3 == 0 => {
            let mut v = vec![];
            for u in t.chunks_exact(3) {
                v.push((u[0].parse()?, number(u[1])?, number(u[2])?))
            }
            let method = match *how {
                "walk" => Correction::WalkThrough,
                "mirage" => Correction::Mirage,
                _ => return Err("unknown correction".into()),
            };
            println!(
                "{}",
                plot_svg(
                    &stem_map(&v)?,
                    Shape::Circle(number(r)?),
                    &[Boundary {
                        bearing: number(b)?,
                        distance: number(d)?
                    }],
                    method,
                    true
                )?
            )
        }
        #[cfg(feature = "gdal")]
        ["xy", from, to, x, y] => {
            let p = pgmaps_forest::gis::reproject(
                &[(number(x)?, number(y)?)],
                from.parse()?,
                to.parse()?,
            )?[0];
            println!("{},{}", p.0, p.1)
        }
        #[cfg(feature = "gdal")]
        ["attributes", file, l, epsg, x, y, how] => {
            use pgmaps_forest::gis::*;
            let attr = match *how {
                "bec" => Attribute::Bec,
                "tsa" => Attribute::Tsa,
                "fiz" => Attribute::Fiz,
                "tfl" => Attribute::Tfl,
                "own" => Attribute::Ownership,
                _ => return Err("unknown attribute".into()),
            };
            for v in spatial(
                std::path::Path::new(file),
                l.parse()?,
                epsg.parse()?,
                &[(number(x)?, number(y)?)],
                attr,
            )?
            .remove(0)
            {
                println!(
                    "{}",
                    v.into_iter()
                        .map(Option::unwrap_or_default)
                        .collect::<Vec<_>>()
                        .join("\t")
                )
            }
        }
        #[cfg(feature = "gdal")]
        ["raster", dir, epsg, x, y, sp @ ..] if !sp.is_empty() => {
            use pgmaps_forest::gis::*;
            let m = si_in_bc(
                std::path::Path::new(dir),
                sp,
                epsg.parse()?,
                Coverage::Points(&[(number(x)?, number(y)?)]),
            )?;
            for (name, v) in sp.iter().zip(&m[0].values) {
                println!("{name},{}", v.map(|z| z.to_string()).unwrap_or_default())
            }
        }
        _ => return Err(USAGE.into()),
    }
    Ok(())
}
