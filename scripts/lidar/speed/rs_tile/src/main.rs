//! A LidarBC tile's bare earth and canopy height model on CPUs alone, by FAIB's method read exactly:
//! every return's height above a TIN of the ground returns, interpolated at the return itself (as
//! LAStools' `lasheight` does), and the highest return in each 1 m cell (`lasgrid -highest`).
//!
//! `rs_tile <laz> <out dir> [--albers [--albers-lattice M]] [--grid x0,y1,width,height] [--fields used|all] [--threads N]
//!   [--neighbours a.laz,b.laz,...]`
//!
//! - The LAZ is read whole into memory and its chunks decompressed in parallel (laz-rs), only the
//!   fields used (XY, returns, Z, classification and its flags) unless `--fields all`.
//! - `--albers` moves every return from NAD83(CSRS) UTM to BC Albers (EPSG:3153) in closed form, the
//!   same series as `../reproject.py` (PROJ's own pipeline to within picometres);
//!   `--albers-lattice M` instead interpolates it from exact nodes every M metres over the tile, and
//!   reports the largest difference from the exact formula on a sample of the returns.
//! - The ground is triangulated in 250 m chunks with 20 m buffers (spade), all chunks in parallel.
//!   The bare earth is the TIN at each 1 m cell centre; each return's height is the TIN at the return.
//! - `--neighbours` adds the returns of other tiles that fall in the grid or its buffer (`--buffer`
//!   metres, 20 by default, FAIB's), read the same way, so edge cells see the next tile as FAIB's do,
//!   and the corners of the grid outside this tile's own footprint are made from the next tile's.
//! - Noise (7, 18) is dropped; withheld returns are never ground and never in the CHM; heights above
//!   80 m are dropped and below 0 set to 0.
//!
//! - `--gpu` (built with `--features gpu`) computes the heights and the highest return per cell on the
//!   GPU (`gpu.rs`, `heights.wgsl`) from the same chunk TINs; `--gpu-check` also runs the CPU path,
//!   reports how many cells agree, and traces the CHM cells more than 1 cm apart return by return. `--synthetic WxH[xD]` makes a test tile (W by H metres, D returns a square
//!   metre above the ground, 20 by default) instead of reading a LAZ.
//!
//! Writes `bem.f32` and `chm.f32` (row-major from the top-left, NaN where empty) and `rs_tile.json`
//! (grid, counts, timings by step). `rs_to_tif.py` turns them into FAIB's two-band GeoTIFF.

use laz::laszip::ChunkTable;
use laz::{DecompressionSelection, LazVlr};
use rayon::prelude::*;
use spade::{DelaunayTriangulation, HasPosition, Point2, PositionInTriangulation, Triangulation};
use std::io::Cursor;
use std::time::Instant;

#[cfg(feature = "gpu")]
mod gpu;

const CHUNK: f64 = 250.0;
const DEFAULT_BUFFER: f64 = 20.0;
const MAX_HEIGHT: f32 = 80.0;

// ---------- BC Albers in closed form (see ../reproject.py) ----------
const A: f64 = 6378137.0;
const F: f64 = 1.0 / 298.257222101;

struct Albers {
    big_a: f64,
    beta: [f64; 6],
    delta: [f64; 6],
    e2: f64,
    e: f64,
    n: f64,
    c: f64,
    rho0: f64,
}

impl Albers {
    fn new() -> Self {
        let n = F / (2.0 - F);
        let (n2, n3, n4, n5, n6) = (n * n, n.powi(3), n.powi(4), n.powi(5), n.powi(6));
        let big_a = A / (1.0 + n) * (1.0 + n2 / 4.0 + n4 / 64.0 + n6 / 256.0);
        let beta = [
            n / 2.0 - 2.0 * n2 / 3.0 + 37.0 * n3 / 96.0 - n4 / 360.0 - 81.0 * n5 / 512.0 + 96199.0 * n6 / 604800.0,
            n2 / 48.0 + n3 / 15.0 - 437.0 * n4 / 1440.0 + 46.0 * n5 / 105.0 - 1118711.0 * n6 / 3870720.0,
            17.0 * n3 / 480.0 - 37.0 * n4 / 840.0 - 209.0 * n5 / 4480.0 + 5569.0 * n6 / 90720.0,
            4397.0 * n4 / 161280.0 - 11.0 * n5 / 504.0 - 830251.0 * n6 / 7257600.0,
            4583.0 * n5 / 161280.0 - 108847.0 * n6 / 3991680.0,
            20648693.0 * n6 / 638668800.0,
        ];
        let delta = [
            2.0 * n - 2.0 * n2 / 3.0 - 2.0 * n3 + 116.0 * n4 / 45.0 + 26.0 * n5 / 45.0 - 2854.0 * n6 / 675.0,
            7.0 * n2 / 3.0 - 8.0 * n3 / 5.0 - 227.0 * n4 / 45.0 + 2704.0 * n5 / 315.0 + 2323.0 * n6 / 945.0,
            56.0 * n3 / 15.0 - 136.0 * n4 / 35.0 - 1262.0 * n5 / 105.0 + 73814.0 * n6 / 2835.0,
            4279.0 * n4 / 630.0 - 332.0 * n5 / 35.0 - 399572.0 * n6 / 14175.0,
            4174.0 * n5 / 315.0 - 144838.0 * n6 / 6237.0,
            601676.0 * n6 / 22275.0,
        ];
        let e2 = F * (2.0 - F);
        let e = e2.sqrt();
        let q = |deg: f64| {
            let s = deg.to_radians().sin();
            (1.0 - e2) * (s / (1.0 - e2 * s * s) - (1.0 / (2.0 * e)) * ((1.0 - e * s) / (1.0 + e * s)).ln())
        };
        let m = |deg: f64| {
            let s = deg.to_radians().sin();
            deg.to_radians().cos() / (1.0 - e2 * s * s).sqrt()
        };
        let (m1, m2) = (m(50.0), m(58.5));
        let (q0, q1, q2) = (q(45.0), q(50.0), q(58.5));
        let na = (m1 * m1 - m2 * m2) / (q2 - q1);
        let c = m1 * m1 + na * q1;
        let rho0 = A * (c - na * q0).sqrt() / na;
        Albers { big_a, beta, delta, e2, e, n: na, c, rho0 }
    }

    fn from_utm(&self, x: f64, y: f64, zone: i32) -> (f64, f64) {
        let k0 = 0.9996;
        let xi = y / (k0 * self.big_a);
        let eta = (x - 500000.0) / (k0 * self.big_a);
        let (mut xp, mut ep) = (xi, eta);
        for (j, b) in self.beta.iter().enumerate() {
            let k = 2.0 * (j as f64 + 1.0);
            xp -= b * (k * xi).sin() * (k * eta).cosh();
            ep -= b * (k * xi).cos() * (k * eta).sinh();
        }
        let chi = (xp.sin() / ep.cosh()).asin();
        let lam = ((-183 + 6 * zone) as f64).to_radians() + ep.sinh().atan2(xp.cos());
        let mut phi = chi;
        for (j, d) in self.delta.iter().enumerate() {
            phi += d * (2.0 * (j as f64 + 1.0) * chi).sin();
        }
        let s = phi.sin();
        let e2 = self.e2;
        let q = (1.0 - e2) * (s / (1.0 - e2 * s * s) - (1.0 / (2.0 * self.e)) * ((1.0 - self.e * s) / (1.0 + self.e * s)).ln());
        let rho = A * (self.c - self.n * q).sqrt() / self.n;
        let theta = self.n * (lam - (-126f64).to_radians());
        (1_000_000.0 + rho * theta.sin(), self.rho0 - rho * theta.cos())
    }
}

// ---------- reading ----------
struct Returns {
    x: Vec<f64>,
    y: Vec<f64>,
    z: Vec<f32>,
    ground: Vec<bool>,
    held: Vec<bool>,
}

/// BC Albers by bilinear interpolation on a lattice of exact nodes over the tile's UTM extent. The
/// map from UTM to Albers bends by about 1/R a metre, so across a cell of a few tens of metres the
/// straight-line error is of the order of (cell²/8)/R: well under a millimetre at 50 m. `rs_tile.json`
/// reports the largest error found against the exact formula on a sample of the returns.
struct AlbersLattice {
    x0: f64,
    y0: f64,
    step: f64,
    nx: usize,
    ny: usize,
    ax: Vec<f64>,
    ay: Vec<f64>,
}

impl AlbersLattice {
    fn new(a: &Albers, zone: i32, xmin: f64, ymin: f64, xmax: f64, ymax: f64, step: f64) -> Self {
        let (x0, y0) = (xmin - step, ymin - step);
        let nx = ((xmax - x0) / step).ceil() as usize + 2;
        let ny = ((ymax - y0) / step).ceil() as usize + 2;
        let mut ax = vec![0.0; nx * ny];
        let mut ay = vec![0.0; nx * ny];
        for j in 0..ny {
            for i in 0..nx {
                let (x, y) = a.from_utm(x0 + i as f64 * step, y0 + j as f64 * step, zone);
                ax[j * nx + i] = x;
                ay[j * nx + i] = y;
            }
        }
        AlbersLattice { x0, y0, step, nx, ny, ax, ay }
    }
    #[inline]
    fn at(&self, x: f64, y: f64) -> (f64, f64) {
        let fx = (x - self.x0) / self.step;
        let fy = (y - self.y0) / self.step;
        let i = (fx.floor() as usize).min(self.nx - 2);
        let j = (fy.floor() as usize).min(self.ny - 2);
        let (u, v) = (fx - i as f64, fy - j as f64);
        let k = j * self.nx + i;
        let bl = |g: &Vec<f64>| (1.0 - v) * ((1.0 - u) * g[k] + u * g[k + 1]) + v * ((1.0 - u) * g[k + self.nx] + u * g[k + self.nx + 1]);
        (bl(&self.ax), bl(&self.ay))
    }
}

struct Header {
    scale: [f64; 3],
    offset: [f64; 3],
    zone: i32,
    lattice_error_m: f64,
}

fn u16_at(b: &[u8], o: usize) -> u16 {
    u16::from_le_bytes(b[o..o + 2].try_into().unwrap())
}
fn u32_at(b: &[u8], o: usize) -> u32 {
    u32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}
fn i32_at(b: &[u8], o: usize) -> i32 {
    i32::from_le_bytes(b[o..o + 4].try_into().unwrap())
}
fn f64_at(b: &[u8], o: usize) -> f64 {
    f64::from_le_bytes(b[o..o + 8].try_into().unwrap())
}

/// The UTM zone from the file's WKT (`UTM zone 10N`), else 10.
fn zone_of(bytes: &[u8]) -> i32 {
    let text = String::from_utf8_lossy(&bytes[..bytes.len().min(200_000)]);
    if let Some(i) = text.find("UTM zone ") {
        let digits: String = text[i + 9..].chars().take_while(|c| c.is_ascii_digit()).collect();
        if let Ok(z) = digits.parse() {
            return z;
        }
    }
    10
}

fn read_laz(path: &str, fields_all: bool, albers: Option<&Albers>, lattice_step: f64, t: &mut Vec<(String, f64)>) -> (Returns, Header) {
    let t0 = Instant::now();
    let data = std::fs::read(path).expect("read laz");
    t.push(("read_file_s".into(), t0.elapsed().as_secs_f64()));

    let t0 = Instant::now();
    let header_size = u16_at(&data, 94) as usize;
    let point_offset = u32_at(&data, 96) as usize;
    let n_vlrs = u32_at(&data, 100) as usize;
    let record_len = u16_at(&data, 105) as usize;
    let scale = [f64_at(&data, 131), f64_at(&data, 139), f64_at(&data, 147)];
    let offset = [f64_at(&data, 155), f64_at(&data, 163), f64_at(&data, 171)];
    let mut pos = header_size;
    let mut vlr = None;
    for _ in 0..n_vlrs {
        let user = String::from_utf8_lossy(&data[pos + 2..pos + 18]).trim_end_matches('\0').to_string();
        let record_id = u16_at(&data, pos + 18);
        let len = u16_at(&data, pos + 20) as usize;
        if user == LazVlr::USER_ID && record_id == LazVlr::RECORD_ID {
            vlr = Some(LazVlr::read_from(&data[pos + 54..pos + 54 + len]).expect("laszip vlr"));
        }
        pos += 54 + len;
    }
    let vlr = vlr.expect("not a LAZ file");
    let zone = zone_of(&data[header_size..point_offset]);
    let mut cursor = Cursor::new(&data[..]);
    cursor.set_position(point_offset as u64);
    let table = ChunkTable::read_from(&mut cursor, &vlr).expect("chunk table");
    // the header's point count: LAS 1.4's 64-bit one, else the legacy 32-bit one
    let total = if data[25] >= 4 { u64::from_le_bytes(data[247..255].try_into().unwrap()) } else { u32_at(&data, 107) as u64 };
    let mut entries: Vec<laz::laszip::ChunkTableEntry> = table.as_ref().to_vec();
    // fixed-size chunks: laz-rs gives every entry the full chunk size, the last one too
    if !vlr.uses_variable_size_chunks() {
        if let Some((last, rest)) = entries.split_last_mut() {
            let before: u64 = rest.iter().map(|e| e.point_count).sum();
            last.point_count = total.checked_sub(before).expect("the header's point count is smaller than the chunk table's: the file is incomplete");
        }
    }
    // writers differ on whether the first chunk's byte count holds the 8-byte offset before it
    // (laz-rs's own writer counts it, LidarBC's files do not): fit the counts to where the table starts
    let table_at = i64::from_le_bytes(data[point_offset..point_offset + 8].try_into().unwrap()) as usize;
    // an offset of -1 (a writer that could not go back) leaves the table at the end of the file
    let table_at = if table_at > point_offset { table_at } else { i64::from_le_bytes(data[data.len() - 8..].try_into().unwrap()) as usize };
    let between = table_at.saturating_sub(point_offset + 8);
    let counted: usize = entries.iter().map(|e| e.byte_count as usize).sum();
    if counted == between + 8 {
        entries[0].byte_count -= 8;
    }
    let entries = &entries[..];
    let n: usize = entries.iter().map(|e| e.point_count as usize).sum();
    assert_eq!(n as u64, total, "chunk table and header disagree");
    let bytes: usize = entries.iter().map(|e| e.byte_count as usize).sum();
    assert!(bytes <= between, "chunk byte counts ({bytes}) run past the chunk table ({between})");
    let compressed = &data[point_offset + 8..point_offset + 8 + bytes];
    let item_size = vlr.items_size() as usize;
    assert_eq!(item_size, record_len);
    let mut raw = vec![0u8; n * item_size];
    let sel = if fields_all {
        DecompressionSelection::all()
    } else {
        DecompressionSelection(
            DecompressionSelection::XY_RETURNS_CHANNEL | DecompressionSelection::Z | DecompressionSelection::CLASSIFICATION | DecompressionSelection::FLAGS,
        )
    };
    laz::par_decompress_selective(compressed, &mut raw, &vlr, entries, sel).expect("decompress");
    let data_hdr: Vec<u8> = data[..header_size].to_vec();
    drop(data);
    t.push(("decompress_s".into(), t0.elapsed().as_secs_f64()));

    // point format 6: X Y Z at 0, 4, 8; classification flags in the low bits of byte 15; class at 16
    let t0 = Instant::now();
    // the header's extent (max X, min X, max Y, min Y at 179, 187, 195, 203)
    let lattice = match albers {
        Some(a) if lattice_step > 0.0 => Some(AlbersLattice::new(a, zone, f64_at(&data_hdr, 187), f64_at(&data_hdr, 203), f64_at(&data_hdr, 179), f64_at(&data_hdr, 195), lattice_step)),
        _ => None,
    };
    let parsed: Vec<(f64, f64, f32, u8)> = raw
        .par_chunks_exact(item_size)
        .filter_map(|p| {
            let cls = p[16];
            if cls == 7 || cls == 18 {
                return None;
            }
            let held = (p[15] >> 2) & 1 == 1;
            let x = i32_at(p, 0) as f64 * scale[0] + offset[0];
            let y = i32_at(p, 4) as f64 * scale[1] + offset[1];
            let z = (i32_at(p, 8) as f64 * scale[2] + offset[2]) as f32;
            let (x, y) = match (&lattice, albers) {
                (Some(l), _) => l.at(x, y),
                (None, Some(a)) => a.from_utm(x, y, zone),
                (None, None) => (x, y),
            };
            Some((x, y, z, (cls == 2 && !held) as u8 | (held as u8) << 1))
        })
        .collect();
    // the lattice against the exact formula, on every 997th return
    let lattice_error_m = match (&lattice, albers) {
        (Some(l), Some(a)) => raw
            .par_chunks_exact(item_size)
            .step_by(997)
            .map(|p| {
                let x = i32_at(p, 0) as f64 * scale[0] + offset[0];
                let y = i32_at(p, 4) as f64 * scale[1] + offset[1];
                let (ex, ey) = a.from_utm(x, y, zone);
                let (lx, ly) = l.at(x, y);
                (ex - lx).hypot(ey - ly)
            })
            .reduce(|| 0.0, f64::max),
        _ => 0.0,
    };
    drop(raw);
    t.push(("parse_s".into(), t0.elapsed().as_secs_f64()));
    // each field its own array, every array filled in parallel
    let t0 = Instant::now();
    let r = Returns {
        x: parsed.par_iter().map(|p| p.0).collect(),
        y: parsed.par_iter().map(|p| p.1).collect(),
        z: parsed.par_iter().map(|p| p.2).collect(),
        ground: parsed.par_iter().map(|p| p.3 & 1 == 1).collect(),
        held: parsed.par_iter().map(|p| p.3 & 2 == 2).collect(),
    };
    drop(parsed);
    t.push(("move_s".into(), t0.elapsed().as_secs_f64()));
    (r, Header { scale, offset, zone, lattice_error_m })
}

// ---------- the ground and the heights ----------
#[derive(Clone, Copy)]
struct G {
    p: Point2<f64>,
    z: f64,
}
impl HasPosition for G {
    type Scalar = f64;
    fn position(&self) -> Point2<f64> {
        self.p
    }
}

fn height_at(tri: &DelaunayTriangulation<G>, p: Point2<f64>) -> Option<f64> {
    match tri.locate(p) {
        PositionInTriangulation::OnVertex(v) => Some(tri.vertex(v).data().z),
        PositionInTriangulation::OnEdge(e) => {
            let [a, b] = tri.directed_edge(e).vertices();
            let (pa, pb) = (a.position(), b.position());
            let len = ((pb.x - pa.x).powi(2) + (pb.y - pa.y).powi(2)).sqrt();
            let s = ((p.x - pa.x).powi(2) + (p.y - pa.y).powi(2)).sqrt() / len;
            Some(a.data().z * (1.0 - s) + b.data().z * s)
        }
        PositionInTriangulation::OnFace(f) => {
            let face = tri.face(f);
            let [a, b, c] = face.vertices();
            let w = face.barycentric_interpolation(p);
            Some(a.data().z * w[0] + b.data().z * w[1] + c.data().z * w[2])
        }
        _ => None,
    }
}

struct ChunkOut {
    c0: usize,
    r0: usize,
    cw: usize,
    ch: usize,
    bem: Vec<f32>,
    chm: Vec<f32>,
    ground: usize,
    returns: usize,
    triangulate_s: f64,
    heights_s: f64,
}

#[allow(clippy::too_many_arguments)]
fn cpu_chunks(r: &Returns, ground_in: &[Vec<u32>], returns_in: &[Vec<u32>], ncx: usize, x0: f64, y1: f64, w: usize, h: usize, res: f64) -> Vec<ChunkOut> {
    (0..ground_in.len())
        .into_par_iter()
        .map(|k| {
            let (cx, cy) = (k % ncx, k / ncx);
            let c0 = (cx as f64 * CHUNK / res) as usize;
            let r0 = (cy as f64 * CHUNK / res) as usize;
            let cw = ((CHUNK / res) as usize).min(w - c0);
            let ch = ((CHUNK / res) as usize).min(h - r0);
            let mut o = ChunkOut { c0, r0, cw, ch, bem: vec![f32::NAN; cw * ch], chm: vec![f32::NAN; cw * ch], ground: ground_in[k].len(), returns: returns_in[k].len(), triangulate_s: 0.0, heights_s: 0.0 };
            if ground_in[k].len() < 3 {
                return o;
            }
            // local coordinates round the chunk's corner, so spade works near the origin
            let (ox, oy) = (x0 + c0 as f64 * res, y1 - r0 as f64 * res);
            let tt = Instant::now();
            let verts: Vec<G> = ground_in[k].iter().map(|&i| G { p: Point2::new(r.x[i as usize] - ox, r.y[i as usize] - oy), z: r.z[i as usize] as f64 }).collect();
            let tri: DelaunayTriangulation<G> = match DelaunayTriangulation::bulk_load(verts) {
                Ok(t) => t,
                Err(_) => return o,
            };
            o.triangulate_s = tt.elapsed().as_secs_f64();
            let tt = Instant::now();
            for row in 0..ch {
                for col in 0..cw {
                    let p = Point2::new((col as f64 + 0.5) * res, -(row as f64 + 0.5) * res);
                    if let Some(v) = height_at(&tri, p) {
                        o.bem[row * cw + col] = v as f32;
                    }
                }
            }
            for &i in &returns_in[k] {
                let i = i as usize;
                let p = Point2::new(r.x[i] - ox, r.y[i] - oy);
                if let Some(g) = height_at(&tri, p) {
                    let hgt = (r.z[i] as f64 - g) as f32;
                    if hgt > MAX_HEIGHT {
                        continue;
                    }
                    let hgt = hgt.max(0.0);
                    let col = ((p.x / res).floor() as isize).clamp(0, cw as isize - 1) as usize;
                    let row = ((-p.y / res).floor() as isize).clamp(0, ch as isize - 1) as usize;
                    let cell = &mut o.chm[row * cw + col];
                    if cell.is_nan() || hgt > *cell {
                        *cell = hgt;
                    }
                }
            }
            o.heights_s = tt.elapsed().as_secs_f64();
            o
        })
        .collect()
}

/// How many cells two rasters share, and how closely they agree there.
fn agreement(a: &[f32], b: &[f32]) -> serde_json::Value {
    let (mut both, mut only_a, mut only_b, mut same, mut mm, mut cm, mut worst) = (0usize, 0usize, 0usize, 0usize, 0usize, 0usize, 0f64);
    for (x, y) in a.iter().zip(b) {
        match (x.is_nan(), y.is_nan()) {
            (false, false) => {
                both += 1;
                let d = (*x as f64 - *y as f64).abs();
                same += (d == 0.0) as usize;
                mm += (d <= 0.001) as usize;
                cm += (d <= 0.01) as usize;
                worst = worst.max(d);
            }
            (false, true) => only_a += 1,
            (true, false) => only_b += 1,
            _ => {}
        }
    }
    let share = |n: usize| if both == 0 { 0.0 } else { (n as f64 / both as f64 * 1e4).round() / 100.0 };
    serde_json::json!({"cells_both": both, "only_cpu": only_a, "only_gpu": only_b, "identical_pct": share(same), "within_1mm_pct": share(mm), "within_1cm_pct": share(cm), "worst_m": worst})
}

/// A test tile: rolling ground, two ground returns a square metre and `density` returns a square metre
/// up to 40 m above it, ordered along scan lines 2 m apart as a flight delivers them (a TIN walk from
/// one return to the next depends on that order).
fn synthetic(width: f64, height: f64, density: f64) -> Returns {
    let mut s: u64 = 0x9E37_79B9_7F4A_7C15;
    let mut rnd = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 11) as f64 / (1u64 << 53) as f64
    };
    let (ox, oy) = (1_200_000.0, 900_000.0);
    let ground = |x: f64, y: f64| 900.0 + 40.0 * (x / 180.0).sin() * (y / 230.0).cos() + 0.08 * x + 3.0 * (x / 7.0).sin();
    let n_ground = (width * height * 2.0) as usize;
    let n_veg = (width * height * density) as usize;
    let mut r = Returns { x: vec![], y: vec![], z: vec![], ground: vec![], held: vec![] };
    for k in 0..n_ground + n_veg {
        let (x, y) = (rnd() * width, rnd() * height);
        let g = ground(x, y);
        let is_ground = k < n_ground;
        let z = if is_ground { g + (rnd() - 0.5) * 0.1 } else { g + rnd() * rnd() * 40.0 };
        r.x.push(ox + x);
        r.y.push(oy + y);
        r.z.push(z as f32);
        r.ground.push(is_ground);
        r.held.push(false);
    }
    let mut order: Vec<u32> = (0..r.x.len() as u32).collect();
    order.par_sort_unstable_by(|&a, &b| {
        let key = |i: u32| ((r.y[i as usize] / 2.0).floor() as i64, r.x[i as usize]);
        let (ka, kb) = (key(a), key(b));
        ka.0.cmp(&kb.0).then(ka.1.total_cmp(&kb.1))
    });
    let pick = |v: &Vec<f64>| order.iter().map(|&i| v[i as usize]).collect::<Vec<f64>>();
    Returns {
        x: pick(&r.x),
        y: pick(&r.y),
        z: order.iter().map(|&i| r.z[i as usize]).collect(),
        ground: order.iter().map(|&i| r.ground[i as usize]).collect(),
        held: vec![false; order.len()],
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let laz = &args[1];
    let out = std::path::PathBuf::from(&args[2]);
    std::fs::create_dir_all(&out).unwrap();
    let opt = |k: &str| args.iter().position(|a| a == k).map(|i| args[i + 1].clone());
    let albers_on = args.iter().any(|a| a == "--albers");
    let fields_all = opt("--fields").as_deref() == Some("all");
    if let Some(n) = opt("--threads") {
        rayon::ThreadPoolBuilder::new().num_threads(n.parse().unwrap()).build_global().unwrap();
    }
    let buffer: f64 = opt("--buffer").map(|b| b.parse().unwrap()).unwrap_or(DEFAULT_BUFFER);
    let albers = Albers::new();
    let start = Instant::now();
    let mut t: Vec<(String, f64)> = vec![];
    // `--albers-lattice M`: interpolate Albers from exact nodes every M metres (0, the default: exact)
    let lattice_step: f64 = opt("--albers-lattice").map(|b| b.parse().unwrap()).unwrap_or(0.0);
    let (mut r, hdr) = if let Some(dims) = opt("--synthetic") {
        let d: Vec<f64> = dims.split('x').map(|v| v.parse().unwrap()).collect();
        let t0 = Instant::now();
        let r = synthetic(d[0], d[1], d.get(2).copied().unwrap_or(20.0));
        t.push(("synthetic_s".into(), t0.elapsed().as_secs_f64()));
        (r, Header { scale: [0.01; 3], offset: [0.0; 3], zone: 10, lattice_error_m: 0.0 })
    } else {
        read_laz(laz, fields_all, if albers_on { Some(&albers) } else { None }, lattice_step, &mut t)
    };
    let own = r.x.len();

    // the grid: given (FAIB's), else the tile's own extent on whole metres
    let (x0, y1, w, h) = match opt("--grid") {
        Some(g) => {
            let v: Vec<f64> = g.split(',').map(|s| s.parse().unwrap()).collect();
            (v[0], v[1], v[2] as usize, v[3] as usize)
        }
        None => {
            let (mut xmin, mut xmax, mut ymin, mut ymax) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
            for i in 0..r.x.len() {
                xmin = xmin.min(r.x[i]);
                xmax = xmax.max(r.x[i]);
                ymin = ymin.min(r.y[i]);
                ymax = ymax.max(r.y[i]);
            }
            (xmin.floor(), ymax.ceil(), (xmax.ceil() - xmin.floor()) as usize, (ymax.ceil() - ymin.floor()) as usize)
        }
    };
    let res = 1.0;

    // the neighbours' returns in the grid and its buffer
    let mut neighbour_returns = 0usize;
    if let Some(list) = opt("--neighbours") {
        let t0 = Instant::now();
        let (bx0, bx1, by0, by1) = (x0 - buffer, x0 + w as f64 * res + buffer, y1 - h as f64 * res - buffer, y1 + buffer);
        for p in list.split(',').filter(|s| !s.is_empty()) {
            let mut tn = vec![];
            let (nr, _) = read_laz(p, fields_all, if albers_on { Some(&albers) } else { None }, lattice_step, &mut tn);
            for i in 0..nr.x.len() {
                let (x, y) = (nr.x[i], nr.y[i]);
                if x >= bx0 && x < bx1 && y > by0 && y <= by1 {
                    r.x.push(x);
                    r.y.push(y);
                    r.z.push(nr.z[i]);
                    r.ground.push(nr.ground[i]);
                    r.held.push(nr.held[i]);
                    neighbour_returns += 1;
                }
            }
        }
        t.push(("neighbours_s".into(), t0.elapsed().as_secs_f64()));
    }

    // chunks of the grid, in local metres: col from x0, row from y1 down
    let t0 = Instant::now();
    let ncx = ((w as f64 * res) / CHUNK).ceil() as usize;
    let ncy = ((h as f64 * res) / CHUNK).ceil() as usize;
    let nchunks = ncx * ncy;
    let mut ground_in: Vec<Vec<u32>> = vec![vec![]; nchunks];
    let mut returns_in: Vec<Vec<u32>> = vec![vec![]; nchunks];
    for i in 0..r.x.len() {
        let lx = r.x[i] - x0;
        let ly = y1 - r.y[i];
        if r.ground[i] {
            let c_lo = (((lx - buffer) / CHUNK).floor().max(0.0)) as usize;
            let c_hi = (((lx + buffer) / CHUNK).floor() as i64).min(ncx as i64 - 1);
            let r_lo = (((ly - buffer) / CHUNK).floor().max(0.0)) as usize;
            let r_hi = (((ly + buffer) / CHUNK).floor() as i64).min(ncy as i64 - 1);
            if c_hi >= 0 && r_hi >= 0 {
                for cy in r_lo..=(r_hi as usize) {
                    for cx in c_lo..=(c_hi as usize) {
                        ground_in[cy * ncx + cx].push(i as u32);
                    }
                }
            }
        }
        if lx >= 0.0 && ly > 0.0 && lx < w as f64 * res && ly <= h as f64 * res && !r.held[i] {
            let cx = (lx / CHUNK) as usize;
            let cy = (ly / CHUNK) as usize;
            if cx < ncx && cy < ncy {
                returns_in[cy * ncx + cx].push(i as u32);
            }
        }
    }
    t.push(("bucket_s".into(), t0.elapsed().as_secs_f64()));

    let t0 = Instant::now();
    let gpu_on = args.iter().any(|a| a == "--gpu" || a == "--gpu-check");
    let check = args.iter().any(|a| a == "--gpu-check");
    #[cfg_attr(not(feature = "gpu"), allow(unused_mut))]
    let mut gpu_info = serde_json::Value::Null;
    let chunks: Vec<ChunkOut> = if gpu_on {
        #[cfg(feature = "gpu")]
        {
            let grid = gpu::Grid { x0, y1, w, h, ncx, chunk_cells: (CHUNK / res) as usize };
            let (c, info) = gpu::run(&r, &ground_in, &returns_in, &grid, &mut t);
            gpu_info = info;
            c
        }
        #[cfg(not(feature = "gpu"))]
        panic!("built without the gpu feature: cargo build --release --features gpu")
    } else {
        cpu_chunks(&r, &ground_in, &returns_in, ncx, x0, y1, w, h, res)
    };
    t.push(("ground_and_heights_wall_s".into(), t0.elapsed().as_secs_f64()));
    let mut check_info = serde_json::Value::Null;
    if gpu_on && check {
        let t0 = Instant::now();
        let cpu = cpu_chunks(&r, &ground_in, &returns_in, ncx, x0, y1, w, h, res);
        let cpu_s = t0.elapsed().as_secs_f64();
        let flat = |cs: &[ChunkOut], f: fn(&ChunkOut) -> &Vec<f32>| -> Vec<f32> { cs.iter().flat_map(|c| f(c).iter().copied()).collect() };
        let (mut by_cpu, mut by_gpu) = (cpu.iter().collect::<Vec<_>>(), chunks.iter().collect::<Vec<_>>());
        by_cpu.sort_by_key(|c| (c.r0, c.c0));
        by_gpu.sort_by_key(|c| (c.r0, c.c0));
        let cpu_sorted: Vec<ChunkOut> = by_cpu.into_iter().map(|c| ChunkOut { bem: c.bem.clone(), chm: c.chm.clone(), ..*c }).collect();
        let gpu_sorted: Vec<ChunkOut> = by_gpu.into_iter().map(|c| ChunkOut { bem: c.bem.clone(), chm: c.chm.clone(), ..*c }).collect();
        // the CHM cells that differ by more than a centimetre (or are filled in one only), worst first
        let mut differ: Vec<(usize, usize, f32, f32)> = vec![];
        for (a, b) in cpu_sorted.iter().zip(&gpu_sorted) {
            for (j, (x, y)) in a.chm.iter().zip(&b.chm).enumerate() {
                if x.is_nan() != y.is_nan() || (x - y).abs() > 0.01 {
                    differ.push((a.c0 + j % a.cw, a.r0 + j / a.cw, *x, *y));
                }
            }
        }
        let gap = |d: &(usize, usize, f32, f32)| if d.2.is_nan() || d.3.is_nan() { f32::INFINITY } else { (d.2 - d.3).abs() };
        differ.sort_by(|a, b| gap(b).total_cmp(&gap(a)));
        let ndiffer = differ.len();
        differ.truncate(10);
        #[cfg(feature = "gpu")]
        let traced = gpu::trace(&r, &ground_in, &returns_in, &gpu::Grid { x0, y1, w, h, ncx, chunk_cells: (CHUNK / res) as usize }, &differ);
        #[cfg(not(feature = "gpu"))]
        let traced = serde_json::Value::Null;
        check_info = serde_json::json!({
            "cpu_ground_and_heights_wall_s": (cpu_s * 100.0).round() / 100.0,
            "bem": agreement(&flat(&cpu_sorted, |c| &c.bem), &flat(&gpu_sorted, |c| &c.bem)),
            "chm": agreement(&flat(&cpu_sorted, |c| &c.chm), &flat(&gpu_sorted, |c| &c.chm)),
            "chm_cells_over_1cm": ndiffer,
            "traced": traced,
        });
    }
    let tri_cpu: f64 = chunks.iter().map(|c| c.triangulate_s).sum();
    let hgt_cpu: f64 = chunks.iter().map(|c| c.heights_s).sum();

    let t0 = Instant::now();
    let mut bem = vec![f32::NAN; w * h];
    let mut chm = vec![f32::NAN; w * h];
    for c in &chunks {
        for row in 0..c.ch {
            let dst = (c.r0 + row) * w + c.c0;
            bem[dst..dst + c.cw].copy_from_slice(&c.bem[row * c.cw..(row + 1) * c.cw]);
            chm[dst..dst + c.cw].copy_from_slice(&c.chm[row * c.cw..(row + 1) * c.cw]);
        }
    }
    let as_bytes = |v: &[f32]| v.iter().flat_map(|f| f.to_le_bytes()).collect::<Vec<u8>>();
    std::fs::write(out.join("bem.f32"), as_bytes(&bem)).unwrap();
    std::fs::write(out.join("chm.f32"), as_bytes(&chm)).unwrap();
    t.push(("write_s".into(), t0.elapsed().as_secs_f64()));
    t.push(("total_s".into(), start.elapsed().as_secs_f64()));

    let timings: serde_json::Map<String, serde_json::Value> = t.iter().map(|(k, v)| (k.clone(), serde_json::json!((v * 100.0).round() / 100.0))).collect();
    let info = serde_json::json!({
        "laz": laz,
        "threads": rayon::current_num_threads(),
        "fields": if fields_all { "all" } else { "used" },
        "crs": if albers_on { "EPSG:3153" } else { "tile UTM" },
        "grid": {"x0": x0, "y1": y1, "res": res, "width": w, "height": h},
        "returns_kept": own,
        "neighbour_returns": neighbour_returns,
        "buffer_m": buffer,
        "albers_lattice_m": lattice_step,
        "albers_lattice_worst_error_m": hdr.lattice_error_m,
        "ground_returns": r.ground.iter().filter(|g| **g).count(),
        "chunks": nchunks,
        "triangulate_cpu_s": (tri_cpu * 100.0).round() / 100.0,
        "heights_cpu_s": (hgt_cpu * 100.0).round() / 100.0,
        "timings_s": timings,
        "gpu": gpu_info,
        "gpu_check": check_info,
    });
    std::fs::write(out.join("rs_tile.json"), serde_json::to_string_pretty(&info).unwrap()).unwrap();
    println!("{}", info);
}
