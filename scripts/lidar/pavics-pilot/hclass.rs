// Height above next drainage cell, unadjusted BEM, as 4 discrete bands.
use std::{env, fs, time::Instant};
fn main() {
    let args: Vec<_> = env::args().collect();
    let grid = fs::read(&args[1]).unwrap();
    let flow = fs::read(&args[2]).unwrap();
    let t = Instant::now();
    let w = u32::from_le_bytes(grid[..4].try_into().unwrap()) as usize;
    let h = u32::from_le_bytes(grid[4..8].try_into().unwrap()) as usize;
    let n = w * h;
    assert!(n > 0 && grid.len() == 24 + n * 4 && flow.len() == n * 6);
    let z = |k: usize| f32::from_le_bytes(grid[24 + 4 * k..28 + 4 * k].try_into().unwrap());
    let mut end = vec![u32::MAX; n];
    let mut result = vec![0u8; n];
    let mut path = Vec::new();
    for k in 0..n {
        let acc = u32::from_le_bytes(flow[2 * n + 4 * k..2 * n + 4 * k + 4].try_into().unwrap());
        if acc >= 10000 {
            end[k] = k as u32
        } else if flow[k] >= 8 {
            end[k] = n as u32
        }
    }
    let off = [
        1,
        w as isize + 1,
        w as isize,
        w as isize - 1,
        -1,
        -(w as isize) - 1,
        -(w as isize),
        1 - w as isize,
    ];
    for k in 0..n {
        let mut j = k;
        while end[j] == u32::MAX {
            path.push(j);
            assert!(path.len() <= n);
            j = (j as isize + off[flow[j] as usize]) as usize
        }
        let x = end[j];
        for p in path.drain(..) {
            end[p] = x
        }
        if x < n as u32 {
            let d = z(k) - z(x as usize);
            result[k] = if d < 0. {
                1
            } else if d <= 2. {
                2
            } else if d <= 5. {
                3
            } else {
                4
            }
        }
    }
    println!("{}", t.elapsed().as_secs_f64());
    fs::write(&args[3], result).unwrap()
}
