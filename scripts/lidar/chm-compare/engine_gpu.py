"""Canopy height models on a GPU (CuPy), run on a Colab GPU VM by `engines_job.py`.

None of the usual LiDAR libraries (lidR, lasR, PDAL, WhiteboxTools, LAStools) uses a GPU, so this is
PGMaps' own implementation of the same methods, written to be compared with them:

- p2r: highest return per cell (one thread a point, atomic max), at 1 m and 0.5 m.
- p2r with a 0.15 m subcircle: each return also placed at 8 points on a 0.15 m circle (lidR's
  `p2r(subcircle)`).
- tin: Delaunay TIN of first returns, rasterised at cell centres (lidR's `dsmtin`).
- pit-free: TINs of first returns above 0, 2, 5, 10, 15, 20, 25, 30 m, triangles with an edge over
  1.5 m dropped above 0 m, the maximum of the layers (Khosravipour et al. 2014, lidR's `pitfree`).

Triangulation has no GPU library to call, so Delaunay runs on the CPU (SciPy's Qhull) in 250 m
chunks with a 20 m buffer, as lidR's catalogue does; the GPU rasterises the triangles. Heights are
above a ground TIN rasterised at 0.25 m and read bilinearly at each return (lidR interpolates the TIN
at the return itself: the difference is a few centimetres on sloping ground). The timings keep the
CPU and GPU parts apart.

    python engine_gpu.py <laz> <out dir> <x0> <y0> <x1> <y1>
"""

import json
import sys
import time
from pathlib import Path

import cupy as cp
import laspy
import numpy as np
import rasterio
from rasterio.transform import from_origin
from scipy.spatial import Delaunay

THRESHOLDS = [0, 2, 5, 10, 15, 20, 25, 30]
MAX_EDGE = 1.5
SUBCIRCLE = 0.15
CHUNK = 250.0
BUFFER = 20.0
MAX_HEIGHT = 80.0

KERNELS = cp.RawModule(
    code=r"""
extern "C" {
__global__ void point_max(const float* x, const float* y, const float* z, long n,
                          float res, int w, int h, int* out) {
    long i = blockIdx.x * (long)blockDim.x + threadIdx.x;
    if (i >= n) return;
    int c = (int)floorf(x[i] / res), r = (int)floorf(-y[i] / res);
    if (c < 0 || r < 0 || c >= w || r >= h) return;
    atomicMax(&out[(long)r * w + c], __float_as_int(fmaxf(z[i], 0.f)));
}

// One thread a triangle: every cell centre inside it takes the plane's value. mode 0 writes
// (a ground TIN: one triangle a cell), mode 1 keeps the maximum (a surface layer). Cells outside
// [c_lo, c_hi) x [r_lo, r_hi) are another chunk's.
__global__ void triangles(const float* x, const float* y, const float* z, const int* tri, long nt,
                          float res, int w, float max_edge, int c_lo, int c_hi, int r_lo, int r_hi,
                          int mode, float* outf, int* outi) {
    long t = blockIdx.x * (long)blockDim.x + threadIdx.x;
    if (t >= nt) return;
    int a = tri[3 * t], b = tri[3 * t + 1], c = tri[3 * t + 2];
    float ax = x[a], ay = y[a], bx = x[b], by = y[b], cx = x[c], cy = y[c];
    if (max_edge > 0.f) {
        float e = max_edge * max_edge;
        if ((ax-bx)*(ax-bx)+(ay-by)*(ay-by) > e || (bx-cx)*(bx-cx)+(by-cy)*(by-cy) > e ||
            (cx-ax)*(cx-ax)+(cy-ay)*(cy-ay) > e) return;
    }
    float det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (det == 0.f) return;
    int c0 = max(c_lo, (int)ceilf(fminf(ax, fminf(bx, cx)) / res - 0.5f));
    int c1 = min(c_hi - 1, (int)floorf(fmaxf(ax, fmaxf(bx, cx)) / res - 0.5f));
    int r0 = max(r_lo, (int)ceilf(-fmaxf(ay, fmaxf(by, cy)) / res - 0.5f));
    int r1 = min(r_hi - 1, (int)floorf(-fminf(ay, fminf(by, cy)) / res - 0.5f));
    for (int r = r0; r <= r1; r++) {
        float py = -(r + 0.5f) * res;
        for (int col = c0; col <= c1; col++) {
            float px = (col + 0.5f) * res;
            float l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det;
            float l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det;
            float l3 = 1.f - l1 - l2;
            if (l1 < -1e-6f || l2 < -1e-6f || l3 < -1e-6f) continue;
            float v = l1 * z[a] + l2 * z[b] + l3 * z[c];
            long k = (long)r * w + col;
            if (mode == 0) outf[k] = v;
            else atomicMax(&outi[k], __float_as_int(fmaxf(v, 0.f)));
        }
    }
}

// Height above a ground grid by bilinear reading at each return.
__global__ void above_ground(const float* x, const float* y, float* z, long n, const float* dtm,
                             float res, int w, int h) {
    long i = blockIdx.x * (long)blockDim.x + threadIdx.x;
    if (i >= n) return;
    float fc = x[i] / res - 0.5f, fr = -y[i] / res - 0.5f;
    int c = (int)floorf(fc), r = (int)floorf(fr);
    c = max(0, min(w - 2, c)); r = max(0, min(h - 2, r));
    float dc = fminf(fmaxf(fc - c, 0.f), 1.f), dr = fminf(fmaxf(fr - r, 0.f), 1.f);
    float g00 = dtm[(long)r*w+c], g01 = dtm[(long)r*w+c+1], g10 = dtm[(long)(r+1)*w+c], g11 = dtm[(long)(r+1)*w+c+1];
    float g = (1-dr)*((1-dc)*g00 + dc*g01) + dr*((1-dc)*g10 + dc*g11);
    z[i] = isnan(g) ? nanf("") : z[i] - g;
}
}
"""
)
POINT_MAX = KERNELS.get_function("point_max")
TRIANGLES = KERNELS.get_function("triangles")
ABOVE_GROUND = KERNELS.get_function("above_ground")
EMPTY = np.int32(-1)  # below every non-negative float's bits
BLOCK = 256


def grid_of(res, x0, y0, x1, y1):
    return int(round((x1 - x0) / res)), int(round((y1 - y0) / res))


def launch(fn, n, args):
    fn(((int(n) + BLOCK - 1) // BLOCK,), (BLOCK,), args)


def as_heights(bits: cp.ndarray) -> np.ndarray:
    out = bits.view(cp.float32).copy()
    out[bits == EMPTY] = cp.nan
    return cp.asnumpy(out)


def point_max(x, y, z, res, w, h) -> np.ndarray:
    out = cp.full(h * w, EMPTY, dtype=cp.int32)
    launch(POINT_MAX, x.size, (x, y, z, np.int64(x.size), np.float32(res), np.int32(w), np.int32(h), out))
    return as_heights(out).reshape(h, w)


def chunked_tin(xs, ys, zs, res, w, h, mode, max_edge, timings, key, triangulate="cpu"):
    """Delaunay per chunk, on the CPU (SciPy's Qhull) or the GPU (`cupyx.scipy.spatial.Delaunay`),
    rasterised on the GPU into the chunk's own cells."""
    outf = cp.full(h * w, cp.nan, dtype=cp.float32) if mode == 0 else cp.zeros(1, dtype=cp.float32)
    outi = cp.full(h * w, EMPTY, dtype=cp.int32) if mode == 1 else cp.zeros(1, dtype=cp.int32)
    width_m, height_m = w * res, h * res
    cpu = gpu = 0.0
    fallbacks = chunks = 0
    for cx0 in np.arange(0, width_m, CHUNK):
        for cy0 in np.arange(0, height_m, CHUNK):
            # local frame: x east from the grid's left edge, y north and negative below its top edge
            inside = (
                (xs >= cx0 - BUFFER)
                & (xs < cx0 + CHUNK + BUFFER)
                & (-ys >= cy0 - BUFFER)
                & (-ys < cy0 + CHUNK + BUFFER)
            )
            if inside.sum() < 3:
                continue
            t0 = time.time()
            chunks += 1
            px, py, pz = xs[inside], ys[inside], zs[inside]
            on_gpu = triangulate == "gpu"
            if on_gpu:
                from cupyx.scipy.spatial import Delaunay as GpuDelaunay

                try:
                    dt = GpuDelaunay(cp.asarray(np.column_stack([px, py]).astype(np.float64))).simplices.astype(cp.int32)
                    cp.cuda.Device().synchronize()
                    ntri = int(dt.shape[0])
                except ValueError:
                    # CuPy refuses a chunk whose extreme points are close to collinear (a strip at
                    # the survey's edge); SciPy triangulates it, and the fallback is counted
                    on_gpu = False
                    fallbacks += 1
            if not on_gpu:
                tri = Delaunay(np.column_stack([px, py])).simplices.astype(np.int32)
                ntri = tri.shape[0]
            cpu += time.time() - t0
            t0 = time.time()
            c_lo, r_lo = int(cx0 / res), int(cy0 / res)
            c_hi, r_hi = min(w, int((cx0 + CHUNK) / res)), min(h, int((cy0 + CHUNK) / res))
            dx, dy, dz = cp.asarray(px), cp.asarray(py), cp.asarray(pz)
            if not on_gpu:
                dt = cp.asarray(tri)
            launch(
                TRIANGLES,
                ntri,
                (dx, dy, dz, dt, np.int64(ntri), np.float32(res), np.int32(w), np.float32(max_edge),
                 np.int32(c_lo), np.int32(c_hi), np.int32(r_lo), np.int32(r_hi), np.int32(mode), outf, outi),
            )
            cp.cuda.Device().synchronize()
            gpu += time.time() - t0
    timings[f"{key}_{'gpu' if triangulate == 'gpu' else 'cpu'}_delaunay"] = round(cpu, 2)
    timings[f"{key}_gpu_raster"] = round(gpu, 2)
    if triangulate == "gpu":
        timings[f"{key}_chunks_on_cpu_of"] = [fallbacks, chunks]
    if mode == 0:
        return cp.asnumpy(outf).reshape(h, w)
    return as_heights(outi).reshape(h, w)


def write(path: Path, data: np.ndarray, res, x0, y1, crs):
    with rasterio.open(
        path, "w", driver="GTiff", width=data.shape[1], height=data.shape[0], count=1, dtype="float32",
        crs=crs, transform=from_origin(x0, y1, res, res), nodata=np.nan, compress="deflate", predictor=3, tiled=True,
    ) as dst:
        dst.write(data.astype(np.float32), 1)


def main(laz: str, out: Path, x0: float, y0: float, x1: float, y1: float):
    out.mkdir(parents=True, exist_ok=True)
    t = {}
    start = time.time()
    t0 = time.time()
    # read in chunks into float32 local coordinates: a whole LidarBC tile as laspy records and
    # float64 coordinates would not fit a 12 GB VM, and float32 holds UTM northings only to ~0.5 m
    with laspy.open(laz) as reader:
        crs = reader.header.parse_crs()
        n = reader.header.point_count
        xs, ys, zs = (np.empty(n, np.float32) for _ in range(3))
        first, ground = np.empty(n, bool), np.empty(n, bool)
        i = 0
        for pts in reader.chunk_iterator(5_000_000):
            cls = np.asarray(pts.classification)
            keep = (cls != 7) & (cls != 18) & ~np.asarray(pts.withheld, dtype=bool)
            k = int(keep.sum())
            xs[i : i + k] = np.asarray(pts.x)[keep] - x0
            ys[i : i + k] = np.asarray(pts.y)[keep] - y1
            zs[i : i + k] = np.asarray(pts.z)[keep]
            first[i : i + k] = (np.asarray(pts.return_number) == 1)[keep]
            ground[i : i + k] = (cls == 2)[keep]
            i += k
    xs, ys, zs, first, ground = xs[:i], ys[:i], zs[:i], first[:i], ground[:i]
    t["read"] = round(time.time() - t0, 2)

    # ground TIN at 0.25 m, heights above it at each return
    gres = 0.25
    gw, gh = grid_of(gres, x0, y0, x1, y1)
    dtm = chunked_tin(xs[ground], ys[ground], zs[ground], gres, gw, gh, 0, 0.0, t, "ground")
    t0 = time.time()
    dx, dy, dz = cp.asarray(xs), cp.asarray(ys), cp.asarray(zs)
    launch(ABOVE_GROUND, xs.size, (dx, dy, dz, np.int64(xs.size), cp.asarray(dtm), np.float32(gres), np.int32(gw), np.int32(gh)))
    ok = ~cp.isnan(dz) & (dz <= MAX_HEIGHT)
    dx, dy, dz = dx[ok], dy[ok], dz[ok]
    keep_first = cp.asarray(first)[ok]
    cp.cuda.Device().synchronize()
    t["normalise_gpu"] = round(time.time() - t0, 2)

    products = {}
    t0 = time.time()
    for res in (1.0, 0.5):
        w, h = grid_of(res, x0, y0, x1, y1)
        products[f"p2r_{'1m' if res == 1 else '050'}"] = (point_max(dx, dy, dz, res, w, h), res)
    cp.cuda.Device().synchronize()
    t["p2r_gpu"] = round(time.time() - t0, 2)

    t0 = time.time()
    w, h = grid_of(0.5, x0, y0, x1, y1)
    angles = np.linspace(0, 2 * np.pi, 8, endpoint=False)
    bits = cp.full(h * w, EMPTY, dtype=cp.int32)
    offsets = [(0.0, 0.0)] + [(SUBCIRCLE * np.cos(a), SUBCIRCLE * np.sin(a)) for a in angles]
    for ox, oy in offsets:  # one pass an offset, so the GPU never holds nine copies of the cloud
        launch(POINT_MAX, dx.size, (dx + np.float32(ox), dy + np.float32(oy), dz, np.int64(dx.size),
                                    np.float32(0.5), np.int32(w), np.int32(h), bits))
    products["p2r_050_sub"] = (as_heights(bits).reshape(h, w), 0.5)
    del bits
    cp.cuda.Device().synchronize()
    t["p2r_050_sub_gpu"] = round(time.time() - t0, 2)

    fx, fy, fz = (cp.asnumpy(a[keep_first]) for a in (dx, dy, dz))
    del dx, dy, dz
    cp.get_default_memory_pool().free_all_blocks()
    products["tin_050"] = (chunked_tin(fx, fy, fz, 0.5, w, h, 1, 0.0, t, "tin_050"), 0.5)
    layers = []
    for threshold in THRESHOLDS:
        above = fz >= threshold
        if above.sum() < 3:
            continue
        layers.append(
            chunked_tin(fx[above], fy[above], fz[above], 0.5, w, h, 1, 0.0 if threshold == 0 else MAX_EDGE, t, f"pitfree_{threshold:02d}")
        )
    products["pitfree_050"] = (np.fmax.reduce(layers), 0.5)
    t["pitfree_050_cpu_delaunay"] = round(sum(v for k, v in t.items() if k.startswith("pitfree_") and k.endswith("_cpu_delaunay")), 2)
    t["pitfree_050_gpu_raster"] = round(sum(v for k, v in t.items() if k.startswith("pitfree_") and k.endswith("_gpu_raster")), 2)

    for name, (data, res) in products.items():
        write(out / f"gpu_{name}.tif", data, res, x0, y1, crs)
    t["total"] = round(time.time() - start, 2)
    info = {
        "engine": "gpu",
        "cupy": cp.__version__,
        "device": cp.cuda.runtime.getDeviceProperties(0)["name"].decode(),
        "points": int(i),
        "timings_s": t,
    }
    (out / "gpu.json").write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


if __name__ == "__main__":
    a = sys.argv
    main(a[1], Path(a[2]), *map(float, a[3:7]))
