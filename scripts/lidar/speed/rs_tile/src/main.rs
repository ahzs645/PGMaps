//! A LidarBC tile's bare earth and canopy height model on CPUs alone, by FAIB's method read exactly:
//! every return's height above a TIN of the ground returns, interpolated at the return itself (as
//! LAStools' `lasheight` does), and the highest return in each 1 m cell (`lasgrid -highest`).
//!
//! `rs_tile <laz> <out dir> [--albers [--albers-lattice M]] [--grid x0,y1,width,height] [--fields used|all] [--threads N]
//!   [--neighbours a.laz,b.border,...] [--metrics [--cells x0,y1,w,h]] [--border-out FILE] [--dump-returns FILE]
//!   [--read-only]`, or `rs_tile --returns FILE <out dir> ...` in place of the LAZ
//!
//! - `--cache-utm` caches exact per-axis Krüger terms for dense files.
//!   On PAVICS, `PGMAPS_GUARDED_CM=1` filters UTM points away from centimetre
//!   rounding boundaries and `PGMAPS_CANOPY_BOUNDS=1` prunes non-winning returns.
//!   Both are opt-in and fall back to the original calculation outside their supported modes.
//!   `--direct-returns` loads a saved .ret file directly into its final arrays.
//! - The LAZ is read a batch of chunks at a time (`READ_BATCH_POINTS`, 8 million returns by default)
//!   and each batch decompressed in parallel (laz-rs), only the fields used (XY, returns, Z,
//!   classification and its flags) unless `--fields all`. Returns are kept as i32 offsets from the
//!   tile's centre with a flags byte, 13 bytes a return, so the largest LidarBC tile (488 million
//!   returns) fits in about 8 GB. Peak memory at each step is written to `rs_tile.json`.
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
//! - `--neighbours` also takes `.border` files: the 25-byte records (x, y, z f64; flags u8) that
//!   `--border-out FILE` writes of a tile's own returns inside its neighbours' grids grown by their
//!   buffers (`--border-boxes "x0,y0,x1,y1;..."`), so a tile's neighbours read only that part of it,
//!   never the whole file.
//! - `--dump-returns FILE` writes the returns as read; `--returns FILE` reads them back instead of a
//!   LAZ, so one process can decode a tile while another makes the last one's products.
//!   `--read-only` stops after reading (and writing the border and the dump).
//! - `--metrics` adds FAIB's 60 metric bands on 20 m cells (`--cells`, else multiples of 20 m over
//!   the grid) and its treetops (`metrics.rs`); it runs the heights on the CPU, since the GPU path
//!   keeps only each cell's highest return. Writes `csm.f32` (band-major) and `treetops.f64`.
//!   Heights for the metrics are rounded to the file's z scale first, as FAIB's `lasheight -replace_z` stores
//!   them (`HEIGHT_STEP=0` leaves them unrounded).
//! - By default the CHM follows FAIB's as measured on six of its tiles (`fieldwork/closer_job.py`):
//!   positions in the output CRS and CHM values are rounded to the centimetre (`QUANTIZE=0.01`; `0`
//!   leaves them as computed), overlap returns (class 12 or the overlap flag) are dropped
//!   (`DROP_OVERLAP=0` keeps them, `chm` keeps them in the ground only), a return exactly on a row's
//!   edge goes in the cell above (`CELL_EDGE=down`, the cell below), and the neighbours' returns give
//!   the ground only (`NEIGHBOUR_CHM=1` lets them fill CHM cells). For tracing: `CHM_DROP_CLASSES=2`
//!   leaves classes out of the CHM only.
//! - Positions and elevations are kept as integers (positions in the quantum, elevations in 0.1 mm)
//!   and read back exactly, so a height is the f64 that LAStools computes; `EXACT=0` reads them back
//!   as the f32s kept before 10 December 2026. `KILL_M=L` leaves out returns read from a ground
//!   triangle with an edge over L metres, as `lasheight -kill L` does (`BEM_KILL_M` the same for the
//!   bare earth), and `EDGE_OUT=1` writes those edges (`chm_edge.f32`, `bem_edge.f32`).
//!   `ROUND_AFTER=1` reads each height at the position as reprojected and rounds it to the quantum
//!   only to find its cell.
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
use std::time::Instant;

#[cfg(feature = "gpu")]
mod gpu;
mod metrics;
mod utm_cache;
mod direct_returns;
mod guarded_cm;
mod canopy_bounds;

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
        let (phi, lam) = if tm_snyder() { utm_inverse_snyder(x, y, zone) } else { self.utm_inverse(x, y, zone) };
        self.project(phi, lam)
    }

    fn project(&self, phi: f64, lam: f64) -> (f64, f64) {
        let s = phi.sin();
        let e2 = self.e2;
        let q = (1.0 - e2) * (s / (1.0 - e2 * s * s) - (1.0 / (2.0 * self.e)) * ((1.0 - self.e * s) / (1.0 + self.e * s)).ln());
        let rho = A * (self.c - self.n * q).sqrt() / self.n;
        let theta = self.n * (lam - (-126f64).to_radians());
        (1_000_000.0 + rho * theta.sin(), self.rho0 - rho * theta.cos())
    }

    /// Krüger's series (as PROJ's `utm`): geodetic latitude and longitude in radians
    fn utm_inverse(&self, x: f64, y: f64, zone: i32) -> (f64, f64) {
        let k0 = 0.9996;
        let xi = y / (k0 * self.big_a);
        let eta = (x - 500000.0) / (k0 * self.big_a);
        let (mut xp, mut ep) = (xi, eta);
        for (j, b) in self.beta.iter().enumerate() {
            let k = 2.0 * (j as f64 + 1.0);
            xp -= b * (k * xi).sin() * (k * eta).cosh();
            ep -= b * (k * xi).cos() * (k * eta).sinh();
        }
        self.finish_utm(xp, ep, zone)
    }

    fn finish_utm(&self, xp: f64, ep: f64, zone: i32) -> (f64, f64) {
        let chi = (xp.sin() / ep.cosh()).asin();
        let lam = ((-183 + 6 * zone) as f64).to_radians() + ep.sinh().atan2(xp.cos());
        let mut phi = chi;
        for (j, d) in self.delta.iter().enumerate() {
            phi += d * (2.0 * (j as f64 + 1.0) * chi).sin();
        }
        (phi, lam)
    }
}

/// `TM=snyder`: the inverse transverse Mercator by Snyder's series (1987, _Map projections: a working
/// manual_, USGS Professional Paper 1395, eqs. 3-24 to 3-26 and 8-17 to 8-25), which tools of the
/// LAStools generation evaluate; it puts positions about 0.12 to 0.14 mm south of Krüger's in BC.
fn tm_snyder() -> bool {
    static V: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *V.get_or_init(|| std::env::var("TM").map(|v| v == "snyder").unwrap_or(false))
}

fn utm_inverse_snyder(x: f64, y: f64, zone: i32) -> (f64, f64) {
    let (k0, e2) = (0.9996, F * (2.0 - F));
    let ep2 = e2 / (1.0 - e2);
    let x = x - 500000.0;
    let mu = (y / k0) / (A * (1.0 - e2 / 4.0 - 3.0 * e2 * e2 / 64.0 - 5.0 * e2 * e2 * e2 / 256.0));
    let r = (1.0 - e2).sqrt();
    let e1 = (1.0 - r) / (1.0 + r);
    let p1 = mu + (3.0 * e1 / 2.0 - 27.0 * e1.powi(3) / 32.0) * (2.0 * mu).sin()
        + (21.0 * e1 * e1 / 16.0 - 55.0 * e1.powi(4) / 32.0) * (4.0 * mu).sin()
        + (151.0 * e1.powi(3) / 96.0) * (6.0 * mu).sin()
        + (1097.0 * e1.powi(4) / 512.0) * (8.0 * mu).sin();
    let (sp, cp, tp) = (p1.sin(), p1.cos(), p1.tan());
    let c1 = ep2 * cp * cp;
    let t1 = tp * tp;
    let w = 1.0 - e2 * sp * sp;
    let n1 = A / w.sqrt();
    let r1 = A * (1.0 - e2) / w.powf(1.5);
    let d = x / (n1 * k0);
    let (d2, d3, d4, d5, d6) = (d * d, d.powi(3), d.powi(4), d.powi(5), d.powi(6));
    let phi = p1
        - (n1 * tp / r1)
            * (d2 / 2.0 - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 * c1 - 9.0 * ep2) * d4 / 24.0
                + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1 * t1 - 252.0 * ep2 - 3.0 * c1 * c1) * d6 / 720.0);
    let lam = ((-183 + 6 * zone) as f64).to_radians()
        + (d - (1.0 + 2.0 * t1 + c1) * d3 / 6.0 + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 * c1 + 8.0 * ep2 + 24.0 * t1 * t1) * d5 / 120.0) / cp;
    (phi, lam)
}

// ---------- reading ----------
/// Coordinates as i32 offsets from an origin near the tile's centre (`ox`, `oy`), in the quantum, and
/// elevations in 0.1 mm: the arrays take 13 bytes a return rather than 25, so the largest LidarBC
/// tiles (488 million returns) fit a 12.7 GB machine, and every value reads back exactly.
struct Returns {
    ox: f64,
    oy: f64,
    /// offsets from (ox, oy) in units of `u` metres (the quantum, else 0.1 mm): exact for positions on
    /// the quantum's lattice
    x: Vec<i32>,
    y: Vec<i32>,
    /// elevations in units of `Z_UNIT` (0.1 mm): exact for a LAS file's 1 cm or 1 mm z
    z: Vec<i32>,
    /// GROUND | METRIC | FIRST
    flags: Vec<u8>,
    u: f64,
    /// `ROUND_AFTER=1`: positions are kept as read and rounded to the quantum only to find their cell
    round_after: bool,
    /// `EXACT=0`: read positions and elevations back as the f32s the engine kept before 10 December 2026
    exact: bool,
}
impl Returns {
    fn new(ox: f64, oy: f64) -> Returns {
        Returns { ox, oy, x: vec![], y: vec![], z: vec![], flags: vec![], u: position_unit(), round_after: round_after(), exact: exact() }
    }
    fn xf(&self, i: usize) -> f64 {
        self.ox + self.f32_if_old(self.x[i] as f64 * self.u)
    }
    fn yf(&self, i: usize) -> f64 {
        self.oy + self.f32_if_old(self.y[i] as f64 * self.u)
    }
    /// the position that decides a return's cell: the quantum's, also with `ROUND_AFTER=1`
    fn cell_x(&self, i: usize) -> f64 {
        self.on_quantum(self.xf(i))
    }
    fn cell_y(&self, i: usize) -> f64 {
        self.on_quantum(self.yf(i))
    }
    fn on_quantum(&self, v: f64) -> f64 {
        if !self.round_after { return v; }
        let q = quantum();
        if self.round_after && q > 0.0 { (v / q).round() * q } else { v }
    }
    fn zf(&self, i: usize) -> f64 {
        self.f32_if_old(self.z[i] as f64 * Z_UNIT)
    }
    fn f32_if_old(&self, v: f64) -> f64 {
        if self.exact { v } else { v as f32 as f64 }
    }
    /// an offset from the origin in metres, in this store's units
    fn units(&self, v: f64) -> i32 {
        (v / self.u).round() as i32
    }
    fn ground(&self, i: usize) -> bool {
        self.flags[i] & GROUND != 0
    }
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

#[allow(dead_code)]
struct Header {
    scale: [f64; 3],
    offset: [f64; 3],
    zone: i32,
    lattice_error_m: f64,
    total: usize,
    held: usize,
    noise: usize,
    outside: usize,
    format: u8,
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

/// Peak and current resident memory (GB) from /proc/self/status, recorded at each milestone.
static MEMORY: std::sync::Mutex<Vec<(String, f64, f64)>> = std::sync::Mutex::new(Vec::new());
fn note_memory(at: &str) {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    let kb = |key: &str| status.lines().find(|l| l.starts_with(key)).and_then(|l| l.split_whitespace().nth(1)).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0);
    MEMORY.lock().unwrap().push((at.into(), kb("VmHWM:") / 1048576.0, kb("VmRSS:") / 1048576.0));
}

const GROUND: u8 = 1; // class 2, not withheld
const METRIC: u8 = 2; // classes 1, 3, 4, 5: what FAIB's lascanopy commands keep
const FIRST: u8 = 4; // return number 1
const OVER: u8 = 32; // the overlap flag or class 12, kept when `DROP_OVERLAP=chm`
const NOCHM: u8 = 64; // a class `CHM_DROP_CLASSES` leaves out of the CHM (kept in the ground)

fn read_bytes(f: &mut std::fs::File, at: u64, len: usize) -> Vec<u8> {
    use std::io::{Read, Seek, SeekFrom};
    let mut b = vec![0u8; len];
    f.seek(SeekFrom::Start(at)).unwrap();
    f.read_exact(&mut b).expect("read laz");
    b
}

/// Reads a LAZ a batch of chunks at a time (`READ_BATCH_POINTS` returns): only the compressed bytes
/// and the decompressed records of one batch are held at once, and each return is parsed into the
/// arrays as its batch is done. Withheld returns are kept, flagged `HELD`: never ground, never in
/// the CHM, counted only in the metrics' `chm_all`. `keep` (Albers or UTM metres: x0, x1, y0, y1) drops returns outside a box as they are read.
fn read_laz(path: &str, fields_all: bool, albers: Option<&Albers>, lattice_step: f64, cache_utm: bool, keep: Option<(f64, f64, f64, f64)>, origin: Option<(f64, f64)>, t: &mut Vec<(String, f64)>) -> (Returns, Header) {
    let t0 = Instant::now();
    let mut file = std::fs::File::open(path).expect("open laz");
    let file_len = file.metadata().unwrap().len();
    let head = read_bytes(&mut file, 0, 375.min(file_len as usize));
    let point_offset = u32_at(&head, 96) as usize;
    let data = read_bytes(&mut file, 0, point_offset + 8);
    let header_size = u16_at(&data, 94) as usize;
    let n_vlrs = u32_at(&data, 100) as usize;
    let format = data[104] & 0x3F;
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
    let table = {
        use std::io::{Seek, SeekFrom};
        let mut reader = std::io::BufReader::new(std::fs::File::open(path).unwrap());
        reader.seek(SeekFrom::Start(point_offset as u64)).unwrap();
        ChunkTable::read_from(&mut reader, &vlr).expect("chunk table")
    };
    let total = if data[25] >= 4 { u64::from_le_bytes(data[247..255].try_into().unwrap()) } else { u32_at(&data, 107) as u64 };
    let mut entries: Vec<laz::laszip::ChunkTableEntry> = table.as_ref().to_vec();
    if !vlr.uses_variable_size_chunks() {
        if let Some((last, rest)) = entries.split_last_mut() {
            let before: u64 = rest.iter().map(|e| e.point_count).sum();
            last.point_count = total.checked_sub(before).expect("the header's point count is smaller than the chunk table's: the file is incomplete");
        }
    }
    let table_at = i64::from_le_bytes(data[point_offset..point_offset + 8].try_into().unwrap()) as usize;
    let table_at = if table_at > point_offset { table_at } else { i64::from_le_bytes(read_bytes(&mut file, file_len - 8, 8)[..].try_into().unwrap()) as usize };
    let between = table_at.saturating_sub(point_offset + 8);
    let counted: usize = entries.iter().map(|e| e.byte_count as usize).sum();
    if counted == between + 8 {
        entries[0].byte_count -= 8;
    }
    let n: usize = entries.iter().map(|e| e.point_count as usize).sum();
    assert_eq!(n as u64, total, "chunk table and header disagree");
    let bytes: usize = entries.iter().map(|e| e.byte_count as usize).sum();
    assert!(bytes <= between, "chunk byte counts ({bytes}) run past the chunk table ({between})");
    let item_size = vlr.items_size() as usize;
    assert_eq!(item_size, record_len);
    let sel = if fields_all {
        DecompressionSelection::all()
    } else {
        DecompressionSelection(
            DecompressionSelection::XY_RETURNS_CHANNEL | DecompressionSelection::Z | DecompressionSelection::CLASSIFICATION | DecompressionSelection::FLAGS,
        )
    };
    let extended = format >= 6;
    let lattice = match albers {
        Some(a) if lattice_step > 0.0 => Some(AlbersLattice::new(a, zone, f64_at(&data, 187), f64_at(&data, 203), f64_at(&data, 179), f64_at(&data, 195), lattice_step)),
        _ => None,
    };
    // `QUANTIZE` (metres): positions in the output CRS rounded as a LAS file there stores them (FAIB's
    // pipeline reprojects to BC Albers at 0.01 m); `DROP_OVERLAP=1`: the overlap flag or class 12 dropped
    let quantum = quantum();
    let after = round_after();
    // `ALBERS_SHIFT=dx,dy` (metres): added to every reprojected position before rounding, to test a
    // reprojection that differs from ours by a constant
    let shift: (f64, f64) = std::env::var("ALBERS_SHIFT")
        .ok()
        .and_then(|v| {
            let p: Vec<f64> = v.split(',').filter_map(|t| t.parse().ok()).collect();
            (p.len() == 2).then(|| (p[0], p[1]))
        })
        .unwrap_or((0.0, 0.0));
    let zq = z_quantum();
    let drop_overlap = overlap_rule() == "drop";
    let mark_overlap = overlap_rule() == "chm";
    // `CHM_DROP_CLASSES=2,9`: classes kept in the ground and the metrics but not gridded in the CHM
    let chm_drop: Vec<u8> = std::env::var("CHM_DROP_CLASSES").map(|v| v.split(',').filter_map(|c| c.trim().parse().ok()).collect()).unwrap_or_default();
    let batch_points: usize = std::env::var("READ_BATCH_POINTS").ok().and_then(|v| v.parse().ok()).unwrap_or(8_000_000);
    // the origin: given (a neighbour takes the tile's), else the centre of the header's extent
    let (ox, oy) = origin.unwrap_or_else(|| {
        let (cx, cy) = ((f64_at(&data, 179) + f64_at(&data, 187)) / 2.0, (f64_at(&data, 195) + f64_at(&data, 203)) / 2.0);
        let (cx, cy) = match albers {
            Some(a) => a.from_utm(cx, cy, zone),
            None => (cx, cy),
        };
        (cx.round(), cy.round())
    });
    let header_s = t0.elapsed().as_secs_f64();
    let table_start = Instant::now();
    let axes = match albers {
        Some(a) if cache_utm && lattice.is_none() => utm_cache::Cache::new(a, scale, offset,
            [f64_at(&data, 187), f64_at(&data, 203), f64_at(&data, 179), f64_at(&data, 195)], n),
        _ => None,
    };
    if axes.is_some() { t.push(("utm_table_s".into(), table_start.elapsed().as_secs_f64())); }
    let filter = match albers {
        Some(a) if cache_utm && lattice.is_none() && quantum == 0.01 && !after
            && shift == (0.0, 0.0) && std::env::var("PGMAPS_GUARDED_CM").as_deref() == Ok("1") =>
            guarded_cm::Filter::new(a, zone,
                [f64_at(&data,187), f64_at(&data,203), f64_at(&data,179), f64_at(&data,195)]),
        _ => None,
    };
    if filter.is_some() { t.push(("guarded_cm_setup_s".into(),table_start.elapsed().as_secs_f64())); }
    let mut r = Returns::new(ox, oy);
    let (mut read_s, mut decompress_s, mut parse_s) = (header_s, 0.0, 0.0);
    let (mut held, mut noise, mut outside) = (0usize, 0usize, 0usize);
    let mut lattice_error_m: f64 = 0.0;
    let mut raw: Vec<u8> = Vec::new();
    let mut at = (point_offset + 8) as u64;
    let mut i = 0;
    while i < entries.len() {
        let mut j = i;
        let mut pts = 0usize;
        while j < entries.len() && (j == i || pts + entries[j].point_count as usize <= batch_points) {
            pts += entries[j].point_count as usize;
            j += 1;
        }
        let batch = &entries[i..j];
        let len: usize = batch.iter().map(|e| e.byte_count as usize).sum();
        let tr = Instant::now();
        let compressed = read_bytes(&mut file, at, len);
        read_s += tr.elapsed().as_secs_f64();
        let td = Instant::now();
        raw.clear();
        raw.resize(pts * item_size, 0);
        laz::par_decompress_selective(&compressed, &mut raw, &vlr, batch, sel).expect("decompress");
        drop(compressed);
        decompress_s += td.elapsed().as_secs_f64();
        let tp = Instant::now();
        // formats 6-10: X Y Z at 0, 4, 8; return number in byte 14's low bits; flags in byte 15
        // (withheld bit 2); class in byte 16. Formats 0-5: return number in byte 14's low 3 bits,
        // class in byte 15's low 5 bits, withheld its bit 7.
        // Quantize and pack on the worker that parsed each block. Indexed collection
        // preserves LAS order, including ties that affect the ground triangulation.
        #[derive(Default)]
        struct Block {
            x: Vec<i32>,
            y: Vec<i32>,
            z: Vec<i32>,
            flags: Vec<u8>,
            held: usize,
            noise: usize,
            outside: usize,
        }
        let blocks: Vec<_> = raw
            .par_chunks(item_size * 8192)
            .map(|bytes| {
                let n = bytes.len() / item_size;
                let mut part = Block {
                    x: Vec::with_capacity(n),
                    y: Vec::with_capacity(n),
                    z: Vec::with_capacity(n),
                    flags: Vec::with_capacity(n),
                    ..Block::default()
                };
                for p in bytes.chunks_exact(item_size) {
                    let (cls, held, ret) = if extended { (p[16], (p[15] >> 2) & 1 == 1, p[14] & 0x0F) } else { (p[15] & 0x1F, p[15] >> 7 == 1, p[14] & 0x07) };
                    let over = cls == 12 || (extended && (p[15] >> 3) & 1 == 1);
                    if cls == 7 || cls == 18 || (drop_overlap && over) {
                        part.noise += 1;
                        continue;
                    }
                    let x = i32_at(p, 0) as f64 * scale[0] + offset[0];
                    let y = i32_at(p, 4) as f64 * scale[1] + offset[1];
                    let z = i32_at(p, 8) as f64 * scale[2] + offset[2];
                    let z = if zq > 0.0 { (z / zq).round() * zq } else { z };
                    // Only an unambiguous centimetre is used here. The original
                    // rounding and packing below are common to both paths.
                    let (x, y) = filter.as_ref().and_then(|f| f.interior(x,y)).unwrap_or_else(|| match (&lattice, &axes, albers) {
                        (Some(l), _, _) => l.at(x, y),
                        (_, Some(table), Some(a)) => table.project(a, [i32_at(p,0), i32_at(p,4)], x, y, zone),
                        (_, _, Some(a)) => a.from_utm(x, y, zone),
                        (_, _, None) => (x, y),
                    });
                    let (x, y) = (x + shift.0, y + shift.1);
                    let (xq, yq) = if quantum > 0.0 { ((x / quantum).round() * quantum, (y / quantum).round() * quantum) } else { (x, y) };
                    let (x, y) = if after { (x, y) } else { (xq, yq) };
                    if let Some((bx0, bx1, by0, by1)) = keep {
                        if !(xq >= bx0 && xq < bx1 && yq > by0 && yq <= by1) {
                            part.outside += 1;
                            continue;
                        }
                    }
                    let f = if cls == 2 && !held { GROUND } else { 0 }
                        | if matches!(cls, 1 | 3 | 4 | 5) { METRIC } else { 0 }
                        | if ret == 1 { FIRST } else { 0 }
                        | if held { metrics::HELD } else { 0 }
                        | if mark_overlap && over { OVER } else { 0 }
                        | if chm_drop.contains(&cls) { NOCHM } else { 0 };
                    part.x.push(r.units(x - ox));
                    part.y.push(r.units(y - oy));
                    part.z.push(z_units(z));
                    part.flags.push(f & (15 | OVER | NOCHM));
                    part.held += usize::from(f & metrics::HELD != 0);
                }
                part
            })
            .collect();
        for part in blocks {
            r.x.extend_from_slice(&part.x);
            r.y.extend_from_slice(&part.y);
            r.z.extend_from_slice(&part.z);
            r.flags.extend_from_slice(&part.flags);
            held += part.held;
            noise += part.noise;
            outside += part.outside;
        }
        if let (Some(l), Some(a)) = (&lattice, albers) {
            let worst = raw
                .par_chunks_exact(item_size)
                .step_by(997)
                .map(|p| {
                    let x = i32_at(p, 0) as f64 * scale[0] + offset[0];
                    let y = i32_at(p, 4) as f64 * scale[1] + offset[1];
                    let (ex, ey) = a.from_utm(x, y, zone);
                    let (lx, ly) = l.at(x, y);
                    (ex - lx).hypot(ey - ly)
                })
                .reduce(|| 0.0, f64::max);
            lattice_error_m = lattice_error_m.max(worst);
        }
        parse_s += tp.elapsed().as_secs_f64();
        at += len as u64;
        i = j;
    }
    drop(raw);
    r.x.shrink_to_fit();
    r.y.shrink_to_fit();
    r.z.shrink_to_fit();
    r.flags.shrink_to_fit();
    t.push(("read_file_s".into(), read_s));
    t.push(("decompress_s".into(), decompress_s));
    t.push(("parse_s".into(), parse_s));
    note_memory("read");
    (r, Header { scale, offset, zone, lattice_error_m, total: n, held, noise, outside, format })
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

#[cfg_attr(not(feature = "gpu"), allow(dead_code))]
fn height_at(tri: &DelaunayTriangulation<G>, p: Point2<f64>) -> Option<f64> {
    height_and_edge(tri, p).map(|(z, _)| z)
}

/// The TIN at `p` and the longest edge (metres) of the triangle it was read from: the edge it lies
/// on, and on a vertex the shortest longest edge of the triangles round it. `lasheight -kill L` leaves out a return read from a triangle with an edge over L.
fn height_and_edge(tri: &DelaunayTriangulation<G>, p: Point2<f64>) -> Option<(f64, f64)> {
    let d = |a: Point2<f64>, b: Point2<f64>| ((b.x - a.x).powi(2) + (b.y - a.y).powi(2)).sqrt();
    match tri.locate(p) {
        PositionInTriangulation::OnVertex(v) => {
            // a point on a vertex is read from one of the triangles round it: the one with the
            // shortest longest edge, so it is left out only when every triangle round it is long
            let vx = tri.vertex(v);
            let edge = vx
                .out_edges()
                .filter_map(|e| e.face().as_inner())
                .map(|f| {
                    let [a, b, c] = f.vertices().map(|x| x.position());
                    d(a, b).max(d(b, c)).max(d(c, a))
                })
                .fold(f64::INFINITY, f64::min);
            Some((vx.data().z, edge))
        }
        PositionInTriangulation::OnEdge(e) => {
            let [a, b] = tri.directed_edge(e).vertices();
            let (pa, pb) = (a.position(), b.position());
            let len = d(pa, pb);
            let s = d(pa, p) / len;
            Some((a.data().z * (1.0 - s) + b.data().z * s, len))
        }
        PositionInTriangulation::OnFace(f) => {
            let face = tri.face(f);
            let [a, b, c] = face.vertices();
            let w = face.barycentric_interpolation(p);
            let (pa, pb, pc) = (a.position(), b.position(), c.position());
            let edge = d(pa, pb).max(d(pb, pc)).max(d(pc, pa));
            Some((a.data().z * w[0] + b.data().z * w[1] + c.data().z * w[2], edge))
        }
        _ => None,
    }
}

/// `TIN_F32_ABS=1`: the TIN and the points read from it take positions as f32s of the whole
/// coordinate (a few centimetres in BC Albers), as a tool keeping absolute f32 coordinates would.
fn f32abs(v: f64, on: bool) -> f64 {
    if on { v as f32 as f64 } else { v }
}

/// `KILL_M=L`: returns read from a ground triangle with an edge longer than L metres are left out
/// of the CHM and the metrics, as `lasheight -kill L` leaves them out (none by default);
/// `BEM_KILL_M=L`: bare-earth cells read from such a triangle are left empty.
fn kill(var: &str) -> f64 {
    std::env::var(var).ok().and_then(|v| v.parse().ok()).unwrap_or(f64::INFINITY)
}

/// `EDGE_OUT=1`: also write `chm_edge.f32` (for each CHM cell, the shortest longest-edge among the
/// triangles its returns were read from: the smallest `KILL_M` that still fills the cell) and
/// `bem_edge.f32` (the longest edge of the triangle under each cell centre).
fn edge_out() -> bool {
    std::env::var("EDGE_OUT").map(|v| v == "1").unwrap_or(false)
}

struct ChunkOut {
    c0: usize,
    r0: usize,
    cw: usize,
    ch: usize,
    bem: Vec<f32>,
    chm: Vec<f32>,
    /// with `EDGE_OUT=1` (else empty): see `edge_out`
    chm_edge: Vec<f32>,
    bem_edge: Vec<f32>,
    ground: usize,
    returns: usize,
    triangulate_s: f64,
    heights_s: f64,
    /// the metric returns' (cell, height) keys and flags, with `--metrics`
    metric: Vec<(u64, u8)>,
}

#[allow(clippy::too_many_arguments)]
fn cpu_chunks(r: &Returns, ground_in: &[Vec<u32>], returns_in: &[Vec<u32>], held_in: &[Vec<u32>], cells: Option<&metrics::Cells>, ncx: usize, x0: f64, y1: f64, w: usize, h: usize, res: f64) -> Vec<ChunkOut> {
    let edge_up = edge_up();
    let (kill_chm, kill_bem, edges) = (kill("KILL_M"), kill("BEM_KILL_M"), edge_out());
    let q = quantum();
    let f32_abs = std::env::var("TIN_F32_ABS").map(|v| v == "1").unwrap_or(false);
    let bounded = cells.is_none() && !edges && kill_chm == f64::INFINITY
        && !f32_abs && edge_up && res == 1.0 && q == 0.01
        && r.exact && !r.round_after && r.u == q
        && std::env::var("PGMAPS_CANOPY_BOUNDS").as_deref() == Ok("1");
    (0..ground_in.len())
        .into_par_iter()
        .map(|k| {
            let (cx, cy) = (k % ncx, k / ncx);
            let c0 = (cx as f64 * CHUNK / res) as usize;
            let r0 = (cy as f64 * CHUNK / res) as usize;
            let cw = ((CHUNK / res) as usize).min(w - c0);
            let ch = ((CHUNK / res) as usize).min(h - r0);
            let e = if edges { cw * ch } else { 0 };
            let mut o = ChunkOut { c0, r0, cw, ch, bem: vec![f32::NAN; cw * ch], chm: vec![f32::NAN; cw * ch], chm_edge: vec![f32::INFINITY; e], bem_edge: vec![f32::NAN; e], ground: ground_in[k].len(), returns: returns_in[k].len(), triangulate_s: 0.0, heights_s: 0.0, metric: vec![] };
            if ground_in[k].len() < 3 {
                return o;
            }
            // local coordinates round the chunk's corner, so spade works near the origin
            let (ox, oy) = (x0 + c0 as f64 * res, y1 - r0 as f64 * res);
            let tt = Instant::now();
            let verts: Vec<G> = ground_in[k].iter().map(|&i| G { p: Point2::new(f32abs(r.xf(i as usize), f32_abs) - ox, f32abs(r.yf(i as usize), f32_abs) - oy), z: r.zf(i as usize) }).collect();
            let tri: DelaunayTriangulation<G> = match DelaunayTriangulation::bulk_load(verts) {
                Ok(t) => t,
                Err(_) => return o,
            };
            o.triangulate_s = tt.elapsed().as_secs_f64();
            let tt = Instant::now();
            for row in 0..ch {
                for col in 0..cw {
                    let p = Point2::new((col as f64 + 0.5) * res, -(row as f64 + 0.5) * res);
                    let p = Point2::new(f32abs(ox + p.x, f32_abs) - ox, f32abs(oy + p.y, f32_abs) - oy);
                    if let Some((v, edge)) = height_and_edge(&tri, p) {
                        if edges {
                            o.bem_edge[row * cw + col] = edge as f32;
                        }
                        if edge <= kill_bem {
                            o.bem[row * cw + col] = v as f32;
                        }
                    }
                }
            }
            if bounded && canopy_bounds::fill(&tri, r, &returns_in[k], ox, oy, cw, &mut o.chm) {
                o.heights_s = tt.elapsed().as_secs_f64();
                return o;
            }
            for &i in &returns_in[k] {
                let i = i as usize;
                let p = Point2::new(f32abs(r.xf(i), f32_abs) - ox, f32abs(r.yf(i), f32_abs) - oy);
                if let Some((g, edge)) = height_and_edge(&tri, p) {
                    if edge > kill_chm && !edges {
                        continue;
                    }
                    let h64 = r.zf(i) - g;
                    let hgt = h64 as f32;
                    if let Some(cl) = cells.filter(|_| edge <= kill_chm) {
                        if r.flags[i] & METRIC != 0 && hgt <= metrics::MAX_Z {
                            if let Some(cell) = cl.of(r.cell_x(i), r.cell_y(i)) {
                                o.metric.push((metrics::key(cell, hgt), r.flags[i]));
                            }
                        }
                    }
                    if hgt > MAX_HEIGHT {
                        continue;
                    }
                    // rounded in f64 as `lasheight -replace_z` writes it to a LAS file at 1 cm
                    let hgt = (if q > 0.0 { (h64 / q).round() * q } else { h64 }).max(0.0) as f32;
                    let col = (((r.cell_x(i) - ox) / res).floor() as isize).clamp(0, cw as isize - 1) as usize;
                    if r.flags[i] & (OVER | NOCHM) != 0 {
                        continue;
                    }
                    let down = (oy - r.cell_y(i)) / res;
                    let row = row_of(down, edge_up).clamp(0, ch as isize - 1) as usize;
                    if edges {
                        let e = &mut o.chm_edge[row * cw + col];
                        *e = e.min(edge as f32);
                    }
                    if edge > kill_chm {
                        continue;
                    }
                    let cell = &mut o.chm[row * cw + col];
                    if cell.is_nan() || hgt > *cell {
                        *cell = hgt;
                    }
                }
            }
            if let Some(cl) = cells {
                for &i in &held_in[k] {
                    let i = i as usize;
                    let p = Point2::new(f32abs(r.xf(i), f32_abs) - ox, f32abs(r.yf(i), f32_abs) - oy);
                    if let Some((g, edge)) = height_and_edge(&tri, p).filter(|(_, e)| *e <= kill_chm) {
                        let _ = edge;
                        let hgt = (r.zf(i) - g) as f32;
                        if hgt <= metrics::MAX_Z {
                            if let Some(cell) = cl.of(r.cell_x(i), r.cell_y(i)) {
                                o.metric.push((metrics::key(cell, hgt), r.flags[i]));
                            }
                        }
                    }
                }
            }
            o.heights_s = tt.elapsed().as_secs_f64();
            o
        })
        .collect()
}

/// A return exactly on a row's edge goes in the cell above it, as LAStools' `lasgrid` counts rows up
/// from the bottom; `CELL_EDGE=down`, in the cell below (the engine's rule before 9 December 2026).
fn edge_up() -> bool {
    std::env::var("CELL_EDGE").map(|v| v != "down").unwrap_or(true)
}

/// The row (or chunk) `down` metres below the grid's top falls in, by the edge rule, before clamping.
fn row_of(down: f64, edge_up: bool) -> isize {
    (if edge_up { down.ceil() - 1.0 } else { down.floor() }) as isize
}

/// Positions (in the output CRS) and CHM values rounded to this many metres: FAIB's pipeline writes
/// its BC Albers returns at 0.01 m. `QUANTIZE=0` leaves them as computed.
fn quantum() -> f64 {
    std::env::var("QUANTIZE").ok().and_then(|v| v.parse().ok()).unwrap_or(0.01)
}

/// Elevations are kept in units of 0.1 mm, exact for a LAS file's z at 1 cm or 1 mm.
const Z_UNIT: f64 = 1e-4;

/// A border file's record: x, y, z as f64 and the flags byte.
const BORDER_RECORD: usize = 25;

fn z_units(z: f64) -> i32 {
    (z / Z_UNIT).round() as i32
}

/// Positions are kept in units of the quantum (exact on its lattice), else (unrounded, or with
/// `ROUND_AFTER=1`) of 0.01 mm, which leaves a return within 21 km of the origin.
fn position_unit() -> f64 {
    let q = quantum();
    if q > 0.0 && !round_after() { q } else { 1e-5 }
}

/// `QUANTIZE_Z` (metres): elevations rounded as a LAS file at that z scale stores them, as the
/// reprojected copy does (0, the default, keeps the file's own).
fn z_quantum() -> f64 {
    std::env::var("QUANTIZE_Z").ok().and_then(|v| v.parse().ok()).unwrap_or(0.0)
}

/// `ROUND_AFTER=1`: heights are read from the TIN at each return's position as reprojected, and the
/// position is rounded to the quantum only to put the return in its cell, as a pipeline that computes
/// heights in the file's own CRS and only then reprojects to BC Albers would.
fn round_after() -> bool {
    std::env::var("ROUND_AFTER").map(|v| v == "1").unwrap_or(false)
}

/// Positions and elevations are read back exactly, as LAStools computes them from a LAS file's
/// integers (`EXACT=0`: as the f32s kept before 10 December 2026, which put a height within a few
/// 0.01 mm of a half centimetre on the wrong side of it).
fn exact() -> bool {
    std::env::var("EXACT").map(|v| v != "0").unwrap_or(true)
}

/// Overlap returns (class 12 or the overlap flag): `drop` (the default, as FAIB's CHM leaves them out),
/// `chm` (kept in the ground, out of the CHM; `DROP_OVERLAP=chm`) or `keep` (`DROP_OVERLAP=0`).
fn overlap_rule() -> &'static str {
    match std::env::var("DROP_OVERLAP").as_deref() {
        Ok("0") | Ok("keep") => "keep",
        Ok("chm") => "chm",
        _ => "drop",
    }
}

/// The neighbours' returns give a CHM cell only with `NEIGHBOUR_CHM=1`: FAIB's CHM holds only the
/// tile's own returns, while its ground takes the neighbours' too.
fn neighbour_chm() -> bool {
    std::env::var("NEIGHBOUR_CHM").map(|v| v == "1").unwrap_or(false)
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
    let ground = |x: f64, y: f64| 900.0 + 40.0 * (x / 180.0).sin() * (y / 230.0).cos() + 0.08 * x + 3.0 * (x / 7.0).sin();
    let n_ground = (width * height * 2.0) as usize;
    let n_veg = (width * height * density) as usize;
    let (ox, oy) = (1_200_000.0, 900_000.0);
    let mut r = Returns::new(ox, oy);
    for k in 0..n_ground + n_veg {
        let (x, y) = (rnd() * width, rnd() * height);
        let g = ground(x, y);
        let is_ground = k < n_ground;
        let z = if is_ground { g + (rnd() - 0.5) * 0.1 } else { g + rnd() * rnd() * 40.0 };
        let (xu, yu) = (r.units(x), r.units(y));
        r.x.push(xu);
        r.y.push(yu);
        r.z.push(z_units(z));
        r.flags.push(if is_ground { GROUND } else { METRIC | FIRST });
    }
    let mut order: Vec<u32> = (0..r.x.len() as u32).collect();
    order.par_sort_unstable_by(|&a, &b| {
        let key = |i: u32| ((r.yf(i as usize) / 2.0).floor() as i64, r.xf(i as usize));
        let (ka, kb) = (key(a), key(b));
        ka.0.cmp(&kb.0).then(ka.1.total_cmp(&kb.1))
    });
    let pick = |v: &Vec<i32>| order.iter().map(|&i| v[i as usize]).collect::<Vec<i32>>();
    Returns {
        x: pick(&r.x),
        y: pick(&r.y),
        z: pick(&r.z),
        flags: order.iter().map(|&i| r.flags[i as usize]).collect(),
        ..r
    }
}

/// The returns arrays as they are in memory: the origin, the count, the position unit, then x, y, z
/// and flags.
fn save_returns(path: &str, r: &Returns, n: usize) {
    use std::io::Write;
    let mut f = std::io::BufWriter::with_capacity(1 << 24, std::fs::File::create(path).unwrap());
    f.write_all(&r.ox.to_le_bytes()).unwrap();
    f.write_all(&r.oy.to_le_bytes()).unwrap();
    f.write_all(&(n as u64).to_le_bytes()).unwrap();
    f.write_all(&r.u.to_le_bytes()).unwrap();
    for v in [&r.x[..n], &r.y[..n], &r.z[..n]] {
        // i32 has no padding and any byte pattern is a valid u8
        f.write_all(unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, v.len() * 4) }).unwrap();
    }
    f.write_all(&r.flags[..n]).unwrap();
}

fn load_returns(path: &str) -> Returns {
    let b = std::fs::read(path).expect("read returns");
    let ox = f64_at(&b, 0);
    let oy = f64_at(&b, 8);
    let n = u64::from_le_bytes(b[16..24].try_into().unwrap()) as usize;
    let u = f64_at(&b, 24);
    let arr = |k: usize| -> Vec<i32> { b[32 + k * 4 * n..32 + (k + 1) * 4 * n].chunks_exact(4).map(|c| i32::from_le_bytes(c.try_into().unwrap())).collect() };
    let (x, y, z) = (arr(0), arr(1), arr(2));
    let flags = b[32 + 12 * n..32 + 13 * n].to_vec();
    Returns { ox, oy, x, y, z, flags, u, round_after: round_after(), exact: exact() }
}

/// A neighbour's border file (`--border-out`): x, y and z as f64 and the flags byte, per return.
fn read_border(path: &str, (bx0, bx1, by0, by1): (f64, f64, f64, f64), (ox, oy): (f64, f64)) -> Returns {
    let b = std::fs::read(path).expect("read border");
    let mut r = Returns::new(ox, oy);
    for p in b.chunks_exact(BORDER_RECORD) {
        let x = f64_at(p, 0);
        let y = f64_at(p, 8);
        if x >= bx0 && x < bx1 && y > by0 && y <= by1 {
            let (xu, yu) = (r.units(x - ox), r.units(y - oy));
            r.x.push(xu);
            r.y.push(yu);
            r.z.push(z_units(f64_at(p, 16)));
            r.flags.push(p[24]);
        }
    }
    r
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
    let cache_utm = args.iter().any(|a| a == "--cache-utm");
    let lattice_step: f64 = opt("--albers-lattice").map(|b| b.parse().unwrap()).unwrap_or(0.0);
    let (mut r, hdr) = if let Some(dims) = opt("--synthetic") {
        let d: Vec<f64> = dims.split('x').map(|v| v.parse().unwrap()).collect();
        let t0 = Instant::now();
        let r = synthetic(d[0], d[1], d.get(2).copied().unwrap_or(20.0));
        t.push(("synthetic_s".into(), t0.elapsed().as_secs_f64()));
        (r, Header { scale: [0.01; 3], offset: [0.0; 3], zone: 10, lattice_error_m: 0.0, total: 0, held: 0, noise: 0, outside: 0, format: 6 })
    } else if let Some(path) = opt("--returns") {
        let t0 = Instant::now();
        let r = if args.iter().any(|a| a == "--direct-returns") {
            direct_returns::load(&path).expect("load return arrays")
        } else {
            load_returns(&path)
        };
        t.push(("load_returns_s".into(), t0.elapsed().as_secs_f64()));
        note_memory("read");
        (r, Header { scale: [0.01; 3], offset: [0.0; 3], zone: 10, lattice_error_m: 0.0, total: 0, held: 0, noise: 0, outside: 0, format: 0 })
    } else {
        read_laz(laz, fields_all, if albers_on { Some(&albers) } else { None }, lattice_step, cache_utm, None, None, &mut t)
    };
    let own = r.x.len();
    // heights for the metrics on the file's z lattice, as FAIB's are (`HEIGHT_STEP=0`: unrounded)
    let height_step: f64 = std::env::var("HEIGHT_STEP").ok().and_then(|v| v.parse().ok()).unwrap_or(hdr.scale[2]);
    metrics::set_height_step(height_step);
    let mut border_out = serde_json::Value::Null;

    // the grid: given (FAIB's), else the tile's own extent on whole metres
    let (x0, y1, w, h) = match opt("--grid") {
        Some(g) => {
            let v: Vec<f64> = g.split(',').map(|s| s.parse().unwrap()).collect();
            (v[0], v[1], v[2] as usize, v[3] as usize)
        }
        None => {
            let (mut xmin, mut xmax, mut ymin, mut ymax) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
            for i in 0..r.x.len() {
                xmin = xmin.min(r.xf(i));
                xmax = xmax.max(r.xf(i));
                ymin = ymin.min(r.yf(i));
                ymax = ymax.max(r.yf(i));
            }
            (xmin.floor(), ymax.ceil(), (xmax.ceil() - xmin.floor()) as usize, (ymax.ceil() - ymin.floor()) as usize)
        }
    };
    let res = 1.0;

    // the neighbours' returns in the grid and its buffer, kept as each neighbour is read
    let mut neighbour_returns = 0usize;
    // the neighbours' returns give the ground only, never a CHM cell, unless `NEIGHBOUR_CHM=1`
    let neighbour_chm = neighbour_chm();
    if let Some(list) = opt("--neighbours") {
        let t0 = Instant::now();
        let bbox = (x0 - buffer, x0 + w as f64 * res + buffer, y1 - h as f64 * res - buffer, y1 + buffer);
        for p in list.split(',').filter(|s| !s.is_empty()) {
            let mut tn = vec![];
            let nr = if p.ends_with(".border") {
                read_border(p, bbox, (r.ox, r.oy))
            } else {
                read_laz(p, fields_all, if albers_on { Some(&albers) } else { None }, lattice_step, cache_utm, Some(bbox), Some((r.ox, r.oy)), &mut tn).0
            };
            neighbour_returns += nr.x.len();
            r.x.extend_from_slice(&nr.x);
            r.y.extend_from_slice(&nr.y);
            r.z.extend_from_slice(&nr.z);
            if neighbour_chm {
                r.flags.extend_from_slice(&nr.flags);
            } else {
                r.flags.extend(nr.flags.iter().map(|f| f | NOCHM));
            }
        }
        t.push(("neighbours_s".into(), t0.elapsed().as_secs_f64()));
        note_memory("neighbours");
    }
    // `--border-out FILE`: the part of this tile its neighbours need, for them to read in its place:
    // its returns inside any of `--border-boxes "x0,y0,x1,y1;..."` (each neighbour's grid grown by
    // its buffer), else those within `buffer` of its own grid's edge or outside it. FAIB's grids are
    // boxes in BC Albers round tiles turned against them, so neighbouring grids overlap by tens of
    // metres and the boxes are needed: the grid's edge alone gave a neighbour a tenth of what it reads.
    if let Some(path) = opt("--border-out") {
        let t0 = Instant::now();
        let (ix0, ix1, iy0, iy1) = (x0 + buffer, x0 + w as f64 * res - buffer, y1 - h as f64 * res + buffer, y1 - buffer);
        let boxes: Vec<[f64; 4]> = opt("--border-boxes")
            .map(|v| v.split(';').filter(|b| !b.is_empty()).map(|b| {
                let c: Vec<f64> = b.split(',').map(|x| x.parse().unwrap()).collect();
                [c[0], c[1], c[2], c[3]]
            }).collect())
            .unwrap_or_default();
        let wanted = |x: f64, y: f64| -> bool {
            if boxes.is_empty() {
                !(x >= ix0 && x < ix1 && y > iy0 && y <= iy1)
            } else {
                boxes.iter().any(|b| x >= b[0] && x < b[2] && y > b[1] && y <= b[3])
            }
        };
        // Assemble borders in parallel, writing each bounded batch in input order.
        // A wide overlap should never require a second full-tile buffer.
        use std::io::Write;
        let mut file = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(&path).unwrap());
        let mut bytes = 0usize;
        const BLOCK: usize = 65536;
        for base in (0..own).step_by(32 * BLOCK) {
            let blocks: Vec<_> = (0..32)
                .into_par_iter()
                .map(|j| {
                    let first = base + j * BLOCK;
                    let mut out = Vec::new();
                    for i in first..own.min(first + BLOCK) {
                        let (x, y) = (r.xf(i), r.yf(i));
                        if wanted(x, y) {
                            out.extend_from_slice(&x.to_le_bytes());
                            out.extend_from_slice(&y.to_le_bytes());
                            out.extend_from_slice(&r.zf(i).to_le_bytes());
                            out.push(r.flags[i]);
                        }
                    }
                    out
                })
                .collect();
            for block in blocks {
                file.write_all(&block).unwrap();
                bytes += block.len();
            }
        }
        file.flush().unwrap();
        let kept = bytes / BORDER_RECORD;
        t.push(("border_out_s".into(), t0.elapsed().as_secs_f64()));
        border_out = serde_json::json!({"returns": kept, "share_of_tile": kept as f64 / own.max(1) as f64, "bytes": bytes});
    }
    // `--dump-returns FILE`: this tile's returns as read, for a later `--returns FILE` run, so a
    // reader can decode the next tiles while a worker makes this one's products
    if let Some(path) = opt("--dump-returns") {
        let t0 = Instant::now();
        save_returns(&path, &r, own);
        t.push(("dump_returns_s".into(), t0.elapsed().as_secs_f64()));
    }
    if args.iter().any(|a| a == "--read-only") {
        t.push(("total_s".into(), start.elapsed().as_secs_f64()));
        note_memory("end");
        let timings: serde_json::Map<String, serde_json::Value> = t.iter().map(|(k, v)| (k.clone(), serde_json::json!((v * 100.0).round() / 100.0))).collect();
        let info = serde_json::json!({"laz": laz, "returns_kept": own, "file": {"returns": hdr.total, "withheld": hdr.held}, "border_out": border_out, "timings_s": timings});
        std::fs::write(out.join("rs_tile.json"), serde_json::to_string_pretty(&info).unwrap()).unwrap();
        println!("{}", info);
        return;
    }

    // `--metrics`: FAIB's 20 m metrics and treetops, on `--cells x0,y1,width,height` (FAIB's csm
    // grid) or else whole multiples of 20 m covering the grid
    let cells: Option<metrics::Cells> = if args.iter().any(|a| a == "--metrics") {
        Some(match opt("--cells") {
            Some(g) => {
                let v: Vec<f64> = g.split(',').map(|s| s.parse().unwrap()).collect();
                metrics::Cells { x0: v[0], y1: v[1], res: 20.0, w: v[2] as usize, h: v[3] as usize }
            }
            None => {
                let cx0 = (x0 / 20.0).floor() * 20.0;
                let cy1 = (y1 / 20.0).ceil() * 20.0;
                metrics::Cells { x0: cx0, y1: cy1, res: 20.0, w: ((x0 + w as f64 * res - cx0) / 20.0).ceil() as usize, h: ((cy1 - (y1 - h as f64 * res)) / 20.0).ceil() as usize }
            }
        })
    } else {
        None
    };

    // chunks of the grid, in local metres: col from x0, row from y1 down
    let t0 = Instant::now();
    let ncx = ((w as f64 * res) / CHUNK).ceil() as usize;
    let ncy = ((h as f64 * res) / CHUNK).ceil() as usize;
    let nchunks = ncx * ncy;
    let mut ground_in: Vec<Vec<u32>> = vec![vec![]; nchunks];
    let mut returns_in: Vec<Vec<u32>> = vec![vec![]; nchunks];
    let mut held_in: Vec<Vec<u32>> = vec![vec![]; nchunks];
    let edge_up = edge_up();
    for i in 0..r.x.len() {
        let (lx, ly) = (r.cell_x(i) - x0, y1 - r.cell_y(i));
        let (gx, gy) = (r.xf(i) - x0, y1 - r.yf(i));
        if r.ground(i) {
            let (lx, ly) = (gx, gy);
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
        if lx >= 0.0 && ly > 0.0 && lx < w as f64 * res && ly <= h as f64 * res {
            let cx = (lx / CHUNK) as usize;
            // a return on a chunk's edge goes with its row, by the same edge rule
            let cy = row_of(ly / CHUNK, edge_up).max(0) as usize;
            if cx < ncx && cy < ncy {
                if r.flags[i] & metrics::HELD == 0 {
                    returns_in[cy * ncx + cx].push(i as u32);
                } else if cells.is_some() && r.flags[i] & METRIC != 0 {
                    held_in[cy * ncx + cx].push(i as u32);
                }
            }
        }
    }
    t.push(("bucket_s".into(), t0.elapsed().as_secs_f64()));
    note_memory("bucket");

    let t0 = Instant::now();
    // the metrics take every metric return's height, which the GPU path keeps only as each cell's
    // highest: with --metrics the heights are the CPU path's
    let gpu_on = args.iter().any(|a| a == "--gpu" || a == "--gpu-check") && cells.is_none();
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
        cpu_chunks(&r, &ground_in, &returns_in, &held_in, cells.as_ref(), ncx, x0, y1, w, h, res)
    };
    t.push(("ground_and_heights_wall_s".into(), t0.elapsed().as_secs_f64()));
    note_memory("heights");
    let mut check_info = serde_json::Value::Null;
    if gpu_on && check {
        let t0 = Instant::now();
        let cpu = cpu_chunks(&r, &ground_in, &returns_in, &held_in, None, ncx, x0, y1, w, h, res);
        let cpu_s = t0.elapsed().as_secs_f64();
        let flat = |cs: &[ChunkOut], f: fn(&ChunkOut) -> &Vec<f32>| -> Vec<f32> { cs.iter().flat_map(|c| f(c).iter().copied()).collect() };
        let (mut by_cpu, mut by_gpu) = (cpu.iter().collect::<Vec<_>>(), chunks.iter().collect::<Vec<_>>());
        by_cpu.sort_by_key(|c| (c.r0, c.c0));
        by_gpu.sort_by_key(|c| (c.r0, c.c0));
        let cpu_sorted: Vec<ChunkOut> = by_cpu.into_iter().map(|c| ChunkOut { bem: c.bem.clone(), chm: c.chm.clone(), chm_edge: vec![], bem_edge: vec![], metric: vec![], ..*c }).collect();
        let gpu_sorted: Vec<ChunkOut> = by_gpu.into_iter().map(|c| ChunkOut { bem: c.bem.clone(), chm: c.chm.clone(), chm_edge: vec![], bem_edge: vec![], metric: vec![], ..*c }).collect();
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
    if let Some(q) = Some(quantum()).filter(|q| *q > 0.0) {
        // heights written to a LAS file at the same scale, then the highest per cell
        for v in chm.iter_mut().filter(|v| !v.is_nan()) {
            *v = ((*v as f64 / q).round() * q) as f32;
        }
    }
    let as_bytes = |v: &[f32]| v.iter().flat_map(|f| f.to_le_bytes()).collect::<Vec<u8>>();
    std::fs::write(out.join("bem.f32"), as_bytes(&bem)).unwrap();
    std::fs::write(out.join("chm.f32"), as_bytes(&chm)).unwrap();
    if edge_out() {
        let mut chm_edge = vec![f32::NAN; w * h];
        let mut bem_edge = vec![f32::NAN; w * h];
        for c in chunks.iter().filter(|c| !c.chm_edge.is_empty()) {
            for row in 0..c.ch {
                let dst = (c.r0 + row) * w + c.c0;
                for k in 0..c.cw {
                    let e = c.chm_edge[row * c.cw + k];
                    chm_edge[dst + k] = if e.is_finite() { e } else { f32::NAN };
                }
                bem_edge[dst..dst + c.cw].copy_from_slice(&c.bem_edge[row * c.cw..(row + 1) * c.cw]);
            }
        }
        std::fs::write(out.join("chm_edge.f32"), as_bytes(&chm_edge)).unwrap();
        std::fs::write(out.join("bem_edge.f32"), as_bytes(&bem_edge)).unwrap();
    }
    t.push(("write_s".into(), t0.elapsed().as_secs_f64()));

    let mut metrics_info = serde_json::Value::Null;
    if let Some(cl) = cells {
        let t0 = Instant::now();
        let mut keys: Vec<(u64, u8)> = Vec::with_capacity(chunks.iter().map(|c| c.metric.len()).sum());
        for c in &chunks {
            keys.extend_from_slice(&c.metric);
        }
        keys.par_sort_unstable_by_key(|k| k.0);
        let ncell = cl.w * cl.h;
        let mut bands = metrics::point_bands(&keys, ncell);
        let metric_returns = keys.len();
        drop(keys);
        t.push(("metrics_s".into(), t0.elapsed().as_secs_f64()));
        let t0 = Instant::now();
        let tops = metrics::treetops(&chm, &bem, w, h, res);
        metrics::treetop_bands(&mut bands, &tops, x0, y1, res, &cl);
        t.push(("treetops_s".into(), t0.elapsed().as_secs_f64()));
        std::fs::write(out.join("csm.f32"), as_bytes(&bands)).unwrap();
        let mut tb: Vec<u8> = Vec::with_capacity(tops.len() * 32);
        for &(rr, cc, v, g) in &tops {
            for f in [x0 + (cc as f64 + 0.5) * res, y1 - (rr as f64 + 0.5) * res, v as f64, g as f64] {
                tb.extend_from_slice(&f.to_le_bytes());
            }
        }
        std::fs::write(out.join("treetops.f64"), tb).unwrap();
        metrics_info = serde_json::json!({"cells": {"x0": cl.x0, "y1": cl.y1, "res": cl.res, "width": cl.w, "height": cl.h},
            "bands": metrics::band_names(), "metric_returns": metric_returns, "treetops": tops.len()});
    }
    t.push(("total_s".into(), start.elapsed().as_secs_f64()));
    note_memory("end");
    let memory: Vec<serde_json::Value> = MEMORY.lock().unwrap().iter().map(|(k, peak, now)| serde_json::json!({"after": k, "peak_gb": (peak * 1000.0).round() / 1000.0, "resident_gb": (now * 1000.0).round() / 1000.0})).collect();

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
        "ground_returns": r.flags.iter().filter(|f| **f & GROUND != 0).count(),
        "file": {"point_format": hdr.format, "returns": hdr.total, "withheld": hdr.held, "noise_dropped": hdr.noise},
        "metric_height_step_m": height_step, "quantize_m": quantum(),
        "overlap": overlap_rule(), "cell_edge": if edge_up { "up" } else { "down" }, "neighbour_chm": neighbour_chm,
        "chm_drop_classes": std::env::var("CHM_DROP_CLASSES").ok(), "exact": exact(), "round_after": round_after(), "quantize_z_m": z_quantum(), "albers_shift": std::env::var("ALBERS_SHIFT").ok(), "tm": if tm_snyder() { "snyder" } else { "krueger" }, "kill_m": std::env::var("KILL_M").ok(), "bem_kill_m": std::env::var("BEM_KILL_M").ok(),
        "read_batch_points": std::env::var("READ_BATCH_POINTS").ok().and_then(|v| v.parse::<usize>().ok()).unwrap_or(8_000_000),
        "memory": memory,
        "border_out": border_out,
        "metrics": metrics_info,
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
