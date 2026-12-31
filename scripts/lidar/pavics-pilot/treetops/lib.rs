// Only the Python wrapper calls these entry points. The forest pilot uses
// the same safe detection function directly.
mod peaks;
use std::slice;

fn length(w: usize, h: usize) -> Option<usize> {
    w.checked_mul(h)
        .filter(|&n| w >= 5 && h >= 5 && n <= u32::MAX as usize && n <= isize::MAX as usize / 4)
}

/// # Safety
/// input and mask must point to distinct contiguous arrays of w*h
/// initialized f32 and u8 cells respectively. The mask must be writable.
#[no_mangle]
pub unsafe extern "C" fn tops(
    input: *const f32,
    mask: *mut u8,
    w: usize,
    h: usize,
    minimum: f32,
    variable: bool,
) -> bool {
    let Some(n) = length(w, h) else { return false };
    if input.is_null() || mask.is_null() || !minimum.is_finite() {
        return false;
    }
    peaks::detect(
        slice::from_raw_parts(input, n),
        slice::from_raw_parts_mut(mask, n),
        w,
        minimum,
        variable,
    );
    true
}

// Seeded, height-priority region growing. Each pixel is reached through a
// connected path in the same crown. Decimetre buckets break ties in FIFO
// order. A path cannot regain priority after crossing a low saddle.
fn grow(c: &[f32], seeds: &[u8], labels: &mut [u32], w: usize) {
    let mut queue = vec![Vec::<u32>::new(); 801];
    let mut centres = vec![0usize];
    let level = |z: f32| ((z * 10.).round() as usize).min(800);
    labels.fill(0);
    for (i, &p) in seeds.iter().enumerate() {
        if p == 1 && c[i].is_finite() && c[i] >= 2. {
            labels[i] = centres.len() as u32;
            centres.push(i);
            queue[level(c[i])].push(i as u32);
        }
    }
    for k in (0..queue.len()).rev() {
        let mut head = 0;
        while head < queue[k].len() {
            let i = queue[k][head] as usize;
            head += 1;
            let id = labels[i];
            let seed = centres[id as usize];
            let (x, y) = (i % w, i / w);
            let min = (c[seed] * 0.4).max(2.);
            for row in y.saturating_sub(1)..=(y + 1).min(c.len() / w - 1) {
                for col in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = row * w + col;
                    if labels[j] != 0 || !c[j].is_finite() || c[j] < min {
                        continue;
                    }
                    if col.abs_diff(seed % w).pow(2) + row.abs_diff(seed / w).pow(2) > 144 {
                        continue;
                    }
                    labels[j] = id;
                    queue[k.min(level(c[j]))].push(j as u32);
                }
            }
        }
        queue[k] = Vec::new();
    }
}

/// # Safety
/// The three pointers name disjoint contiguous initialized arrays of w*h
/// elements of the specified types. labels must be writable.
#[no_mangle]
pub unsafe extern "C" fn crowns(
    input: *const f32,
    seeds: *const u8,
    labels: *mut u32,
    w: usize,
    h: usize,
) -> bool {
    let Some(n) = length(w, h) else { return false };
    if input.is_null() || seeds.is_null() || labels.is_null() {
        return false;
    }
    grow(
        slice::from_raw_parts(input, n),
        slice::from_raw_parts(seeds, n),
        slice::from_raw_parts_mut(labels, n),
        w,
    );
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_growth_over_nodata_or_below_base() {
        let mut z = vec![8.; 7 * 13];
        for y in 0..7 {
            z[y * 13 + 5] = f32::NAN;
            z[y * 13 + 9] = 3.;
        }
        let mut seeds = vec![0; z.len()];
        seeds[2] = 1;
        seeds[7] = 1;
        let mut labels = vec![99; z.len()];
        grow(&z, &seeds, &mut labels, 13);
        for row in labels.chunks_exact(13) {
            assert_eq!(row, &[1, 1, 1, 1, 1, 0, 2, 2, 2, 0, 0, 0, 0]);
        }
    }
    #[test]
    fn distance_cap_and_plateau() {
        let z = vec![5.; 40 * 20];
        let mut peaks = vec![0; z.len()];
        peaks::detect(&z, &mut peaks, 40, 5., false);
        assert_eq!(peaks.iter().filter(|&&x| x == 1).count(), 1);
        assert_eq!(peaks[82], 1);
        let mut labels = vec![0; z.len()];
        grow(&z, &peaks, &mut labels, 40);
        assert_eq!((labels[94], labels[95]), (1, 0));
    }
}
