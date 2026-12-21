// Independent experimental drainage screen for the 1 m flowcore format.
// Use the filled surface for directions only. Measure relief on the original BEM.
use std::{env, fs, path::Path, time::Instant};
const D: [(i32, i32); 8] = [
    (1, 0),
    (1, 1),
    (0, 1),
    (-1, 1),
    (-1, 0),
    (-1, -1),
    (0, -1),
    (1, -1),
];
struct Grid {
    w: usize,
    n: usize,
    z: Vec<u8>,
    flow: Vec<u8>,
    marks: Vec<u8>,
}
fn uint(b: &[u8]) -> usize {
    u32::from_le_bytes(b[..4].try_into().unwrap()) as usize
}
impl Grid {
    fn cell(&self, i: usize, dx: i32, dy: i32) -> Option<usize> {
        let x = (i % self.w) as i32 + dx;
        let y = (i / self.w) as i32 + dy;
        if x < 0 || x >= self.w as i32 || y < 0 || y >= (self.n / self.w) as i32 {
            return None;
        }
        let j = y as usize * self.w + x as usize;
        (self.flow[j] != 254).then_some(j)
    }
    fn elevation(&self, i: usize) -> f32 {
        f32::from_bits(uint(&self.z[24 + i * 4..]) as u32)
    }
    fn area(&self, i: usize) -> usize {
        uint(&self.flow[2 * self.n + 4 * i..])
    }
    fn next(&self, i: usize) -> Option<usize> {
        let &(dx, dy) = D.get(self.flow[i] as usize)?;
        self.cell(i, dx, dy)
    }
    fn prev(&self, i: usize) -> Option<usize> {
        D.iter()
            .filter_map(|&(x, y)| self.cell(i, x, y))
            .filter(|&j| self.next(j) == Some(i))
            .max_by_key(|&j| self.area(j))
    }
    fn delta(&self, a: usize, b: usize) -> (f32, f32) {
        (
            (b % self.w) as f32 - (a % self.w) as f32,
            (b / self.w) as f32 - (a / self.w) as f32,
        )
    }
    fn dist(&self, a: usize, b: usize) -> f32 {
        let (x, y) = self.delta(a, b);
        x.hypot(y)
    }
    fn snap(&self, i: usize) -> usize {
        // Nearest 1 ha path, otherwise largest local accumulation. No snap through missing terrain at origin.
        let mut best = i;
        let mut score = (self.area(i).min(10000), 0);
        for x in -15..=15 {
            for y in -15..=15 {
                let d = x * x + y * y;
                if d > 225 {
                    continue;
                }
                if let Some(j) = self.cell(i, x, y) {
                    let key = (self.area(j).min(10000), -d);
                    if key > score {
                        best = j;
                        score = key
                    }
                }
            }
        }
        best
    }
    fn contact(&self, mut i: usize) -> [f32; 4] {
        let mut d = 0.;
        let mut r = [-1.; 4];
        while d <= 2000. {
            for (k, v) in r[..3].iter_mut().enumerate() {
                if *v < 0. && self.marks[i] & (1 << k) != 0 {
                    *v = d
                }
            }
            r[3] = d;
            let Some(j) = self.next(i) else { break };
            d += self.dist(i, j);
            i = j
        }
        r
    }
    fn section(&self, p: usize, a: usize, b: usize) -> Option<[f32; 4]> {
        let (x, y) = self.delta(a, b);
        let len = x.hypot(y);
        if len == 0. {
            return None;
        }
        let side = |sign: f32| -> Option<[f32; 3]> {
            let mut peak = f32::NEG_INFINITY;
            let mut banks = [0.; 3];
            for m in 1..=10 {
                let r = sign * m as f32 / len;
                let j = self.cell(p, (-y * r).round() as i32, (x * r).round() as i32)?;
                let h = self.elevation(j) - self.elevation(p);
                peak = peak.max(h);
                match m {
                    3 => banks[0] = peak,
                    5 => banks[1] = peak,
                    10 => banks[2] = h,
                    _ => (),
                }
            }
            Some(banks)
        };
        let l = side(-1.)?;
        let r = side(1.)?;
        Some([
            l[0].min(r[0]),
            l[1].min(r[1]),
            (l[2] + r[2]) / 2.,
            (l[1] - r[1]).abs(),
        ])
    }
    fn measure(&self, anchor: usize) {
        let c = self.snap(anchor);
        let mut path = vec![(0f32, c)];
        for forward in [false, true] {
            let mut i = c;
            let mut d = 0.;
            while d < 54. {
                let Some(j) = (if forward { self.next(i) } else { self.prev(i) }) else {
                    break;
                };
                d += self.dist(i, j);
                path.push((if forward { d } else { -d }, j));
                i = j
            }
        }
        path.sort_by(|a, b| a.0.total_cmp(&b.0));
        let lo = path[0].0;
        let hi = path.last().unwrap().0;
        let pos = |d: f32| {
            let j = path.partition_point(|&(s, _)| s < d);
            path[j.min(path.len() - 1)].1
        };
        let (mut sum, mut n, mut deep, mut shallow, mut run, mut longest) =
            ([0.; 4], 0usize, 0, 0, 0, 0);
        for k in -10..=10 {
            let d = (k * 5) as f32;
            if d < lo || d > hi {
                continue;
            }
            let Some(v) = self.section(pos(d), pos(d - 3.), pos(d + 3.)) else {
                run = 0;
                continue;
            };
            n += 1;
            for j in 0..4 {
                sum[j] += v[j]
            }
            if v[1] >= 0.15 {
                deep += 1
            }
            if v[0] >= 0.10 {
                shallow += 1;
                run += 1;
                longest = longest.max(run)
            } else {
                run = 0
            }
        }
        let cnt = n.max(1) as f32;
        let slope = (self.elevation(pos(lo)) - self.elevation(pos(hi))) / (hi - lo).max(1.);
        print!(
            "{:.3} {} {} {} {:.2} {:.5} {:.5} {} {:.6}",
            self.dist(c, anchor),
            self.area(c),
            self.flow[self.n + c],
            n,
            hi - lo,
            deep as f32 / cnt,
            shallow as f32 / cnt,
            longest,
            slope
        );
        for v in sum {
            print!(" {:.5}", v / cnt)
        }
        for d in self.contact(c) {
            print!(" {:.2}", d)
        }
        println!();
    }
}
fn main() {
    let arg = env::args().nth(1).unwrap();
    let root = Path::new(&arg);
    let z = fs::read(root.join("grid")).unwrap();
    let w = uint(&z);
    let n = w * uint(&z[4..]);
    let flow = fs::read(root.join("flow")).unwrap();
    let marks = fs::read(root.join("marks")).unwrap_or_else(|e| {
        assert_eq!(e.kind(), std::io::ErrorKind::NotFound);
        vec![0; n]
    });
    assert_eq!((z.len(), flow.len(), marks.len()), (24 + 4 * n, 6 * n, n));
    let grid = Grid {
        w,
        n,
        z,
        flow,
        marks,
    };
    let anchors = fs::read(root.join("anchors")).unwrap();
    assert_eq!(anchors.len() % 4, 0);
    let start = Instant::now();
    for a in anchors.chunks_exact(4) {
        let i = uint(a);
        assert!(i < n && grid.flow[i] != 254);
        grid.measure(i)
    }
    eprintln!("{}", start.elapsed().as_secs_f64());
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bank_relief_flow_and_barrier_order() {
        let w = 121;
        let n = w * w;
        let c = n / 2;
        let mut g = Grid {
            w,
            n,
            z: vec![0; 24 + 4 * n],
            flow: vec![0; 6 * n],
            marks: vec![0; n],
        };
        assert_eq!(g.section(c, c - 3, c + 3).unwrap()[1], 0.);
        for i in 0..n {
            let v = ((i / w) as f32 - 60.).abs() * 0.1;
            g.z[24 + i * 4..28 + i * 4].copy_from_slice(&v.to_le_bytes())
        }
        assert_eq!(g.section(c, c - 3, c + 3).unwrap()[1], 0.5);
        g.marks[c + 10] = 2;
        g.marks[c + 20] = 1;
        assert_eq!(g.contact(c), [20., 10., -1., 60.]);
        assert_eq!(g.prev(c), Some(c - 1));
        assert!(g.cell(w - 1, 1, 0).is_none());
        g.flow[c + 5] = 254;
        assert_eq!(g.contact(c), [-1., -1., -1., 4.]);
    }
}
