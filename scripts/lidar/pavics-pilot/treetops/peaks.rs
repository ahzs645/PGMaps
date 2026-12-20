// Independent implementation of height maxima in a circular window.
// Inputs are 1 m canopy heights. An incomplete disk always produces code 2.
// See https://r-lidar.github.io/lidRbook/itd.html for the method.
#[inline(always)]
fn higher(a: f32, b: f32) -> f32 {
    if a > b {
        a
    } else {
        b
    }
}

pub fn detect(c: &[f32], out: &mut [u8], w: usize, min_m: f32, variable: bool) {
    assert!(w >= 5 && c.len() / w >= 5 && c.len() % w == 0 && out.len() == c.len());
    assert!(min_m.is_finite());
    if variable {
        adaptive(c, out, w, min_m)
    } else {
        fixed(c, out, w, min_m)
    }
    // Every adjacent provisional maximum must have equal height. Keep
    // exactly its first row-major pixel even across long, winding plateaus.
    let mut stack = Vec::new();
    for seed in 0..out.len() {
        if out[seed] != 3 {
            continue;
        }
        out[seed] = 1;
        stack.push(seed);
        while let Some(i) = stack.pop() {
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
                if out[j] == 3 {
                    out[j] = 0;
                    stack.push(j);
                }
            }
        }
    }
}
fn fixed(c: &[f32], out: &mut [u8], w: usize, min_m: f32) {
    let h = c.len() / w;
    out.fill(2);
    // Maximum of every 3-pixel horizontal neighbourhood in the last five
    // rows. Infinity propagates a missing observation through the whole disk.
    let mut rows = vec![0f32; 5 * w];
    let mut line = vec![0f32; w];
    for r in 0..h {
        let a = &c[r * w..(r + 1) * w];
        for (v, &z) in line.iter_mut().zip(a) {
            *v = if z.is_finite() { z } else { f32::INFINITY };
        }
        let v = &mut rows[(r % 5) * w..(r % 5 + 1) * w];
        for i in 1..w - 1 {
            v[i] = higher(line[i], higher(line[i - 1], line[i + 1]));
        }
        if r < 4 {
            continue;
        }
        let take = |j: usize| &rows[(j % 5) * w..(j % 5 + 1) * w];
        let (u, a, b, d, f) = (take(r - 4), take(r - 3), take(r - 2), take(r - 1), take(r));
        let centre = &c[(r - 2) * w..(r - 1) * w];
        let dst = &mut out[(r - 2) * w..(r - 1) * w];
        // Overlapping triples span 3,5,5,5,3 cells in the five rows.
        for x in 2..w - 2 {
            let m = higher(higher(u[x], f[x]), higher(a[x - 1], a[x + 1]));
            let q = higher(higher(b[x - 1], b[x + 1]), higher(d[x - 1], d[x + 1]));
            let top = higher(m, q);
            dst[x] = if top == f32::INFINITY {
                2
            } else {
                3 * (((centre[x] >= min_m) & (top == centre[x])) as u8)
            };
        }
    }
}

// Pad the entire support with infinity so a short tree can still be
// scored within two pixels of an edge. Select one of three disk maxima
// by centre height. All three reuse the same seven rows of triples.
fn adaptive(c: &[f32], out: &mut [u8], w: usize, min_m: f32) {
    let h = c.len() / w;
    let stride = w + 6;
    let mut rows = vec![f32::INFINITY; 7 * stride];
    let mut line = vec![f32::INFINITY; stride];
    for r in 0..h + 6 {
        if (3..h + 3).contains(&r) {
            let src = &c[(r - 3) * w..(r - 2) * w];
            for (dst, &z) in line[3..w + 3].iter_mut().zip(src) {
                *dst = if z.is_finite() { z } else { f32::INFINITY };
            }
        } else {
            line.fill(f32::INFINITY);
        }
        let v = &mut rows[(r % 7) * stride..(r % 7 + 1) * stride];
        for i in 1..stride - 1 {
            v[i] = higher(line[i], higher(line[i - 1], line[i + 1]));
        }
        if r < 6 {
            continue;
        }
        let take = |k: usize| &rows[((r - k) % 7) * stride..((r - k) % 7 + 1) * stride];
        let (a, b, d, e, f, g, h) = (
            take(6),
            take(5),
            take(4),
            take(3),
            take(2),
            take(1),
            take(0),
        );
        let src = &c[(r - 6) * w..(r - 5) * w];
        let dst = &mut out[(r - 6) * w..(r - 5) * w];
        for x in 0..w {
            let i = x + 3;
            let central = |j: usize| higher(d[j], higher(e[j], f[j]));
            let small = central(i);
            let medium = higher(higher(central(i - 1), central(i + 1)), higher(b[i], g[i]));
            let wide = higher(small, higher(central(i - 2), central(i + 2)));
            let sides = higher(higher(b[i - 1], b[i + 1]), higher(g[i - 1], g[i + 1]));
            let large = higher(wide, higher(sides, higher(a[i], h[i])));
            let z = src[x];
            let top = if z < 10. {
                small
            } else if z < 20. {
                medium
            } else {
                large
            };
            dst[x] = if top == f32::INFINITY {
                2
            } else {
                3 * (((z >= min_m) & (z == top)) as u8)
            };
        }
    }
}
