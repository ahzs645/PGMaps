// Fused 1 m forest screens. Byte masks use 2 for missing. TRI is Float32 in
// metres. Match the reference addition order, edge rules and plateau policy.
use std::{
    env, fs,
    io::{BufWriter, Write},
    time::Instant,
};

fn components(candidate: &mut [u8], out: &mut [u8], w: usize, gaps: bool) {
    let mut cells = Vec::new();
    for seed in 0..candidate.len() {
        if candidate[seed] != 1 {
            continue;
        }
        cells.clear();
        cells.push(seed);
        candidate[seed] = 0;
        let mut inside = true;
        let mut head = 0;
        while head < cells.len() {
            let i = cells[head];
            head += 1;
            let (x, y) = (i % w, i / w);
            if x == 0 || x + 1 == w || y == 0 || i + w >= candidate.len() {
                inside = false
            }
            for r in y.saturating_sub(1)..=(y + 1).min(candidate.len() / w - 1) {
                for c in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = r * w + c;
                    if out[j] == 2 {
                        inside = false
                    }
                    if candidate[j] == 1 {
                        candidate[j] = 0;
                        cells.push(j)
                    }
                }
            }
        }
        if gaps {
            if inside && (25..=10000).contains(&cells.len()) {
                for &i in &cells {
                    out[i] = 1
                }
            }
        } else {
            out[seed] = 1
        }
    }
}

fn main() {
    let args: Vec<_> = env::args().collect();
    let w = args[1].parse::<usize>().unwrap();
    let input = fs::read(&args[2]).unwrap();
    let n = input.len() / 8;
    assert!(w >= 5 && n >= w * 5 && n % w == 0 && n * 8 == input.len());
    let h = n / w;
    let start = Instant::now();
    let values: Vec<f32> = input
        .chunks_exact(4)
        .map(|a| f32::from_le_bytes(a.try_into().unwrap()))
        .collect();
    let (z, c) = values.split_at(n);
    let mut gap = vec![0u8; n];
    let mut apex = vec![2u8; n];
    let mut low = vec![0u8; n];
    let mut peak = vec![0u8; n];
    let mut tri = vec![-9999f32; n];
    for i in 0..n {
        if !c[i].is_finite() {
            gap[i] = 2
        } else {
            low[i] = u8::from(c[i] < 10.)
        }
    }
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let i = y * w + x;
            let mut t = 0f32;
            for j in [
                i - w - 1,
                i - w,
                i - w + 1,
                i - 1,
                i + 1,
                i + w - 1,
                i + w,
                i + w + 1,
            ] {
                let a = z[j] - z[i];
                t += a * a;
            }
            if t.is_finite() {
                tri[i] = t.sqrt()
            }
        }
    }
    for y in 2..h - 2 {
        'cell: for x in 2..w - 2 {
            let i = y * w + x;
            let mut tallest = c[i] >= 5.;
            for row in y - 2..=y + 2 {
                let rad = if row.abs_diff(y) == 2 { 1 } else { 2 };
                for &v in &c[row * w + x - rad..=row * w + x + rad] {
                    if !v.is_finite() {
                        continue 'cell;
                    }
                    tallest &= v <= c[i];
                }
            }
            apex[i] = 0;
            peak[i] = u8::from(tallest);
        }
    }
    components(&mut low, &mut gap, w, true);
    components(&mut peak, &mut apex, w, false);
    let seconds = start.elapsed().as_secs_f64();
    let mut f = BufWriter::new(fs::File::create(&args[3]).unwrap());
    f.write_all(&gap).unwrap();
    f.write_all(&apex).unwrap();
    for v in tri {
        f.write_all(&v.to_le_bytes()).unwrap()
    }
    f.flush().unwrap();
    println!("{seconds}")
}
