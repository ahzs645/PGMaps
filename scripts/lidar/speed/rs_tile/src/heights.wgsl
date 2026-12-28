// Every return's height above the ground TIN and the highest return in each 1 m cell, on the GPU.
//
// The CPU triangulates each 250 m chunk (with its 20 m buffer) as before. Here, in one batch of
// chunks, all in one submission:
//   hist     counts the returns in each cell (cells numbered chunk by chunk);
//   scan_local, scan_sums, scan_add
//            turn the counts into each cell's first place (an exclusive prefix sum: each workgroup's
//            256 cells, then the workgroups' totals in one workgroup, then each total added back);
//   scatter  writes the returns in cell order;
//   heights  runs one thread per triangle: for each cell its box touches, the TIN at the cell
//            centre (the bare earth) and, for each return in the cell that the triangle holds, the
//            return's height, kept with atomicMax (heights are never negative, so their bits sort
//            as integers; 0 means empty, so the stored value is the bits plus one).
// Coordinates are metres from the chunk's top-left corner, rows downwards, each kept as a whole metre
// and an f32 fraction: a vertex its whole metres packed in w (x and y, 16 bits each, offset by 32768),
// a return its fraction within its cell. A triangle is tested relative to its corner c, where whole
// metres subtract exactly, so a position is good to about 1e-7 m wherever the triangle lies in its
// chunk. With plain f32 chunk metres (about 1.5e-5 m at 250 m) a sliver of ground a few millimetres
// wide on a near-vertical step put a return's ground 0.15 m off (093b097, one cell in 2.3 million).
// z is from a reference near the ground, so f32 keeps well under a millimetre.

struct Params {
  n: u32,
  max_h: f32,
  // the prefix sum's number of 256-cell blocks
  blocks: u32,
  pad: u32,
}

// a chunk in its batch: its size, its first cell and its first vertex (triangles index the chunk's own)
struct Chunk {
  cw: u32,
  ch: u32,
  base: u32,
  vbase: u32,
}

struct Ret {
  x: f32,
  y: f32,
  z: f32,
  cell: u32,
}

@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> chunks: array<Chunk>;
@group(0) @binding(2) var<storage, read> rets: array<Ret>;
@group(0) @binding(3) var<storage, read_write> sorted: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read> starts: array<u32>;
@group(0) @binding(6) var<storage, read> verts: array<vec4<u32>>;
@group(0) @binding(7) var<storage, read> tris: array<vec4<u32>>;
@group(0) @binding(8) var<storage, read_write> bem: array<f32>;
@group(0) @binding(9) var<storage, read_write> chm: array<atomic<u32>>;
@group(0) @binding(10) var<storage, read_write> starts_w: array<u32>;
@group(0) @binding(11) var<storage, read_write> sums: array<u32>;

var<workgroup> sh: array<u32, 256>;
var<workgroup> carry: u32;

// more than 65,535 workgroups go in a second dimension
fn item(gid: vec3<u32>, nwg: vec3<u32>) -> u32 {
  return gid.x + gid.y * nwg.x * 64u;
}

@compute @workgroup_size(64)
fn hist(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) nwg: vec3<u32>) {
  let i = item(gid, nwg);
  if (i >= P.n) {
    return;
  }
  atomicAdd(&counts[rets[i].cell], 1u);
}

// an inclusive scan of sh, in place; every invocation of the workgroup calls it
fn scan_shared(lid: u32) {
  for (var o = 1u; o < 256u; o = o * 2u) {
    var add = 0u;
    if (lid >= o) {
      add = sh[lid - o];
    }
    workgroupBarrier();
    sh[lid] = sh[lid] + add;
    workgroupBarrier();
  }
}

// each block of 256 counts: its exclusive prefix sum, and its total
@compute @workgroup_size(256)
fn scan_local(@builtin(workgroup_id) wid: vec3<u32>, @builtin(num_workgroups) nwg: vec3<u32>, @builtin(local_invocation_index) lid: u32) {
  let wg = wid.x + wid.y * nwg.x;
  if (wg >= P.blocks) {
    return;
  }
  let i = wg * 256u + lid;
  var v = 0u;
  if (i < P.n) {
    v = atomicLoad(&counts[i]);
  }
  sh[lid] = v;
  workgroupBarrier();
  scan_shared(lid);
  if (i < P.n) {
    starts_w[i] = sh[lid] - v;
  }
  if (lid == 255u) {
    sums[wg] = sh[255];
  }
}

// the blocks' totals, made exclusive in place, by one workgroup 256 at a time
@compute @workgroup_size(256)
fn scan_sums(@builtin(local_invocation_index) lid: u32) {
  let rounds = (P.blocks + 255u) / 256u;
  for (var rd = 0u; rd < rounds; rd++) {
    let i = rd * 256u + lid;
    var v = 0u;
    if (i < P.blocks) {
      v = sums[i];
    }
    sh[lid] = v;
    workgroupBarrier();
    scan_shared(lid);
    let c = carry;
    if (i < P.blocks) {
      sums[i] = c + sh[lid] - v;
    }
    workgroupBarrier();
    if (lid == 255u) {
      carry = c + sh[255];
    }
    workgroupBarrier();
  }
}

@compute @workgroup_size(256)
fn scan_add(@builtin(workgroup_id) wid: vec3<u32>, @builtin(num_workgroups) nwg: vec3<u32>, @builtin(local_invocation_index) lid: u32) {
  let wg = wid.x + wid.y * nwg.x;
  if (wg >= P.blocks) {
    return;
  }
  let i = wg * 256u + lid;
  if (i < P.n) {
    starts_w[i] = starts_w[i] + sums[wg];
  }
}

@compute @workgroup_size(64)
fn scatter(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) nwg: vec3<u32>) {
  let i = item(gid, nwg);
  if (i >= P.n) {
    return;
  }
  let r = rets[i];
  let at = atomicAdd(&counts[r.cell], 1u);
  sorted[at] = vec4<f32>(r.x, r.y, r.z, 0.0);
}

// a vertex's whole metres
fn whole(v: vec4<u32>) -> vec2<i32> {
  return vec2<i32>(i32(v.w & 0xffffu) - 32768, i32(v.w >> 16u) - 32768);
}

// barycentric weights of p in (a, b, c), all relative to c (so c is the origin), given 1 / det
fn weights(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>, inv: f32) -> vec3<f32> {
  let w0 = (b.y * p.x - b.x * p.y) * inv;
  let w1 = (a.x * p.y - a.y * p.x) * inv;
  return vec3<f32>(w0, w1, 1.0 - w0 - w1);
}

const EDGE: f32 = -1e-6;

@compute @workgroup_size(64)
fn heights(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(num_workgroups) nwg: vec3<u32>) {
  let t = item(gid, nwg);
  if (t >= P.n) {
    return;
  }
  let tri = tris[t];
  let k = chunks[tri.w];
  let va = verts[k.vbase + tri.x];
  let vb = verts[k.vbase + tri.y];
  let vc = verts[k.vbase + tri.z];
  let ia = whole(va);
  let ib = whole(vb);
  let ic = whole(vc);
  let fa = bitcast<vec3<f32>>(va.xyz);
  let fb = bitcast<vec3<f32>>(vb.xyz);
  let fc = bitcast<vec3<f32>>(vc.xyz);
  let a = vec2<f32>(ia - ic) + (fa.xy - fc.xy);
  let b = vec2<f32>(ib - ic) + (fb.xy - fc.xy);
  let det = b.y * a.x - b.x * a.y;
  if (det == 0.0) {
    return;
  }
  let inv = 1.0 / det;
  let lo = min(ia, min(ib, ic));
  let hi = max(ia, max(ib, ic));
  let cw = i32(k.cw);
  let chh = i32(k.ch);
  // triangles of the buffer more than a metre outside the chunk hold none of its returns
  if (hi.x < -1 || hi.y < -1 || lo.x > cw + 1 || lo.y > chh + 1) {
    return;
  }
  // clamped into the chunk, as a return's cell is
  let c0 = clamp(lo.x, 0, cw - 1);
  let c1 = clamp(hi.x, 0, cw - 1);
  let r0 = clamp(lo.y, 0, chh - 1);
  let r1 = clamp(hi.y, 0, chh - 1);
  for (var row = r0; row <= r1; row++) {
    for (var col = c0; col <= c1; col++) {
      let cell = k.base + u32(row) * k.cw + u32(col);
      // the cell's corner relative to c
      let corner = vec2<f32>(vec2<i32>(col, row) - ic) - fc.xy;
      let wc = weights(corner + vec2<f32>(0.5, 0.5), a, b, inv);
      if (min(wc.x, min(wc.y, wc.z)) >= EDGE) {
        bem[cell] = wc.x * fa.z + wc.y * fb.z + wc.z * fc.z;
      }
      let end = starts[cell + 1u];
      for (var j = starts[cell]; j < end; j++) {
        let q = sorted[j];
        let w = weights(corner + q.xy, a, b, inv);
        if (min(w.x, min(w.y, w.z)) >= EDGE) {
          let h = q.z - (w.x * fa.z + w.y * fb.z + w.z * fc.z);
          if (h <= P.max_h) {
            // select, not max: max(-0.0, 0.0) may keep the sign bit, which sorts above every height
            atomicMax(&chm[cell], bitcast<u32>(select(h, 0.0, h <= 0.0)) + 1u);
          }
        }
      }
    }
  }
}
