//! Pack standard LAS 1.4 point formats 6–10 for the GPU surface benchmark.
use std::slice;

/// # Safety
/// The caller supplies count contiguous records, three scales and three offsets
/// (f64), and four disjoint, writable arrays with capacity for count points.
/// No input may alias an output. The Python wrapper owns all buffers for the call.
#[no_mangle]
pub unsafe extern "C" fn pack_las14(
    data: *const u8,
    count: usize,
    stride: usize,
    scales: *const f64,
    offsets: *const f64,
    left: f64,
    top: f64,
    xs: *mut f32,
    ys: *mut f32,
    zs: *mut f32,
    ground: *mut u8,
) -> usize {
    if stride < 30 || count > isize::MAX as usize / stride {
        return usize::MAX;
    }
    let bytes = slice::from_raw_parts(data, count * stride);
    let s = slice::from_raw_parts(scales, 3);
    let o = slice::from_raw_parts(offsets, 3);
    let x = slice::from_raw_parts_mut(xs, count);
    let y = slice::from_raw_parts_mut(ys, count);
    let z = slice::from_raw_parts_mut(zs, count);
    let g = slice::from_raw_parts_mut(ground, count);
    let mut j = 0;
    for p in bytes.chunks_exact(stride) {
        let class = p[16];
        if class == 7 || class == 18 || p[15] & 4 != 0 {
            continue;
        }
        let coord = |i| {
            let k = i * 4usize;
            let v = i32::from_le_bytes([p[k], p[k + 1], p[k + 2], p[k + 3]]);
            f64::from(v) * s[i] + o[i]
        };
        // Match laspy's operation order before the cast to local float32.
        x[j] = (coord(0) - left) as f32;
        y[j] = (coord(1) - top) as f32;
        z[j] = coord(2) as f32;
        g[j] = u8::from(class == 2);
        j += 1;
    }
    j
}
