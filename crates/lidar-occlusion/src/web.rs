//! Thin WebAssembly bindings. All coordinates and GPS times stay double precision.
use super::*;
use las::point::Classification;
use std::io::Cursor;
use wasm_bindgen::prelude::*;

const MAX_POINTS: usize = 500_000;
const STRIDE: usize = 9;

fn integer(x: f64, max: u32) -> Result<u32, String> {
    if !(0.0..=max as f64).contains(&x) || x.fract() != 0.0 {
        return Err("Invalid integer field in grid or return record".into());
    }
    Ok(x as u32)
}
fn point(p: &[f64]) -> Result<Point, String> {
    let xyz: Point = p.try_into().map_err(|_| "Expected three coordinates")?;
    if !geometry::valid(xyz) {
        return Err("Invalid coordinates".into());
    }
    Ok(xyz)
}
fn grid(g: &[f64]) -> Result<Grid, String> {
    let &[x, y, z, nx, ny, nz, size] = g else {
        return Err("Expected [xmin,ymin,zmin,nx,ny,nz,cellSize]".into());
    };
    Grid::new(
        [x, y, z],
        [
            integer(nx, 4096)? as usize,
            integer(ny, 4096)? as usize,
            integer(nz, 4096)? as usize,
        ],
        size,
    )
    .map_err(Into::into)
}

/// Input four XYZ triples. Output closest XYZ on AB then closest XYZ on CD.
#[wasm_bindgen]
pub fn closest(a: &[f64], b: &[f64], c: &[f64], d: &[f64]) -> Result<Vec<f64>, String> {
    let (p, q) = closest_segments(point(a)?, point(b)?, point(c)?, point(d)?)?;
    Ok([p, q].concat())
}

/// Flat X-fastest cell indices crossed by the clipped segment.
#[wasm_bindgen]
pub fn traverse(spec: &[f64], start: &[f64], end: &[f64]) -> Result<Vec<u32>, String> {
    let mut ids = Vec::new();
    grid(spec)?.traverse(point(start)?, point(end)?, |i| ids.push(i as u32));
    Ok(ids)
}

/// Decode a small LAS/LAZ plot. Exclude withheld and noise records.
/// Rows: x, y, z, gpsTime, sourceId, scannerChannel, returnNumber, count, groundOrWater.
#[wasm_bindgen]
pub fn decode_las(bytes: Vec<u8>) -> Result<Vec<f64>, String> {
    if bytes.len() > 32 * 1024 * 1024 || !bytes.starts_with(b"LASF") || bytes.len() < 227 {
        return Err("Choose a valid LAS or LAZ plot up to 32 MiB".into());
    }
    let mut reader = las::Reader::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let count = reader.header().number_of_points();
    if count == 0 || count > MAX_POINTS as u64 {
        return Err("Crop to a plot with 1–500,000 returns first".into());
    }
    if !reader.header().point_format().has_gps_time {
        return Err("LAS point format has no GPS time".into());
    }
    let mut rows = Vec::with_capacity(count as usize * STRIDE);
    let mut left = count;
    while left > 0 {
        let chunk = reader
            .read_points(left.min(16_384))
            .map_err(|e| e.to_string())?;
        if chunk.is_empty() {
            return Err("Truncated LAS/LAZ input".into());
        }
        left -= chunk.len() as u64;
        for p in chunk.points() {
            let p = p.map_err(|e| e.to_string())?;
            if p.is_withheld
                || matches!(
                    p.classification,
                    Classification::LowPoint | Classification::HighNoise
                )
            {
                continue;
            }
            let ground = matches!(
                p.classification,
                Classification::Ground | Classification::Water
            );
            rows.extend([
                p.x,
                p.y,
                p.z,
                p.gps_time.ok_or("Missing GPS time")?,
                p.point_source_id as f64,
                p.scanner_channel as f64,
                p.return_number as f64,
                p.number_of_returns as f64,
                f64::from(ground),
            ]);
        }
    }
    if rows.is_empty() {
        return Err("No usable returns in file".into());
    }
    Ok(rows)
}

#[wasm_bindgen]
pub struct Analysis {
    reconstruction: Reconstruction,
    volume: Volume,
}
#[wasm_bindgen]
impl Analysis {
    /// Number of distinct (source, scanner channel, GPS time) groups.
    pub fn groups(&self) -> usize {
        self.reconstruction.groups
    }
    /// Ambiguous, incomplete or out-of-order pulse groups.
    pub fn incomplete(&self) -> usize {
        self.reconstruction.incomplete
    }
    /// [source,channel,time,x,y,z,support,rms] per sensor fit.
    pub fn track(&self) -> Vec<f64> {
        self.reconstruction
            .track
            .iter()
            .flat_map(|s| {
                [
                    s.key.source as f64,
                    s.key.channel as f64,
                    s.key.time,
                    s.origin[0],
                    s.origin[1],
                    s.origin[2],
                    s.support as f64,
                    s.rms,
                ]
            })
            .collect()
    }
    /// [source,channel,time,originX,originY,originZ,lastX,lastY,lastZ,groundOrWater] per traced pulse.
    pub fn beams(&self) -> Vec<f64> {
        self.reconstruction
            .beams
            .iter()
            .flat_map(|b| {
                [
                    b.key.source as f64,
                    b.key.channel as f64,
                    b.key.time,
                    b.origin[0],
                    b.origin[1],
                    b.origin[2],
                    b.last[0],
                    b.last[1],
                    b.last[2],
                    f64::from(b.ground),
                ]
            })
            .collect()
    }
    /// X fastest, then Y, then Z. 0 unknown, 1 occluded, 2 empty, 3 filled.
    pub fn cells(&self) -> Vec<u8> {
        self.volume.cells.iter().map(|&c| c as u8).collect()
    }
}

/// Analyze decoded return rows and [xmin,ymin,zmin,nx,ny,nz,cellSize] in metres.
/// Copy out the required arrays and call free() on the result.
#[wasm_bindgen]
pub fn analyze_plot(rows: &[f64], spec: &[f64], window_seconds: f64) -> Result<Analysis, String> {
    let grid = grid(spec)?;
    if rows.is_empty() || rows.len() > MAX_POINTS * STRIDE || !rows.len().is_multiple_of(STRIDE) {
        return Err("Pass 1–500,000 rows of nine numbers".into());
    }
    let mut returns = Vec::with_capacity(rows.len() / STRIDE);
    for r in rows.chunks_exact(STRIDE) {
        returns.push(Return {
            xyz: point(&r[..3])?,
            key: Key {
                time: r[3],
                source: integer(r[4], 65535)? as u16,
                channel: integer(r[5], 3)? as u8,
            },
            number: integer(r[6], 15)? as u8,
            count: integer(r[7], 15)? as u8,
            ground: integer(r[8], 1)? == 1,
        });
    }
    let (reconstruction, volume) = analyze(&returns, grid, window_seconds)?;
    Ok(Analysis {
        reconstruction,
        volume,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use las::{point::Format, Builder, Point, Writer};

    #[test]
    fn las_and_laz_keep_pulse_fields_and_filter_noise() {
        for compressed in [false, true] {
            let mut builder = Builder::from((1, 4));
            builder.point_format = Format::new(6).unwrap();
            builder.point_format.is_compressed = compressed;
            let mut writer =
                Writer::new(Cursor::new(Vec::new()), builder.into_header().unwrap()).unwrap();
            let echo = Point {
                x: 102.,
                y: 4.,
                z: 3.,
                gps_time: Some(2952.001),
                point_source_id: 27,
                scanner_channel: 2,
                number_of_returns: 2,
                return_number: 2,
                classification: Classification::Ground,
                ..Point::default()
            };
            writer.write_point(echo.clone()).unwrap();
            writer
                .write_point(Point {
                    is_withheld: true,
                    ..echo.clone()
                })
                .unwrap();
            writer
                .write_point(Point {
                    classification: Classification::HighNoise,
                    ..echo
                })
                .unwrap();
            let rows = decode_las(writer.into_inner().unwrap().into_inner()).unwrap();
            assert_eq!(rows, [102., 4., 3., 2952.001, 27., 2., 2., 2., 1.]);
        }
    }
    #[test]
    fn missing_time_is_explicit() {
        let mut writer = Writer::new(Cursor::new(Vec::new()), las::Header::default()).unwrap();
        writer.write_point(Point::default()).unwrap();
        let bytes = writer.into_inner().unwrap().into_inner();
        assert!(decode_las(bytes).unwrap_err().contains("GPS time"));
    }
}
