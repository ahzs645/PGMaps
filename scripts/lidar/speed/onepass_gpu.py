"""Every product of a tile from one read of its LAZ, on a GPU: bare earth and CHM (1 m), slope, FAIB's
20 m canopy metrics, FAIB's treetops and their 20 m bands.

Today these take two programs (`../basics/basics_gpu.py`, `../basics/metrics_gpu.py`), each reading
and decompressing the whole tile and moving every return to BC Albers with pyproj on the CPU. Here:

- the LAZ is read once, decompressing only the fields the products use (XY, returns, Z,
  classification and its flags: LAS 1.4's layered compression lets the rest be skipped);
- the raw integer coordinates go to the GPU and are moved to BC Albers there, in closed form
  (`reproject.py`, PROJ's own pipeline to within picometres);
- the ground is triangulated once and every product is made from the same heights, with the same
  methods as the two programs (imported from them, not copied), so their comparisons with FAIB's files
  still hold;
- the metrics are only the readings FAIB's file holds (`../basics/README.md`), not all 1,279.

    python onepass_gpu.py <laz> <out dir> [--grid FAIB_bem_chm.tif --cells FAIB_csm.tif] [--fields all|used]

Without `--grid` the 1 m grid is the tile's own extent in BC Albers on whole metres and the 20 m cells
are whole multiples of 20 m. Writes `bem_chm.tif`, `slope_class_11m.tif`, `metrics.npz` (named as
`metrics_gpu.py` names its readings, so `compare_metrics.py` reads it), `treetops.npz` (rows, columns,
heights on the 1 m grid), `treetop_bands.npz` and `onepass.json` (timings by step).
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

HERE = Path(__file__).resolve().parent
for p in (HERE, HERE.parent / "basics", HERE.parent / "chm-compare"):
    sys.path.insert(0, str(p))
from basics_gpu import GROUND_RES, MAX_HEIGHT, NO_CLASS, SMOOTH_CELLS, ground_rasters, horn_slope_percent, slope_classes, smoothed, sync, write  # noqa: E402
from engine_gpu import ABOVE_GROUND, EMPTY, POINT_MAX, as_heights, launch  # noqa: E402
from metrics_gpu import FAIB_CLASSES, GAP_CUTOFFS, MAX_Z, bincentiles, cell_statistics, vci  # noqa: E402
from reproject import to_bc_albers  # noqa: E402

TT_NAMES = ["TTall", "TTavg", "TTkur", "TTmax", "TTmin", "TTp25", "TTp50", "TTp75", "TTp85", "TTqav", "TTske", "TTstd"]


def read_once(laz: str, fields: str, t: dict):
    """Kept returns (noise dropped; withheld kept, flagged) as raw integers and flags, and the header."""
    t0 = time.time()
    D = laspy.DecompressionSelection
    sel = D.XY_RETURNS_CHANNEL | D.Z | D.CLASSIFICATION | D.FLAGS if fields == "used" else D.all()
    with laspy.open(laz, laz_backend=laspy.LazBackend.LazrsParallel, decompression_selection=sel) as r:
        h = r.header
        n = h.point_count
        X, Y, Z = (np.empty(n, np.int32) for _ in range(3))
        cls, held, first = np.empty(n, np.uint8), np.empty(n, bool), np.empty(n, bool)
        i = 0
        for pts in r.chunk_iterator(10_000_000):
            c = np.asarray(pts.classification)
            keep = (c != 7) & (c != 18)
            k = int(keep.sum())
            X[i : i + k], Y[i : i + k], Z[i : i + k] = np.asarray(pts.X)[keep], np.asarray(pts.Y)[keep], np.asarray(pts.Z)[keep]
            cls[i : i + k] = c[keep]
            held[i : i + k] = np.asarray(pts.withheld, dtype=bool)[keep]
            first[i : i + k] = (np.asarray(pts.return_number) == 1)[keep]
            i += k
        crs = h.parse_crs()
    t["read_s"] = round(time.time() - t0, 2)
    horizontal = crs.sub_crs_list[0] if crs is not None and crs.is_compound else crs
    zone = int(horizontal.utm_zone[:-1])
    return X[:i], Y[:i], Z[:i], cls[:i], held[:i], first[:i], h.scales, h.offsets, zone


def faib_treetops(chm: cp.ndarray, bem: cp.ndarray, res: float):
    """FAIB's rule (`../basics/faib_treetops.py`): a 3 x 3 mean skipping empty cells, cells taller than
    all eight neighbours, 4 m or more on the CHM, not on ground steeper than 70 degrees."""
    valid = ~cp.isnan(chm)
    total = ndi.uniform_filter(cp.where(valid, chm, 0).astype(cp.float64), 3, mode="constant")
    count = ndi.uniform_filter(valid.astype(cp.float64), 3, mode="constant")
    sm = cp.where(count > 0, total / cp.where(count > 0, count, 1), -cp.inf)
    pad = cp.pad(sm, 1, constant_values=-cp.inf)
    h, w = sm.shape
    tallest = cp.ones((h, w), dtype=bool)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy or dx:
                tallest &= sm > pad[1 + dy : 1 + dy + h, 1 + dx : 1 + dx + w]
    z = cp.where(cp.isnan(bem), cp.nanmean(bem), bem)
    p = cp.pad(z, 1, mode="edge")
    dzdx = ((p[:-2, 2:] + 2 * p[1:-1, 2:] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[1:-1, :-2] + p[2:, :-2])) / (8 * res)
    dzdy = ((p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:])) / (8 * res)
    steep = cp.degrees(cp.arctan(cp.hypot(dzdx, dzdy))) > 70
    tops = tallest & (chm >= 4.0) & valid & ~steep
    rows, cols = cp.nonzero(tops)
    return cp.asnumpy(rows), cp.asnumpy(cols), cp.asnumpy(chm[rows, cols])


def treetop_bands(rows, cols, heights, res, x0, y1, cx0, cy1, cres, cw, ch):
    """The 12 treetop bands (`../basics/faib_treetop_bands.py`), each treetop at its 1 m cell centre."""
    sys.path.insert(0, str(HERE.parent / "basics"))
    from faib_treetop_bands import bands_for

    x = x0 + (cols + 0.5) * res
    y = y1 - (rows + 0.5) * res
    c = np.floor((x - cx0) / cres).astype(int)
    r = np.floor((cy1 - y) / cres).astype(int)
    inside = (c >= 0) & (c < cw) & (r >= 0) & (r < ch)
    cell = r[inside] * cw + c[inside]
    hts = heights[inside].astype(np.float64)
    order = np.argsort(cell, kind="stable")
    cell, hts = cell[order], hts[order]
    bounds = np.searchsorted(cell, np.arange(cw * ch + 1))
    out = {k: np.full(cw * ch, np.nan) for k in TT_NAMES}
    for i in np.nonzero(bounds[1:] > bounds[:-1])[0]:
        for k, v in bands_for(hts[bounds[i] : bounds[i + 1]]).items():
            out[k][i] = round(v, 2)
    return {k: v.reshape(ch, cw) for k, v in out.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("laz")
    ap.add_argument("out", type=Path)
    ap.add_argument("--grid")
    ap.add_argument("--cells")
    ap.add_argument("--fields", default="used", choices=("used", "all"))
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    t: dict = {}
    start = time.time()

    X, Y, Z, cls, held, first, scales, offsets, zone = read_once(a.laz, a.fields, t)

    t0 = time.time()
    gx = cp.asarray(X).astype(cp.float64) * scales[0] + offsets[0]
    gy = cp.asarray(Y).astype(cp.float64) * scales[1] + offsets[1]
    gz = (cp.asarray(Z).astype(cp.float64) * scales[2] + offsets[2]).astype(cp.float32)
    ax, ay = to_bc_albers(cp, gx, gy, zone)
    del gx, gy
    sync()
    t["to_bc_albers_gpu_s"] = round(time.time() - t0, 3)

    if a.grid:
        with rasterio.open(a.grid) as g:
            out_crs, x0, y1, res, w, h = g.crs, g.transform.c, g.transform.f, g.transform.a, g.width, g.height
    else:
        out_crs, res = "EPSG:3153", 1.0
        x0, y1 = float(cp.floor(ax.min())), float(cp.ceil(ay.max()))
        w, h = int(float(cp.ceil(ax.max())) - x0), int(y1 - float(cp.floor(ay.min())))
    if a.cells:
        with rasterio.open(a.cells) as c:
            cx0, cy1, cres, cw, ch = c.transform.c, c.transform.f, c.transform.a, c.width, c.height
    else:
        cres = 20.0
        cx0, cy1 = np.floor(x0 / cres) * cres, np.ceil(y1 / cres) * cres
        cw, ch = int(np.ceil((x0 + w * res - cx0) / cres)), int(np.ceil((cy1 - (y1 - h * res)) / cres))

    lx, ly = (ax - x0).astype(cp.float32), (ay - y1).astype(cp.float32)
    dcol = cp.floor((ax - cx0) / cres).astype(cp.int32)
    drow = cp.floor((cy1 - ay) / cres).astype(cp.int32)
    del ax, ay
    dcls, dheld, dfirst = cp.asarray(cls), cp.asarray(held), cp.asarray(first)
    ground = (dcls == 2) & ~dheld

    gw, gh = int(round(w * res / GROUND_RES)), int(round(h * res / GROUND_RES))
    glx, gly, glz = cp.asnumpy(lx[ground]), cp.asnumpy(ly[ground]), cp.asnumpy(gz[ground])
    fine, bem = ground_rasters(glx, gly, glz, [(GROUND_RES, gw, gh), (res, w, h)], t)
    del glx, gly, glz

    t0 = time.time()
    hz = gz.copy()
    launch(ABOVE_GROUND, hz.size, (lx, ly, hz, np.int64(hz.size), fine.ravel(), np.float32(GROUND_RES), np.int32(gw), np.int32(gh)))
    del fine, gz
    ok = ~cp.isnan(hz) & (hz <= MAX_HEIGHT) & ~dheld
    bits = cp.full(h * w, EMPTY, dtype=cp.int32)
    launch(POINT_MAX, int(ok.sum()), (lx[ok], ly[ok], hz[ok], np.int64(int(ok.sum())), np.float32(res), np.int32(w), np.int32(h), bits))
    chm = cp.asarray(as_heights(bits)).reshape(h, w).astype(cp.float32)
    del bits
    sync()
    t["heights_and_chm_s"] = round(time.time() - t0, 2)

    t0 = time.time()
    slope_11m = horn_slope_percent(smoothed(bem, SMOOTH_CELLS), res)
    class_11m = slope_classes(slope_11m)
    sync()
    t["slope_s"] = round(time.time() - t0, 3)

    # the 20 m metrics: FAIB's classes, withheld dropped, the readings FAIB's file holds
    t0 = time.time()
    inside = (dcol >= 0) & (dcol < cw) & (drow >= 0) & (drow < ch) & ~cp.isnan(hz) & (hz <= MAX_Z)
    cell = (drow * cw + dcol)[inside].astype(cp.int32)
    z = cp.maximum(hz[inside], 0.0)
    keep = cp.isin(dcls[inside], cp.asarray(FAIB_CLASSES, dtype=dcls.dtype)) & ~dheld[inside]
    sf = dfirst[inside][keep]
    sc, sz = cell[keep], z[keep]
    del lx, ly, hz, dcol, drow
    ncell = cw * ch
    out: dict = {}
    cs, zsorted, n = cell_statistics(sc, sz, ncell, out, "faib/all")  # chm_all and the bincentiles from 0 m
    bincentiles(cs, zsorted, n, ncell, out["faib/all/max"], out, "faib/all")
    above = sz >= 1.37
    cs, zsorted, n = cell_statistics(sc[above], sz[above], ncell, out, "faib/ge1.37")
    vci(cs, zsorted, n, ncell, out["faib/ge1.37/max"], out, "faib/ge1.37", 1.37, "_fromcut")
    del cs, zsorted
    n_all = cp.bincount(sc, minlength=ncell).astype(cp.float64)
    n_first = cp.bincount(sc[sf], minlength=ncell).astype(cp.float64)
    for c in GAP_CUTOFFS:
        below = sz < c
        out[f"faib/-/cov_gap_{c}"] = cp.where(n_first > 0, cp.bincount(sc[sf & below], minlength=ncell) / cp.where(n_first > 0, n_first, 1), cp.nan)
        out[f"faib/-/dns_gap_{c}"] = cp.where(n_all > 0, cp.bincount(sc[below], minlength=ncell) / cp.where(n_all > 0, n_all, 1), cp.nan)
    sync()
    t["metrics_s"] = round(time.time() - t0, 2)

    t0 = time.time()
    rows, cols, tops = faib_treetops(chm, bem, res)
    tt = treetop_bands(rows, cols, tops, res, x0, y1, cx0, cy1, cres, cw, ch)
    t["treetops_s"] = round(time.time() - t0, 2)

    t0 = time.time()
    write(a.out / "bem_chm.tif", [cp.asnumpy(bem), cp.asnumpy(chm)], x0, y1, res, out_crs, np.nan, ["BEM", "CHM"])
    write(a.out / "slope_class_11m.tif", [cp.asnumpy(class_11m)], x0, y1, res, out_crs, NO_CLASS)
    np.savez_compressed(a.out / "metrics.npz", **{k: cp.asnumpy(v).astype(np.float32).reshape(ch, cw) for k, v in out.items()})
    np.savez_compressed(a.out / "treetops.npz", rows=rows, cols=cols, chm=tops)
    np.savez_compressed(a.out / "treetop_bands.npz", **tt)
    t["write_s"] = round(time.time() - t0, 2)
    t["total_s"] = round(time.time() - start, 2)
    info = {"laz": Path(a.laz).name, "fields": a.fields, "returns_kept": int(X.size), "treetops": int(rows.size),
            "readings": len(out), "device": cp.cuda.runtime.getDeviceProperties(0)["name"].decode(), "timings_s": t}
    (a.out / "onepass.json").write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


if __name__ == "__main__":
    main()
