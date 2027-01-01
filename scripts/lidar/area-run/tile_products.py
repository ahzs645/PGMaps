"""One LidarBC tile to FAIB's per-tile rasters on a GPU: the 1 m CHM, the 1 m bare earth and its slope.

    python tile_products.py <laz> <out dir> <name> [<neighbour border>.npz ...]

- **CHM** (`<name>_chm_1m.tif`): FAIB's p2r (Provincial Lidar Forest Information Product
  Specifications v4.0, §5): noise (7, 18) and withheld returns dropped, heights above a TIN of the
  ground returns (class 2), above 80 m dropped, the highest return per 1 m cell, below 0 clamped to 0.
  The same method and kernels as `../chm-compare/p2r_matched.py`, the timed GPU lane.
- **Bare earth** (`<name>_bem_1m.tif`): the same ground TIN read at each 1 m cell centre, FAIB's BEM
  (band 1). One triangulation feeds both: rasterised at 0.25 m for the heights and at 1 m for the BEM.
- **Edges**: the TIN also takes the neighbouring tiles' ground returns within 20 m (`edges.py`, saved by
  `area_job.py`), so two tiles agree along the edge they share. Without the borders the outermost
  metres are the tile's own guess and the joined DEM steps there: `<name>.json` says which were used.
- **Slope** (`<name>_slope_pct_1m.tif`): Horn's 3x3 method on the BEM, in percent. The outermost
  cells of a tile take a one-sided slope; `mosaic.py` takes the area's slope from the joined DEM.

Grids are the tile's own CRS, on whole metres (x0 = floor of the header's minimum, y1 = ceil of its
maximum), so tiles of one survey line up for a mosaic. Heights are rounded to the centimetre.
Coordinates are held as float32 offsets from that corner: a whole tile as laspy records and float64
coordinates would not fit a 12 GB VM.
"""

import json
import math
import sys
import time
from pathlib import Path

import cupy as cp
import laspy
import numpy as np
import rasterio
from rasterio.transform import from_origin
from scipy.spatial import Delaunay

sys.path.insert(0, str(Path(__file__).resolve().parent))
import edges  # noqa: E402
from engine_gpu import ABOVE_GROUND, BUFFER, CHUNK, MAX_HEIGHT, TRIANGLES, grid_of, launch, point_max  # noqa: E402

GROUND_RES = 0.25
assert edges.BORDER_M == BUFFER  # a border as wide as the TIN's own chunk buffer


def read_points(laz: str):
    try:
        backend = laspy.LazBackend.LazrsParallel  # decompresses chunks on every CPU
        reader = laspy.open(laz, laz_backend=backend)
    except Exception:  # noqa: BLE001 - fall back to the default backend
        reader = laspy.open(laz)
    with reader:
        h = reader.header
        crs = h.parse_crs()
        x0, y0 = math.floor(h.mins[0]), math.floor(h.mins[1])
        x1, y1 = math.ceil(h.maxs[0]), math.ceil(h.maxs[1])
        n = h.point_count
        xs, ys, zs = (np.empty(n, np.float32) for _ in range(3))
        ground = np.empty(n, bool)
        i = 0
        for pts in reader.chunk_iterator(10_000_000):
            cls = np.asarray(pts.classification)
            keep = (cls != 7) & (cls != 18) & ~np.asarray(pts.withheld, dtype=bool)
            k = int(keep.sum())
            xs[i : i + k] = np.asarray(pts.x)[keep] - x0
            ys[i : i + k] = np.asarray(pts.y)[keep] - y1
            zs[i : i + k] = np.asarray(pts.z)[keep]
            ground[i : i + k] = (cls == 2)[keep]
            i += k
    return crs, (x0, y0, x1, y1), xs[:i], ys[:i], zs[:i], ground[:i], n


def ground_tin(gx, gy, gz, box, t):
    """One Delaunay a 250 m chunk (20 m buffer) of the ground returns, on the GPU with SciPy where
    CuPy refuses a chunk, rasterised at 0.25 m and at 1 m from the same triangles."""
    x0, y0, x1, y1 = box
    grids = {}
    for res in (GROUND_RES, 1.0):
        w, h = grid_of(res, x0, y0, x1, y1)
        grids[res] = (w, h, cp.full(h * w, cp.nan, dtype=cp.float32))
    dummy = cp.zeros(1, dtype=cp.int32)
    tri_s = raster_s = 0.0
    chunks = fallbacks = 0
    from cupyx.scipy.spatial import Delaunay as GpuDelaunay

    for cx0 in np.arange(0, x1 - x0, CHUNK):
        for cy0 in np.arange(0, y1 - y0, CHUNK):
            inside = (gx >= cx0 - BUFFER) & (gx < cx0 + CHUNK + BUFFER) & (-gy >= cy0 - BUFFER) & (-gy < cy0 + CHUNK + BUFFER)
            if inside.sum() < 3:
                continue
            chunks += 1
            t0 = time.time()
            px, py, pz = gx[inside], gy[inside], gz[inside]
            try:
                tri = GpuDelaunay(cp.asarray(np.column_stack([px, py]).astype(np.float64))).simplices.astype(cp.int32)
                cp.cuda.Device().synchronize()
            except ValueError:  # near-collinear chunk at the survey's edge
                fallbacks += 1
                tri = cp.asarray(Delaunay(np.column_stack([px, py])).simplices.astype(np.int32))
            tri_s += time.time() - t0
            t0 = time.time()
            nt = int(tri.shape[0])
            dx, dy, dz = cp.asarray(px), cp.asarray(py), cp.asarray(pz)
            for res, (w, h, out) in grids.items():
                c_lo, r_lo = int(cx0 / res), int(cy0 / res)
                c_hi, r_hi = min(w, int((cx0 + CHUNK) / res)), min(h, int((cy0 + CHUNK) / res))
                launch(TRIANGLES, nt, (dx, dy, dz, tri, np.int64(nt), np.float32(res), np.int32(w), np.float32(0.0),
                                       np.int32(c_lo), np.int32(c_hi), np.int32(r_lo), np.int32(r_hi), np.int32(0), out, dummy))
            cp.cuda.Device().synchronize()
            raster_s += time.time() - t0
    t["ground_delaunay"] = round(tri_s, 2)
    t["ground_raster"] = round(raster_s, 2)
    t["ground_chunks_on_cpu_of"] = [fallbacks, chunks]
    return {res: (w, h, out) for res, (w, h, out) in grids.items()}


def horn_slope_percent(dem: cp.ndarray, res: float) -> cp.ndarray:
    """Horn (1981), as gdaldem. A tile's outermost cells repeat their edge (a one-sided slope), and a
    cell is NaN where any of its nine cells is missing."""
    z = cp.pad(dem, 1, mode="edge")
    a, b, c = z[:-2, :-2], z[:-2, 1:-1], z[:-2, 2:]
    d, f = z[1:-1, :-2], z[1:-1, 2:]
    g, h, i = z[2:, :-2], z[2:, 1:-1], z[2:, 2:]
    dzdx = ((c + 2 * f + i) - (a + 2 * d + g)) / (8 * res)
    dzdy = ((g + 2 * h + i) - (a + 2 * b + c)) / (8 * res)
    return cp.sqrt(dzdx * dzdx + dzdy * dzdy) * 100


def write(path: Path, data: np.ndarray, x0, y1, crs):
    with rasterio.open(
        path, "w", driver="COG", width=data.shape[1], height=data.shape[0], count=1, dtype="float32", crs=crs,
        transform=from_origin(x0, y1, 1.0, 1.0), nodata=np.nan, compress="deflate", predictor=3, blocksize=512,
    ) as dst:
        dst.write(np.round(data, 2).astype(np.float32), 1)


def run(laz: str, out: Path, name: str, borders=()) -> dict:
    t0 = time.time()
    points = read_points(laz)
    return products(points, out, name, borders, round(time.time() - t0, 2))


def products(points, out: Path, name: str, borders=(), read_s=0.0) -> dict:
    """The rasters of a tile already read; `borders` are its neighbours' `edges.save_border` files."""
    out.mkdir(parents=True, exist_ok=True)
    crs, box, xs, ys, zs, ground, n = points
    del points
    x0, y0, x1, y1 = box
    t = {"read": read_s}
    start = time.time()
    lent = edges.borrowed(box, borders)
    grids = ground_tin(*(np.concatenate([own[ground], more]) for own, more in zip((xs, ys, zs), lent)), box, t)
    t0 = time.time()
    gw, gh, dtm = grids[GROUND_RES]
    dx, dy, dz = cp.asarray(xs), cp.asarray(ys), cp.asarray(zs)
    del xs, ys, zs
    launch(ABOVE_GROUND, dx.size, (dx, dy, dz, np.int64(dx.size), dtm, np.float32(GROUND_RES), np.int32(gw), np.int32(gh)))
    ok = ~cp.isnan(dz) & (dz <= MAX_HEIGHT)
    w, h = grid_of(1.0, x0, y0, x1, y1)
    chm = point_max(dx[ok], dy[ok], dz[ok], 1.0, w, h)
    del dx, dy, dz, ok, dtm
    bw, bh, bem = grids[1.0]
    bem = bem.reshape(bh, bw)
    slope = cp.asnumpy(horn_slope_percent(bem, 1.0))
    bem = cp.asnumpy(bem)
    cp.cuda.Device().synchronize()
    t["heights_chm_slope"] = round(time.time() - t0, 2)
    cp.get_default_memory_pool().free_all_blocks()

    t0 = time.time()
    write(out / f"{name}_chm_1m.tif", chm, x0, y1, crs)
    write(out / f"{name}_bem_1m.tif", bem, x0, y1, crs)
    write(out / f"{name}_slope_pct_1m.tif", slope, x0, y1, crs)
    t["write"] = round(time.time() - t0, 2)
    t["total"] = round(read_s + time.time() - start, 2)
    info = {"tile": name, "returns": int(n), "box": box, "crs": crs.to_string() if crs else None,
            "borders_used": len(borders), "neighbour_ground_returns": int(lent[0].size),
            "chm_cells_with_data": int(np.isfinite(chm).sum()), "timings_s": t}
    (out / f"{name}.json").write_text(json.dumps(info, indent=1))
    return info


if __name__ == "__main__":
    print(json.dumps(run(sys.argv[1], Path(sys.argv[2]), sys.argv[3], [Path(p) for p in sys.argv[4:]])))
