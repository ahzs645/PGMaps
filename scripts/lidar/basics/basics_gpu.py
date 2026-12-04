"""The basics in one pass on a GPU: bare earth (BEM), canopy height (CHM) and slope class, per tile.

FAIB's method (Provincial Lidar Forest Information Product Specifications v4.0, §3.1, §3.2, §5.1):

- Bare earth: a TIN of the ground returns (class 2), its height read at the centre of each 1 m cell.
- CHM: every return's height above that ground, the highest in each 1 m cell, heights above 80 m
  dropped and below 0 clamped to 0; noise (7, 18) and withheld returns dropped.
- Slope (not a FAIB delivery; FAIB makes 1 m slope only to check the CHM): Horn's 3 x 3 method on the
  bare earth, in percent, then grouped in PGMaps' block-sheet classes (`SLOPE_CLASSES`,
  src/lib/forestry/blockSheet/styles.ts). Twice: on the 1 m bare earth as it is, and on the bare
  earth averaged over 11 x 11 m (`SMOOTH_CELLS`), which drops micro-relief (stumps, skid trails).

The ground is triangulated once, on the GPU (CuPy's Delaunay, `engine_gpu.py`), in 250 m chunks with
20 m buffers, and that one triangulation is read twice: at 0.25 m for each return's height, and at
the 1 m cell centres for the bare earth. Nothing else is triangulated.

    python basics_gpu.py <laz> <out dir> [--grid FAIB_bem_chm.tif]

With `--grid`, the outputs are written on that file's grid and CRS (FAIB's BC Albers tile): the
returns are moved to it before anything is gridded, so no raster is resampled. Without it, the grid
is the file's own extent on whole metres, in the file's CRS. Writes `bem_chm.tif` (two bands, as
FAIB's), `slope_pct_1m.tif`, `slope_class_1m.tif`, `slope_pct_11m.tif`, `slope_class_11m.tif` and
`basics.json` (timings by step, counts).
"""

import argparse
import json
import sys
import time
from pathlib import Path

import cupy as cp
import cupyx.scipy.ndimage as ndi
import laspy
import numpy as np
import rasterio
from rasterio.transform import from_origin
from scipy.spatial import Delaunay

sys.path.insert(0, str(Path(__file__).resolve().parent))
from engine_gpu import ABOVE_GROUND, BUFFER, CHUNK, EMPTY, POINT_MAX, TRIANGLES, as_heights, launch  # noqa: E402

MAX_HEIGHT = 80.0
GROUND_RES = 0.25  # the grid each return's height is read from, bilinearly
# PGMaps' block-sheet slope classes in percent: a value v is in class i when breaks[i-1] < v <= breaks[i]
SLOPE_BREAKS = [20, 30, 35, 40, 50, 60, 85]
SLOPE_LABELS = ["< 20", "20 - 30", "30 - 35", "35 - 40", "40 - 50", "50 - 60", "60 - 85", "85 +"]
SMOOTH_CELLS = 11
NO_CLASS = 255


def sync():
    cp.cuda.Device().synchronize()


def read_returns(laz: str, target_crs, timings: dict, extras: bool = False):
    """The kept returns as float64 map coordinates (moved to `target_crs` when given), z and flags.

    With `extras`, withheld returns are kept (never as ground) and each return's class, whether it is a
    first return (a single return is one) and whether it is withheld are returned too, which the
    canopy metrics need (`metrics_gpu.py`)."""
    t0 = time.time()
    moved = 0.0
    with laspy.open(laz) as reader:
        crs = reader.header.parse_crs()
        horizontal = crs.sub_crs_list[0] if crs is not None and crs.is_compound else crs
        transformer = None
        if target_crs is not None:
            from pyproj import Transformer

            transformer = Transformer.from_crs(horizontal, target_crs, always_xy=True)
        n = reader.header.point_count
        xs, ys = np.empty(n, np.float64), np.empty(n, np.float64)
        zs = np.empty(n, np.float32)
        ground = np.empty(n, bool)
        if extras:
            classes, first, withheld = np.empty(n, np.uint8), np.empty(n, bool), np.empty(n, bool)
        i = 0
        for pts in reader.chunk_iterator(5_000_000):
            cls = np.asarray(pts.classification)
            held = np.asarray(pts.withheld, dtype=bool)
            keep = (cls != 7) & (cls != 18) & (True if extras else ~held)
            k = int(keep.sum())
            x, y = np.asarray(pts.x)[keep], np.asarray(pts.y)[keep]
            if transformer is not None:
                t1 = time.time()
                x, y = transformer.transform(x, y)
                moved += time.time() - t1
            xs[i : i + k], ys[i : i + k] = x, y
            zs[i : i + k] = np.asarray(pts.z)[keep]
            ground[i : i + k] = ((cls == 2) & ~held)[keep]
            if extras:
                classes[i : i + k] = cls[keep]
                first[i : i + k] = (np.asarray(pts.return_number) == 1)[keep]
                withheld[i : i + k] = held[keep]
            i += k
    timings["read_s"] = round(time.time() - t0 - moved, 2)
    if transformer is not None:
        timings["to_target_crs_s"] = round(moved, 2)
    if extras:
        return xs[:i], ys[:i], zs[:i], ground[:i], horizontal, classes[:i], first[:i], withheld[:i]
    return xs[:i], ys[:i], zs[:i], ground[:i], horizontal


def ground_rasters(xs, ys, zs, grids, timings):
    """One Delaunay of the ground per chunk, read at the cell centres of every grid in `grids`
    ((res, w, h) each). Returns one float32 array (h, w) per grid, NaN outside the triangulation."""
    outs = [cp.full(h * w, cp.nan, dtype=cp.float32) for _, w, h in grids]
    dummy = cp.zeros(1, dtype=cp.int32)
    res0, w0, h0 = grids[0]
    width_m, height_m = w0 * res0, h0 * res0
    tri_s = raster_s = 0.0
    fallbacks = chunks = 0
    from cupyx.scipy.spatial import Delaunay as GpuDelaunay

    for cx0 in np.arange(0, width_m, CHUNK):
        for cy0 in np.arange(0, height_m, CHUNK):
            inside = (xs >= cx0 - BUFFER) & (xs < cx0 + CHUNK + BUFFER) & (-ys >= cy0 - BUFFER) & (-ys < cy0 + CHUNK + BUFFER)
            if inside.sum() < 3:
                continue
            chunks += 1
            t0 = time.time()
            px, py, pz = xs[inside], ys[inside], zs[inside]
            try:
                tri = GpuDelaunay(cp.asarray(np.column_stack([px, py]).astype(np.float64))).simplices.astype(cp.int32)
                sync()
            except ValueError:
                # CuPy refuses a chunk whose extreme points are close to collinear; SciPy takes it, counted
                fallbacks += 1
                tri = cp.asarray(Delaunay(np.column_stack([px, py])).simplices.astype(np.int32))
            tri_s += time.time() - t0
            t0 = time.time()
            dx, dy, dz = cp.asarray(px), cp.asarray(py), cp.asarray(pz)
            nt = int(tri.shape[0])
            for (res, w, h), out in zip(grids, outs):
                c_lo, r_lo = int(cx0 / res), int(cy0 / res)
                c_hi, r_hi = min(w, int((cx0 + CHUNK) / res)), min(h, int((cy0 + CHUNK) / res))
                launch(TRIANGLES, nt, (dx, dy, dz, tri, np.int64(nt), np.float32(res), np.int32(w), np.float32(0.0),
                                       np.int32(c_lo), np.int32(c_hi), np.int32(r_lo), np.int32(r_hi), np.int32(0), out, dummy))
            sync()
            raster_s += time.time() - t0
    timings["ground_delaunay_s"] = round(tri_s, 2)
    timings["ground_raster_s"] = round(raster_s, 2)
    timings["ground_chunks_on_cpu_of"] = [fallbacks, chunks]
    return [out.reshape(h, w) for out, (_, w, h) in zip(outs, grids)]


def horn_slope_percent(z: cp.ndarray, res: float) -> cp.ndarray:
    """Horn (1981): rise over run x 100 from the 3 x 3 neighbourhood; NaN on the edge and next to a gap."""
    p = cp.pad(z, 1, constant_values=cp.nan)
    a, b, c = p[:-2, :-2], p[:-2, 1:-1], p[:-2, 2:]
    d, f = p[1:-1, :-2], p[1:-1, 2:]
    g, h, i = p[2:, :-2], p[2:, 1:-1], p[2:, 2:]
    dzdx = ((c + 2 * f + i) - (a + 2 * d + g)) / (8 * res)
    dzdy = ((a + 2 * b + c) - (g + 2 * h + i)) / (8 * res)  # rows run south
    return cp.sqrt(dzdx * dzdx + dzdy * dzdy) * 100


def smoothed(z: cp.ndarray, cells: int) -> cp.ndarray:
    """Mean over cells x cells, NaN wherever the window holds a gap (never averaged across one)."""
    valid = ~cp.isnan(z)
    total = ndi.uniform_filter(cp.where(valid, z, 0).astype(cp.float64), cells, mode="constant")
    share = ndi.uniform_filter(valid.astype(cp.float64), cells, mode="constant")
    out = (total / cp.where(share > 0, share, 1)).astype(cp.float32)
    out[share < 1 - 1e-9] = cp.nan
    return out


def slope_classes(slope: cp.ndarray) -> cp.ndarray:
    cls = cp.searchsorted(cp.asarray(SLOPE_BREAKS, dtype=cp.float32), slope, side="left").astype(cp.uint8)
    cls[cp.isnan(slope)] = NO_CLASS
    return cls


def write(path, bands, x0, y1, res, crs, nodata, descriptions=None):
    dtype = bands[0].dtype
    with rasterio.open(path, "w", driver="GTiff", width=bands[0].shape[1], height=bands[0].shape[0], count=len(bands),
                       dtype=dtype, crs=crs, transform=from_origin(x0, y1, res, res), nodata=nodata, compress="deflate",
                       predictor=3 if dtype == np.float32 else 2, tiled=True) as dst:
        for k, band in enumerate(bands, start=1):
            dst.write(band, k)
        if descriptions:
            dst.descriptions = tuple(descriptions)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("laz")
    ap.add_argument("out", type=Path)
    ap.add_argument("--grid", help="a raster whose grid and CRS the outputs take (FAIB's bem_chm.tif)")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    t = {}
    start = time.time()

    if args.grid:
        with rasterio.open(args.grid) as g:
            from pyproj import CRS

            out_crs = g.crs
            target = CRS.from_wkt(g.crs.to_wkt())
            target = target.sub_crs_list[0] if target.is_compound else target
            x0, y1, res = g.transform.c, g.transform.f, g.transform.a
            w, h = g.width, g.height
    else:
        target = None
    xs, ys, zs, ground, horizontal = read_returns(args.laz, target, t)
    if not args.grid:
        out_crs, res = horizontal, 1.0
        x0, y1 = float(np.floor(xs.min())), float(np.ceil(ys.max()))
        w, h = int(np.ceil(xs.max()) - x0), int(y1 - np.floor(ys.min()))
    # local float32 frame: x east from the grid's left edge, y negative below its top edge
    lx, ly = (xs - x0).astype(np.float32), (ys - y1).astype(np.float32)
    del xs, ys

    gw, gh = int(round(w * res / GROUND_RES)), int(round(h * res / GROUND_RES))
    fine, bem = ground_rasters(lx[ground], ly[ground], zs[ground], [(GROUND_RES, gw, gh), (res, w, h)], t)

    t0 = time.time()
    dx, dy, dz = cp.asarray(lx), cp.asarray(ly), cp.asarray(zs)
    launch(ABOVE_GROUND, dx.size, (dx, dy, dz, np.int64(dx.size), fine.ravel(), np.float32(GROUND_RES), np.int32(gw), np.int32(gh)))
    ok = ~cp.isnan(dz) & (dz <= MAX_HEIGHT)
    dx, dy, dz = dx[ok], dy[ok], dz[ok]
    del fine
    bits = cp.full(h * w, EMPTY, dtype=cp.int32)
    launch(POINT_MAX, dx.size, (dx, dy, dz, np.int64(dx.size), np.float32(res), np.int32(w), np.int32(h), bits))
    chm = as_heights(bits).reshape(h, w)
    del dx, dy, dz, bits
    sync()
    t["heights_and_chm_s"] = round(time.time() - t0, 2)

    t0 = time.time()
    slope_1m = horn_slope_percent(bem, res)
    slope_11m = horn_slope_percent(smoothed(bem, SMOOTH_CELLS), res)
    class_1m, class_11m = slope_classes(slope_1m), slope_classes(slope_11m)
    sync()
    t["slope_s"] = round(time.time() - t0, 3)

    t0 = time.time()
    bem_np = cp.asnumpy(bem)
    write(args.out / "bem_chm.tif", [bem_np, chm.astype(np.float32)], x0, y1, res, out_crs, np.nan, ["BEM", "CHM"])
    write(args.out / "slope_pct_1m.tif", [cp.asnumpy(slope_1m)], x0, y1, res, out_crs, np.nan)
    write(args.out / "slope_pct_11m.tif", [cp.asnumpy(slope_11m)], x0, y1, res, out_crs, np.nan)
    write(args.out / "slope_class_1m.tif", [cp.asnumpy(class_1m)], x0, y1, res, out_crs, NO_CLASS)
    write(args.out / "slope_class_11m.tif", [cp.asnumpy(class_11m)], x0, y1, res, out_crs, NO_CLASS)
    t["write_s"] = round(time.time() - t0, 2)
    t["total_s"] = round(time.time() - start, 2)

    info = {
        "laz": Path(args.laz).name,
        "device": cp.cuda.runtime.getDeviceProperties(0)["name"].decode(),
        "cupy": cp.__version__,
        "returns_kept": int(lx.size),
        "ground_returns": int(ground.sum()),
        "grid": {"x0": x0, "y1": y1, "res": res, "width": w, "height": h, "crs": str(out_crs)[:120]},
        "slope_classes_percent": SLOPE_LABELS,
        "smooth_cells": SMOOTH_CELLS,
        "timings_s": t,
    }
    (args.out / "basics.json").write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


if __name__ == "__main__":
    main()
