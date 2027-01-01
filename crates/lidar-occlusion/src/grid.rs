//! Segment clipping and 3D grid traversal (Amanatides & Woo, 1987).
use crate::geometry::*;

/// Ordered by strength of evidence. Only a measured return gives Filled.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u8)]
pub enum Class {
    Unobserved,
    Occluded,
    Empty,
    Filled,
}

#[derive(Clone, Copy, Debug)]
pub struct Grid {
    min: Point,
    dims: [usize; 3],
    size: f64,
}
impl Grid {
    pub fn new(min: Point, dims: [usize; 3], size: f64) -> Result<Self, &'static str> {
        if !valid(min) || !(0.001..=10_000.0).contains(&size) {
            return Err("Invalid grid origin or voxel size");
        }
        if dims.iter().any(|&v| !(1..=4096).contains(&v))
            || dims.iter().map(|&x| x as u64).product::<u64>() > 16_777_216
        {
            return Err(
                "Use a smaller area or larger voxels (max 4096 per axis and 16,777,216 cells)",
            );
        }
        Ok(Self { min, dims, size })
    }
    pub fn cell_count(&self) -> usize {
        self.dims.iter().product()
    }
    pub fn bottom(&self) -> f64 {
        self.min[2]
    }
    fn local(&self, p: Point) -> Point {
        sub(p, self.min).map(|x| x / self.size)
    }
    fn index(&self, [x, y, z]: [usize; 3]) -> usize {
        x + self.dims[0] * (y + self.dims[1] * z)
    }
    pub fn locate(&self, p: Point) -> Option<usize> {
        let a = self.local(p);
        (0..3)
            .all(|i| (0.0..self.dims[i] as f64).contains(&a[i]))
            .then(|| self.index(a.map(|v| v.floor() as usize)))
    }

    /// Visit cells in beam order. The box is half-open. Ignore isolated edge,
    /// corner and endpoint touches. A hit at an endpoint is marked separately.
    pub fn traverse(&self, start: Point, end: Point, mut visit: impl FnMut(usize)) {
        if !valid(start) || !valid(end) || start == end {
            return;
        }
        let a = self.local(start);
        let d = sub(self.local(end), a);
        let (mut enter, mut exit) = (0_f64, 1_f64);
        for i in 0..3 {
            let n = self.dims[i] as f64;
            if d[i] == 0.0 {
                if !(0.0..n).contains(&a[i]) {
                    return;
                }
            } else {
                let (lo, hi) = (-a[i] / d[i], (n - a[i]) / d[i]);
                enter = enter.max(lo.min(hi));
                exit = exit.min(lo.max(hi));
            }
        }
        if enter >= exit {
            return;
        }
        let mut cell = [0; 3];
        let mut next = [f64::INFINITY; 3];
        for i in 0..3 {
            let v = a[i] + enter * d[i];
            let first = if d[i] < 0.0 {
                v.ceil() - 1.0
            } else {
                v.floor()
            };
            cell[i] = (first as usize).min(self.dims[i] - 1);
            if d[i] != 0.0 {
                let boundary = cell[i] + usize::from(d[i] > 0.0);
                next[i] = (boundary as f64 - a[i]) / d[i];
            }
        }
        // Recompute each crossing from an integer face to avoid accumulating drift.
        const EPS: f64 = 16.0 * f64::EPSILON;
        loop {
            let t = next[0].min(next[1]).min(next[2]);
            if t.min(exit) > enter + EPS {
                visit(self.index(cell));
            }
            if t >= exit - EPS {
                break;
            }
            for i in 0..3 {
                if next[i] <= t + EPS {
                    if d[i] > 0.0 {
                        cell[i] += 1;
                        if cell[i] == self.dims[i] {
                            return;
                        }
                    } else {
                        if cell[i] == 0 {
                            return;
                        }
                        cell[i] -= 1;
                    }
                    let boundary = cell[i] + usize::from(d[i] > 0.0);
                    next[i] = (boundary as f64 - a[i]) / d[i];
                }
            }
            enter = t;
        }
    }
}

pub struct Volume {
    pub grid: Grid,
    pub cells: Vec<Class>,
}
impl Volume {
    pub fn new(grid: Grid) -> Self {
        Self {
            grid,
            cells: vec![Class::Unobserved; grid.cell_count()],
        }
    }
    pub fn mark_hit(&mut self, p: Point) {
        if let Some(i) = self.grid.locate(p) {
            self.cells[i] = Class::Filled;
        }
    }
    /// Trace a measured or estimated origin to the last return. The shadow
    /// extends to a horizontal floor unless the last return is ground or water.
    pub fn trace(&mut self, origin: Point, last: Point, ground: bool) -> Result<(), &'static str> {
        if !valid(origin) || !valid(last) || origin[2] <= last[2] {
            return Err("Expected a downward beam");
        }
        self.mark_hit(last);
        let grid = self.grid;
        grid.traverse(origin, last, |i| {
            self.cells[i] = self.cells[i].max(Class::Empty)
        });
        if !ground && last[2] > grid.bottom() {
            let d = sub(last, origin);
            let t = (last[2] - grid.bottom()) / -d[2];
            let floor = offset(last, d, t);
            grid.traverse(last, floor, |i| {
                self.cells[i] = self.cells[i].max(Class::Occluded)
            });
        }
        Ok(())
    }
}
