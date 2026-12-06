// Every return's height above the ground TIN and the highest return in each 1 m cell, on the GPU.
//
// The CPU triangulates each 250 m chunk (with its 20 m buffer) as before. Here, in one batch of
// chunks:
//   hist     counts the returns in each cell (cells numbered chunk by chunk);
//   scatter  writes the returns in cell order, once the CPU has turned the counts into starts;
//   heights  runs one thread per triangle: for each cell its box touches, the TIN at the cell
//            centre (the bare earth) and, for each return in the cell that the triangle holds, the
//            return's height, kept with atomicMax (heights are never negative, so their bits sort
//            as integers; 0 means empty, so the stored value is the bits plus one).
// Coordinates are metres from the chunk's top-left corner, rows downwards; z is from a reference
// near the ground, so f32 keeps well under a millimetre.

struct Params {
  n: u32,
  max_h: f32,
  pad0: u32,
  pad1: u32,
}

struct Chunk {
  cw: u32,
  ch: u32,
  base: u32,
  pad: u32,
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
@group(0) @binding(6) var<storage, read> verts: array<vec4<f32>>;
@group(0) @binding(7) var<storage, read> tris: array<vec4<u32>>;
@group(0) @binding(8) var<storage, read_write> bem: array<f32>;
@group(0) @binding(9) var<storage, read_write> chm: array<atomic<u32>>;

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

// barycentric weights of p in (a, b, c), given 1 / det
fn weights(p: vec2<f32>, a: vec4<f32>, b: vec4<f32>, c: vec4<f32>, inv: f32) -> vec3<f32> {
  let w0 = ((b.y - c.y) * (p.x - c.x) + (c.x - b.x) * (p.y - c.y)) * inv;
  let w1 = ((c.y - a.y) * (p.x - c.x) + (a.x - c.x) * (p.y - c.y)) * inv;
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
  let a = verts[tri.x];
  let b = verts[tri.y];
  let c = verts[tri.z];
  let k = chunks[tri.w];
  let det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (det == 0.0) {
    return;
  }
  let inv = 1.0 / det;
  let lo = min(a.xy, min(b.xy, c.xy));
  let hi = max(a.xy, max(b.xy, c.xy));
  let cw = f32(k.cw);
  let chh = f32(k.ch);
  // triangles of the buffer more than a metre outside the chunk hold none of its returns
  if (hi.x < -1.0 || hi.y < -1.0 || lo.x > cw + 1.0 || lo.y > chh + 1.0) {
    return;
  }
  // clamped into the chunk, as a return's cell is
  let c0 = clamp(i32(floor(lo.x)), 0, i32(k.cw) - 1);
  let c1 = clamp(i32(floor(hi.x)), 0, i32(k.cw) - 1);
  let r0 = clamp(i32(floor(lo.y)), 0, i32(k.ch) - 1);
  let r1 = clamp(i32(floor(hi.y)), 0, i32(k.ch) - 1);
  for (var row = r0; row <= r1; row++) {
    for (var col = c0; col <= c1; col++) {
      let cell = k.base + u32(row) * k.cw + u32(col);
      let wc = weights(vec2<f32>(f32(col) + 0.5, f32(row) + 0.5), a, b, c, inv);
      if (min(wc.x, min(wc.y, wc.z)) >= EDGE) {
        bem[cell] = wc.x * a.z + wc.y * b.z + wc.z * c.z;
      }
      let end = starts[cell + 1u];
      for (var j = starts[cell]; j < end; j++) {
        let q = sorted[j];
        let w = weights(q.xy, a, b, c, inv);
        if (min(w.x, min(w.y, w.z)) >= EDGE) {
          let h = q.z - (w.x * a.z + w.y * b.z + w.z * c.z);
          if (h <= P.max_h) {
            // select, not max: max(-0.0, 0.0) may keep the sign bit, which sorts above every height
            atomicMax(&chm[cell], bitcast<u32>(select(h, 0.0, h <= 0.0)) + 1u);
          }
        }
      }
    }
  }
}
