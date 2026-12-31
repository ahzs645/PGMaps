// Exact Euclidean rings on a square metre grid. For each seed paint a disk
// via row intervals. Overlapping disks are a union, never multiple counts.
use std::{env, fs, time::Instant};
fn main() {
    let a: Vec<_> = env::args().collect();
    let w: usize = a[1].parse().unwrap();
    let seeds = fs::read(&a[2]).unwrap();
    let n = seeds.len();
    assert!(w > 0 && n % w == 0 && n < 32000000);
    let h = n / w;
    let start = Instant::now();
    let points: Vec<_> = seeds
        .iter()
        .enumerate()
        .filter(|(_, v)| **v != 0)
        .map(|(i, _)| (i % w, i / w))
        .collect();
    let mut changes = vec![0i32; n + 1];
    let mut bands = vec![0u8; n];
    for (radius, class) in [(60usize, 3), (30, 2), (10, 1)] {
        let reach: Vec<_> = (0..=radius)
            .map(|k| (((radius * radius - k * k) as f64).sqrt()) as usize)
            .collect();
        changes.fill(0);
        for &(x, y) in &points {
            for row in y.saturating_sub(radius)..=(y + radius).min(h - 1) {
                let dx = reach[row.abs_diff(y)];
                changes[row * w + x.saturating_sub(dx)] += 1;
                changes[row * w + (x + dx + 1).min(w)] -= 1;
            }
        }
        let mut active = 0;
        for i in 0..n {
            active += changes[i];
            if active > 0 {
                bands[i] = class
            }
        }
    }
    let seconds = start.elapsed().as_secs_f64();
    fs::write(&a[3], bands).unwrap();
    println!("{seconds}")
}
