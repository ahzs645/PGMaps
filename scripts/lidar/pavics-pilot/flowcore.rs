// PGMaps experimental 1 m dense, default fill-all terrainNetwork only. No depth diagnostics.
use std::{
    env, fs,
    io::{BufWriter, Write},
    time::Instant,
};
#[derive(Clone, Copy)]
struct Cell {
    z: f64,
    i: usize,
}
fn push(heap: &mut Vec<Cell>, x: Cell) {
    let mut i = heap.len();
    heap.push(x);
    while i > 0 {
        let p = (i - 1) / 2;
        if heap[p].z <= x.z {
            break;
        }
        heap[i] = heap[p];
        i = p
    }
    heap[i] = x
}
fn pop(heap: &mut Vec<Cell>) -> usize {
    let top = heap[0].i;
    let x = heap.pop().unwrap();
    let mut i = 0;
    while 2 * i + 1 < heap.len() {
        let mut j = 2 * i + 1;
        if j + 1 < heap.len() && heap[j + 1].z < heap[j].z {
            j += 1
        }
        if heap[j].z >= x.z {
            break;
        }
        heap[i] = heap[j];
        i = j;
    }
    if !heap.is_empty() {
        heap[i] = x
    }
    top
}
fn main() {
    let args: Vec<_> = env::args().collect();
    let input = fs::read(&args[1]).unwrap();
    let w = u32::from_le_bytes(input[..4].try_into().unwrap()) as usize;
    let h = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let n = w * h;
    assert!(w > 0 && h > 0 && n <= 32_000_000 && input.len() == 24 + 4 * n);
    let st = Instant::now();
    let pitch = w + 2;
    let len = pitch * (h + 2);
    let mut z = vec![f64::NAN; len];
    let mut done = vec![1u8; len];
    let ix = |k: usize| k + pitch + 1 + 2 * (k / w);
    for (k, a) in input[24..].chunks_exact(4).enumerate() {
        let i = ix(k);
        let v = f32::from_le_bytes(a.try_into().unwrap()) as f64;
        if v.is_finite() {
            z[i] = v;
            done[i] = 0
        }
    }
    let nb = |i: usize| {
        [
            i + 1,
            i + pitch + 1,
            i + pitch,
            i + pitch - 1,
            i - 1,
            i - pitch - 1,
            i - pitch,
            i - pitch + 1,
        ]
    };
    let mut heap = Vec::new();
    let mut queue = Vec::<usize>::new();
    let mut limited = vec![0u8; len];
    for k in 0..n {
        let i = ix(k);
        if done[i] == 0 && nb(i).iter().any(|&j| !z[j].is_finite()) {
            limited[i] = 1;
            done[i] = 1;
            push(&mut heap, Cell { i, z: z[i] });
        }
    }
    let mut head = 0;
    while !heap.is_empty() || head < queue.len() {
        let i = if head < queue.len() {
            head += 1;
            queue[head - 1]
        } else {
            pop(&mut heap)
        };
        let spill = z[i] + 1e-5;
        for j in nb(i) {
            if done[j] != 0 {
                continue;
            }
            done[j] = 1;
            if z[j] <= spill {
                z[j] = spill;
                queue.push(j)
            } else {
                push(&mut heap, Cell { i: j, z: z[j] })
            }
        }
    }
    let flood = st.elapsed().as_secs_f64();
    drop(done);
    drop(heap);
    queue.clear();
    let mut dirs = vec![254u8; n];
    let mut incoming = vec![0u8; len];
    let mut acc = vec![0u32; len];
    let mut next = vec![0usize; len];
    let mut count = 0;
    for k in 0..n {
        let i = ix(k);
        if !z[i].is_finite() {
            continue;
        }
        acc[i] = 1;
        count += 1;
        let mut best = 0.;
        dirs[k] = 255;
        for (d, j) in nb(i).into_iter().enumerate() {
            let slope = (z[i] - z[j])
                * if d % 2 == 0 {
                    1.
                } else {
                    std::f64::consts::FRAC_1_SQRT_2
                };
            if slope > best {
                best = slope;
                dirs[k] = d as u8;
                next[i] = j;
            }
        }
        if next[i] > 0 {
            incoming[next[i]] += 1
        }
    }
    drop(z);
    for k in 0..n {
        let i = ix(k);
        if incoming[i] == 0 && acc[i] > 0 {
            queue.push(i)
        }
    }
    head = 0;
    while head < queue.len() {
        let i = queue[head];
        head += 1;
        let j = next[i];
        if j == 0 {
            continue;
        }
        acc[j] += acc[i];
        limited[j] |= limited[i];
        incoming[j] -= 1;
        if incoming[j] == 0 {
            queue.push(j)
        }
    }
    assert_eq!(head, count);
    let calc = st.elapsed().as_secs_f64();
    let mut out = BufWriter::new(fs::File::create(&args[2]).unwrap());
    out.write_all(&dirs).unwrap();
    for row in 0..h {
        let i = ix(row * w);
        out.write_all(&limited[i..i + w]).unwrap()
    }
    for k in 0..n {
        out.write_all(&acc[ix(k)].to_le_bytes()).unwrap()
    }
    out.flush().unwrap();
    println!("{} {}", calc, flood)
}
