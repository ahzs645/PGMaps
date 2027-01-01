//! Canopy worker and benchmark. One instance owns a tile's triangulation and
//! fixed query/output buffers. No allocation after prepare: JS holds live views.
use std::cell::RefCell;

#[derive(Default)]
struct Model {
    xy: Vec<f64>,
    z: Vec<f64>,
    vertices: Vec<u32>,
    opposite: Vec<i32>,
    xyz: Vec<f64>,
    heights: Vec<f64>,
    cursor: [u32; 2],
}

thread_local! {
    static MODEL: RefCell<Model> = RefCell::new(Model::default());
}

#[no_mangle]
pub extern "C" fn prepare(n: usize, edges: usize, queries: usize) {
    MODEL.with_borrow_mut(|m| {
        m.xy.resize(2 * n, 0.);
        m.z.resize(n, 0.);
        m.vertices.resize(edges, 0);
        m.opposite.resize(edges, 0);
        m.xyz.resize(3 * queries, 0.);
        m.heights.resize(queries, 0.);
    });
}

#[no_mangle]
pub extern "C" fn address(index: u32) -> usize {
    MODEL.with_borrow_mut(|m| match index {
        0 => m.xy.as_mut_ptr() as usize,
        1 => m.z.as_mut_ptr() as usize,
        2 => m.vertices.as_mut_ptr() as usize,
        3 => m.opposite.as_mut_ptr() as usize,
        4 => m.xyz.as_mut_ptr() as usize,
        5 => m.heights.as_mut_ptr() as usize,
        6 => m.cursor.as_mut_ptr() as usize,
        _ => 0,
    })
}

// NaN requests JS extrapolation. None stops before the query so JS can
// replay a long walk with its nearest-point index and original walk state.
impl Model {
    fn interpolate(&self, px: f64, py: f64, base: &mut usize, flip: &mut usize) -> Option<f64> {
        'walk: for _ in 0..4096 {
            *flip = (*flip + 1) % 3;
            let ids = &self.vertices[*base..*base + 3];
            for k in 0..3 {
                let j = (*flip + k) % 3;
                let a = 2 * ids[j] as usize;
                let b = 2 * ids[(j + 1) % 3] as usize;
                let c = 2 * ids[(j + 2) % 3] as usize;
                let ax = self.xy[a];
                let ay = self.xy[a + 1];
                let dx = self.xy[b] - ax;
                let dy = self.xy[b + 1] - ay;
                let side = dx * (py - ay) - dy * (px - ax);
                let third = dx * (self.xy[c + 1] - ay) - dy * (self.xy[c] - ax);
                if side * third < 0. {
                    let next = self.opposite[*base + j];
                    if next < 0 {
                        return Some(f64::NAN);
                    }
                    *base = next as usize / 3 * 3;
                    continue 'walk;
                }
            }
            let [a, b, c] = [ids[0] as usize, ids[1] as usize, ids[2] as usize];
            let (ax, ay) = (self.xy[2 * a], self.xy[2 * a + 1]);
            let (bx, by) = (self.xy[2 * b], self.xy[2 * b + 1]);
            let (cx, cy) = (self.xy[2 * c], self.xy[2 * c + 1]);
            let det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
            if det == 0. {
                return Some(f64::NAN);
            }
            let wa = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det;
            let wb = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det;
            return Some(wa * self.z[a] + wb * self.z[b] + (1. - wa - wb) * self.z[c]);
        }
        None
    }
}

#[no_mangle]
pub extern "C" fn normalize(
    scale: f64,
    ox: f64,
    oy: f64,
    count: usize,
    last: usize,
    flip: usize,
) -> usize {
    MODEL.with_borrow_mut(|m| {
        let (mut base, mut flip) = (last * 3, flip);
        for (i, p) in m.xyz[..3 * count].chunks_exact(3).enumerate() {
            let before = (base, flip);
            let Some(ground) = m.interpolate(p[0] - ox, p[1] - oy, &mut base, &mut flip) else {
                m.cursor = [(before.0 / 3) as u32, before.1 as u32];
                return i;
            };
            let units = (p[2] - ground) / scale;
            // Math.round breaks ties towards positive infinity.
            let lo = units.floor();
            let rounded = if units - lo >= 0.5 { lo + 1. } else { lo };
            // Preserve Math.round's negative zero.
            m.heights[i] = if rounded == 0. {
                0f64.copysign(units)
            } else {
                rounded
            } * scale;
        }
        m.cursor = [(base / 3) as u32, flip as u32];
        count
    })
}
