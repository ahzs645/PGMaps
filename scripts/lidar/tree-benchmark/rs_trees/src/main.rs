//! The benchmark's CHM tree methods in Rust, step for step as `py_trees.py` writes them from the
//! papers, to compare a Rust route with the Python one. Nothing is taken from lidR or ForestTools
//! (GPL-3); see `py_trees.py` for each method's source.
//!
//!     rs_trees METHOD PLOT.laz OUTDIR
//!
//! Methods: faib_lmf, dalponte2016, silva2016, ft_small, ft_ref, ft_large. Writes labels.bin (int32
//! per return, file order, 0 = no tree), tops.csv (id, x, y, h in the file's CRS) and inner.json.

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::time::Instant;

use las::Reader;
use rstar::{primitives::GeomWithData, RTree};
use spade::{DelaunayTriangulation, HasPosition, Point2, PositionInTriangulation, Triangulation};

struct Ground {
    x: f64,
    y: f64,
    z: f64,
}

impl HasPosition for Ground {
    type Scalar = f64;
    fn position(&self) -> Point2<f64> {
        Point2::new(self.x, self.y)
    }
}

/// A raster stored row-major, row 0 the north edge.
struct Raster {
    ny: usize,
    nx: usize,
    v: Vec<f64>,
}

impl Raster {
    fn new(ny: usize, nx: usize, fill: f64) -> Self {
        Raster { ny, nx, v: vec![fill; ny * nx] }
    }
    #[inline]
    fn at(&self, i: usize, j: usize) -> f64 {
        self.v[i * self.nx + j]
    }
}

/// A 1 m grid aligned to whole metres, as `py_trees.Grid`.
struct Grid {
    res: f64,
    x0: f64,
    y1: f64,
    nx: usize,
    ny: usize,
}

impl Grid {
    fn new(x: &[f64], y: &[f64], res: f64) -> Self {
        let (xmin, xmax) = x.iter().fold((f64::MAX, f64::MIN), |a, &v| (a.0.min(v), a.1.max(v)));
        let (ymin, ymax) = y.iter().fold((f64::MAX, f64::MIN), |a, &v| (a.0.min(v), a.1.max(v)));
        let x0 = (xmin / res).floor() * res;
        let mut y1 = (ymax / res).ceil() * res;
        if y1 == ymax {
            y1 += res;
        }
        let nx = ((xmax - x0) / res).floor() as usize + 1;
        let ny = ((y1 - ymin) / res).ceil() as usize;
        Grid { res, x0, y1, nx, ny }
    }
    #[inline]
    fn cell(&self, x: f64, y: f64) -> (usize, usize) {
        let j = (((x - self.x0) / self.res).floor() as i64).clamp(0, self.nx as i64 - 1) as usize;
        let i = (((self.y1 - y) / self.res).floor() as i64).clamp(0, self.ny as i64 - 1) as usize;
        (i, j)
    }
    fn centre(&self, i: usize, j: usize) -> (f64, f64) {
        (self.x0 + (j as f64 + 0.5) * self.res, self.y1 - (i as f64 + 0.5) * self.res)
    }
}

/// Height above a Delaunay TIN of the class-2 returns, linear inside it, the nearest ground return
/// outside (lidR's tin()).
fn normalise(x: &[f64], y: &[f64], z: &[f64], class: &[u8]) -> Vec<f64> {
    let ground: Vec<Ground> = (0..x.len())
        .filter(|&k| class[k] == 2)
        .map(|k| Ground { x: x[k], y: y[k], z: z[k] })
        .collect();
    let tin: DelaunayTriangulation<Ground> = DelaunayTriangulation::bulk_load(ground).expect("ground TIN");
    let linear = |p: Point2<f64>| -> Option<f64> {
        let face = match tin.locate(p) {
            PositionInTriangulation::OnVertex(v) => return Some(tin.vertex(v).data().z),
            PositionInTriangulation::OnFace(f) => tin.face(f),
            PositionInTriangulation::OnEdge(e) => {
                let e = tin.directed_edge(e);
                match e.face().as_inner() {
                    Some(f) => f,
                    None => e.rev().face().as_inner()?,
                }
            }
            _ => return None,
        };
        let w = face.barycentric_interpolation(p);
        let v = face.vertices();
        Some(w[0] * v[0].data().z + w[1] * v[1].data().z + w[2] * v[2].data().z)
    };
    (0..x.len())
        .map(|k| {
            let p = Point2::new(x[k], y[k]);
            let g = linear(p).unwrap_or_else(|| tin.nearest_neighbor(p).map(|v| v.data().z).unwrap_or(z[k]));
            z[k] - g
        })
        .collect()
}

fn p2r(grid: &Grid, x: &[f64], y: &[f64], h: &[f64]) -> Raster {
    let mut r = Raster::new(grid.ny, grid.nx, f64::NEG_INFINITY);
    for k in 0..x.len() {
        let (i, j) = grid.cell(x[k], y[k]);
        let c = &mut r.v[i * grid.nx + j];
        if h[k] > *c {
            *c = h[k];
        }
    }
    for c in r.v.iter_mut() {
        if !c.is_finite() {
            *c = 0.0;
        }
    }
    r
}

/// 3 x 3 mean over the cells inside the grid (terra focal, na.rm = TRUE).
fn focal_mean(c: &Raster) -> Raster {
    let mut out = Raster::new(c.ny, c.nx, 0.0);
    for i in 0..c.ny {
        for j in 0..c.nx {
            let (mut s, mut n) = (0.0, 0.0);
            for a in i.saturating_sub(1)..=(i + 1).min(c.ny - 1) {
                for b in j.saturating_sub(1)..=(j + 1).min(c.nx - 1) {
                    s += c.at(a, b);
                    n += 1.0;
                }
            }
            out.v[i * c.nx + j] = s / n;
        }
    }
    out
}

/// Cells at least as high as their eight neighbours and at least hmin, in row order.
fn lmf(c: &Raster, hmin: f64) -> Vec<(usize, usize)> {
    let mut tops = Vec::new();
    for i in 0..c.ny {
        for j in 0..c.nx {
            let h = c.at(i, j);
            if h < hmin {
                continue;
            }
            let mut top = true;
            'n: for a in i.saturating_sub(1)..=(i + 1).min(c.ny - 1) {
                for b in j.saturating_sub(1)..=(j + 1).min(c.nx - 1) {
                    if c.at(a, b) > h {
                        top = false;
                        break 'n;
                    }
                }
            }
            if top {
                tops.push((i, j));
            }
        }
    }
    tops
}

/// Popescu and Wynne's variable window; the window always holds the eight neighbours.
fn vwf(c: &Raster, slope: f64, min_h: f64) -> Vec<(usize, usize)> {
    let mut cells: Vec<(usize, usize, f64)> = Vec::new();
    for i in 0..c.ny {
        for j in 0..c.nx {
            let h = c.at(i, j);
            if h >= min_h {
                cells.push((i, j, h));
            }
        }
    }
    cells.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(Ordering::Equal)); // stable
    let mut taken = vec![false; c.ny * c.nx];
    let mut offsets: HashMap<i64, Vec<(i64, i64)>> = HashMap::new();
    let mut keep = Vec::new();
    for &(i, j, h) in &cells {
        let rr = h * slope + 0.5;
        let key = (rr * 1000.0).round() as i64;
        let off = offsets.entry(key).or_insert_with(|| {
            let n = rr.ceil() as i64;
            let mut v = Vec::new();
            for dy in -n..=n {
                for dx in -n..=n {
                    if ((dy * dy + dx * dx) as f64) <= rr * rr || (dy.abs() <= 1 && dx.abs() <= 1) {
                        v.push((dy, dx));
                    }
                }
            }
            v
        });
        let (ii, jj) = (i as i64, j as i64);
        let mut highest = f64::NEG_INFINITY;
        let mut near = false;
        for &(dy, dx) in off.iter() {
            let (a, b) = (ii + dy, jj + dx);
            if a >= 0 && b >= 0 && (a as usize) < c.ny && (b as usize) < c.nx {
                highest = highest.max(c.at(a as usize, b as usize));
            }
            let ca = a.clamp(0, c.ny as i64 - 1) as usize;
            let cb = b.clamp(0, c.nx as i64 - 1) as usize;
            near |= taken[ca * c.nx + cb];
        }
        if h < highest || near {
            continue;
        }
        taken[i * c.nx + j] = true;
        keep.push((i, j));
    }
    keep
}

/// Dalponte and Coomes (2016): grow crowns from the tops into four-neighbour cells.
fn dalponte(c: &Raster, tops: &[(usize, usize)]) -> Vec<i32> {
    let (th_tree, th_seed, th_cr, max_cr) = (2.0, 0.45, 0.55, 10.0);
    let mut crowns = vec![0i32; c.ny * c.nx];
    let seed_h: Vec<f64> = tops.iter().map(|&(i, j)| c.at(i, j)).collect();
    let mut total = seed_h.clone();
    let mut count = vec![1.0; tops.len()];
    for (k, &(i, j)) in tops.iter().enumerate() {
        crowns[i * c.nx + j] = k as i32 + 1;
    }
    let mut frontier: Vec<(usize, usize)> = tops.to_vec();
    while !frontier.is_empty() {
        let mean_h: Vec<f64> = total.iter().zip(&count).map(|(t, n)| t / n).collect();
        let mut next = Vec::new();
        for &(a, b) in &frontier {
            let id = crowns[a * c.nx + b];
            let k = (id - 1) as usize;
            for (da, db) in [(-1i64, 0i64), (0, -1), (0, 1), (1, 0)] {
                let (p, q) = (a as i64 + da, b as i64 + db);
                if p < 0 || q < 0 || p as usize >= c.ny || q as usize >= c.nx {
                    continue;
                }
                let (p, q) = (p as usize, q as usize);
                if crowns[p * c.nx + q] != 0 {
                    continue;
                }
                let hp = c.at(p, q);
                let (ti, tj) = tops[k];
                if hp > th_tree
                    && hp > seed_h[k] * th_seed
                    && hp > mean_h[k] * th_cr
                    && hp <= seed_h[k] * 1.05
                    && (p as f64 - ti as f64).abs() <= max_cr / 2.0
                    && (q as f64 - tj as f64).abs() <= max_cr / 2.0
                {
                    crowns[p * c.nx + q] = id;
                    total[k] += hp;
                    count[k] += 1.0;
                    next.push((p, q));
                }
            }
        }
        frontier = next;
    }
    crowns
}

/// Silva et al. (2016): each cell to its nearest top, kept by height share and distance.
fn silva(c: &Raster, tops: &[(usize, usize)]) -> Vec<i32> {
    let (max_cr_factor, exclusion) = (0.6, 0.3);
    let mut crowns = vec![0i32; c.ny * c.nx];
    if tops.is_empty() {
        return crowns;
    }
    let tree = RTree::bulk_load(
        tops.iter()
            .enumerate()
            .map(|(k, &(i, j))| GeomWithData::new([i as f64, j as f64], k))
            .collect(),
    );
    for i in 0..c.ny {
        for j in 0..c.nx {
            let h = c.at(i, j);
            if h <= 0.0 {
                continue;
            }
            let n = tree.nearest_neighbor(&[i as f64, j as f64]).unwrap();
            let k = n.data;
            let (ti, tj) = tops[k];
            let d = ((i as f64 - ti as f64).powi(2) + (j as f64 - tj as f64).powi(2)).sqrt();
            let sh = c.at(ti, tj);
            if h >= exclusion * sh && d <= max_cr_factor * sh {
                crowns[i * c.nx + j] = k as i32 + 1;
            }
        }
    }
    crowns
}

#[derive(PartialEq)]
struct Item {
    value: f64,
    age: u64,
    index: usize,
}
impl Eq for Item {}
impl Ord for Item {
    // BinaryHeap is a max-heap: reverse, so the lowest value, then the oldest, pops first.
    fn cmp(&self, o: &Self) -> Ordering {
        o.value
            .partial_cmp(&self.value)
            .unwrap_or(Ordering::Equal)
            .then(o.age.cmp(&self.age))
            .then(o.index.cmp(&self.index))
    }
}
impl PartialOrd for Item {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

/// Marker-controlled watershed (Meyer and Beucher 1990) of -CHM from the tops, on cells at least
/// min_h, four-connected: flooding by lowest value then by age, a cell labelled when first reached.
fn mcws(c: &Raster, tops: &[(usize, usize)], min_h: f64) -> Vec<i32> {
    let mut out = vec![0i32; c.ny * c.nx];
    let mut heap = BinaryHeap::new();
    let mut marks: Vec<(usize, i32)> =
        tops.iter().enumerate().map(|(k, &(i, j))| (i * c.nx + j, k as i32 + 1)).collect();
    marks.sort();
    for &(idx, id) in &marks {
        out[idx] = id;
        heap.push(Item { value: -c.v[idx], age: 0, index: idx });
    }
    let mut age = 1u64;
    while let Some(e) = heap.pop() {
        let (i, j) = (e.index / c.nx, e.index % c.nx);
        let nb = [
            (i as i64 - 1, j as i64),
            (i as i64, j as i64 - 1),
            (i as i64, j as i64 + 1),
            (i as i64 + 1, j as i64),
        ];
        for (a, b) in nb {
            if a < 0 || b < 0 || a as usize >= c.ny || b as usize >= c.nx {
                continue;
            }
            let n = a as usize * c.nx + b as usize;
            if out[n] != 0 || c.v[n] < min_h {
                continue;
            }
            out[n] = out[e.index];
            heap.push(Item { value: -c.v[n], age, index: n });
            age += 1;
        }
    }
    out
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 4 {
        eprintln!("usage: rs_trees METHOD PLOT.laz OUTDIR");
        std::process::exit(2);
    }
    let (method, plot, out) = (args[1].as_str(), &args[2], PathBuf::from(&args[3]));
    fs::create_dir_all(&out).unwrap();
    let t0 = Instant::now();
    let mut reader = Reader::from_path(plot).expect("read LAZ");
    let n = reader.header().number_of_points() as usize;
    let (mut x, mut y, mut z, mut class) =
        (Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n), Vec::with_capacity(n));
    for p in reader.points() {
        let p = p.expect("point");
        x.push(p.x);
        y.push(p.y);
        z.push(p.z);
        class.push(u8::from(p.classification));
    }
    let t_read = t0.elapsed().as_secs_f64();
    let h = normalise(&x, &y, &z, &class);
    let grid = Grid::new(&x, &y, 1.0);
    let chm_raw = p2r(&grid, &x, &y, &h);
    let chm_mean = focal_mean(&chm_raw);
    let t1 = Instant::now();
    let (tops, crowns, tops_h): (Vec<(usize, usize)>, Option<Vec<i32>>, &Raster) = match method {
        "faib_lmf" => (lmf(&chm_mean, 5.0), None, &chm_raw),
        "dalponte2016" => {
            let t = lmf(&chm_mean, 5.0);
            let c = dalponte(&chm_mean, &t);
            (t, Some(c), &chm_mean)
        }
        "silva2016" => {
            let t = lmf(&chm_mean, 5.0);
            let c = silva(&chm_mean, &t);
            (t, Some(c), &chm_mean)
        }
        "ft_small" | "ft_ref" | "ft_large" => {
            let slope = match method {
                "ft_small" => 0.04,
                "ft_ref" => 0.06,
                _ => 0.10,
            };
            let t = vwf(&chm_raw, slope, 5.0);
            let c = mcws(&chm_raw, &t, 2.0);
            (t, Some(c), &chm_raw)
        }
        _ => {
            eprintln!("unknown method {method}");
            std::process::exit(2);
        }
    };
    let t2 = t1.elapsed().as_secs_f64();
    if let Some(cr) = crowns {
        let mut buf = Vec::with_capacity(x.len() * 4);
        for k in 0..x.len() {
            let (i, j) = grid.cell(x[k], y[k]);
            let l = if h[k] < 2.0 { 0 } else { cr[i * grid.nx + j] };
            buf.extend_from_slice(&l.to_le_bytes());
        }
        fs::write(out.join("labels.bin"), buf).unwrap();
    }
    let mut f = fs::File::create(out.join("tops.csv")).unwrap();
    writeln!(f, "id,x,y,h").unwrap();
    for (k, &(i, j)) in tops.iter().enumerate() {
        let (cx, cy) = grid.centre(i, j);
        writeln!(f, "{},{},{},{}", k + 1, cx, cy, tops_h.at(i, j)).unwrap();
    }
    let prep = t1.duration_since(t0).as_secs_f64();
    fs::write(
        out.join("inner.json"),
        format!("{{\"method\": \"{method}\", \"read_s\": {t_read}, \"prep_s\": {prep}, \"method_s\": {t2}}}"),
    )
    .unwrap();
}
