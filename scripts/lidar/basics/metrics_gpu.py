"""FAIB's 20 m canopy metrics made again on a GPU from the raw point cloud, in every reading the
specification leaves open, so `compare_metrics.py` can find which reading FAIB's file holds band by band.

FAIB's specification (Provincial Lidar Forest Information Product Specifications v4.0, §5.3.1) prints
four lascanopy commands, each reading returns of classes 1, 3, 4 and 5 (ground left out), withheld
returns dropped, heights clamped below 0 and dropped above 90 m, on 20 m cells:

1. `-all -min -max -avg -std -ske -kur -qav`
2. `-cov -dns -gap -p 2 5 ... 98 -fractions`
3. `-height_cutoff 0 -b 2 5 ... 98 -fractions`
4. `-vci 1 5 10 15`

What it does not print: the height cutoff of commands 1, 2 and 4 (lascanopy's default is 1.37 m, the
band table says 1.3 m for the gap fractions), the percentile and moment definitions, and how the
vertical complexity index counts its bins. So every band is made each way:

- point set: FAIB's classes (`faib`), or every class but noise (`any`, ground included);
- height cutoff: none (`all`), above 0 (`gt0`), at or above 1.3 m (`ge1.3`) or 1.37 m (`ge1.37`);
- percentiles: linear (R type 7), lower, higher, nearest and inverted CDF (R type 1);
- moments: population and sample standard deviation; skewness and kurtosis on the population
  variance, and the form FAIB's treetop bands use (m3 / (var * sd_sample), m4 / (var * var_sample));
- bincentiles: the share of returns below, or at or below, each percentage of the cell's maximum;
- gap fractions: first (cover) or all (density) returns below 1.3 or 1.37 m, over all of them;
- bincentiles also from the cutoff: the share between the cutoff and each percentage of the way from
  it to the maximum (lascanopy's README: "between the height cutoff ... and the maximum height");
- vertical complexity: Shannon entropy of 1, 5, 10 and 15 m bins, the bins counted from 0 or from the
  cutoff, over ln of the bin count, counted as ceil(range / bin) or floor(range / bin) + 1, or of
  the bins holding returns;
- counts with withheld returns kept (`faibwh/all/n`).

Heights are above a TIN of the ground returns, as `basics_gpu.py` makes it (one triangulation read
at 0.25 m, bilinear at each return). The returns are moved to FAIB's BC Albers grid first.

    python metrics_gpu.py <laz> <out dir> --grid FAIB_bem_chm.tif --cells FAIB_csm.tif

Writes `metrics.npz` (one array a reading, named `set/cutoff/statistic`, on the cells' grid) and
`metrics.json` (timings, counts).
"""

import argparse
import json
import sys
import time
from pathlib import Path

import cupy as cp
import numpy as np
import rasterio

sys.path.insert(0, str(Path(__file__).resolve().parent))
from basics_gpu import GROUND_RES, ground_rasters, read_returns, sync  # noqa: E402
from engine_gpu import ABOVE_GROUND, launch  # noqa: E402

MAX_Z = 90.0
FAIB_CLASSES = (1, 3, 4, 5)
PERCENTS = [2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95, 98]
CUTOFFS = {"all": None, "gt0": (0.0, True), "ge1.3": (1.3, False), "ge1.37": (1.37, False)}
GAP_CUTOFFS = [1.3, 1.37]
VCI_BINS = [1, 5, 10, 15]


def sorted_by_cell(cell: cp.ndarray, z: cp.ndarray, ncell: int):
    """Returns sorted by cell, then height; each cell's first index and count."""
    order = cp.argsort(cell.astype(cp.float64) * 128.0 + z.astype(cp.float64))
    cs, zs = cell[order], z[order].astype(cp.float64)
    starts = cp.searchsorted(cs, cp.arange(ncell, dtype=cs.dtype))
    n = cp.bincount(cs, minlength=ncell)
    return cs, zs, starts, n


def percentile(zs, starts, n, q: float, method: str):
    has = n > 0
    k = cp.maximum(n - 1, 0).astype(cp.float64)
    h = k * q
    if method == "linear":
        lo = cp.floor(h).astype(cp.int64)
        hi = cp.minimum(lo + 1, cp.maximum(n - 1, 0))
        a, b = zs[cp.where(has, starts + lo, 0)], zs[cp.where(has, starts + hi, 0)]
        v = a + (h - lo) * (b - a)
    else:
        if method == "lower":
            idx = cp.floor(h)
        elif method == "higher":
            idx = cp.ceil(h)
        elif method == "nearest":
            idx = cp.rint(h)
        else:  # inverted CDF: the smallest value with at least q of the returns at or below it
            idx = cp.maximum(cp.ceil(n * q) - 1, 0)
        v = zs[cp.where(has, starts + idx.astype(cp.int64), 0)]
    return cp.where(has, v, cp.nan)


def cell_statistics(cell, z, ncell, out: dict, prefix: str):
    cs, zs, starts, n = sorted_by_cell(cell, z, ncell)
    has = n > 0
    nf = n.astype(cp.float64)
    safe = cp.where(has, nf, 1.0)
    nan = cp.nan
    out[f"{prefix}/n"] = nf
    out[f"{prefix}/min"] = cp.where(has, zs[cp.where(has, starts, 0)], nan)
    out[f"{prefix}/max"] = cp.where(has, zs[cp.where(has, starts + n - 1, 0)], nan)
    mean = cp.bincount(cs, zs, minlength=ncell) / safe
    d = zs - mean[cs]
    m2, m3, m4 = (cp.bincount(cs, d**k, minlength=ncell) / safe for k in (2, 3, 4))
    var_s = m2 * nf / cp.where(n > 1, nf - 1, 1.0)
    flat = (m2 <= 0) | ~has
    out[f"{prefix}/avg"] = cp.where(has, mean, nan)
    out[f"{prefix}/qav"] = cp.where(has, cp.bincount(cs, zs * zs, minlength=ncell) / safe, nan)
    out[f"{prefix}/std"] = cp.where(has, cp.sqrt(m2), nan)
    out[f"{prefix}/std_sample"] = cp.where(n > 1, cp.sqrt(var_s), nan)
    m2s = cp.where(flat, 1.0, m2)
    out[f"{prefix}/ske"] = cp.where(flat, nan, m3 / m2s**1.5)
    out[f"{prefix}/kur"] = cp.where(flat, nan, m4 / m2s**2)
    out[f"{prefix}/ske_tt"] = cp.where(flat, nan, m3 / (m2s * cp.sqrt(cp.where(flat, 1.0, var_s))))
    out[f"{prefix}/kur_tt"] = cp.where(flat, nan, m4 / (m2s * cp.where(flat, 1.0, var_s)))
    for p in PERCENTS:
        for method in ("linear", "lower", "higher", "nearest", "inverted_cdf"):
            out[f"{prefix}/p{p:02d}_{method}"] = percentile(zs, starts, n, p / 100, method)
    return cs, zs, n


def bincentiles(cs, zs, n, ncell, mx, out: dict, prefix: str, origin: float = 0.0, tag: str = ""):
    has = n > 0
    safe = cp.where(has, n, 1).astype(cp.float64)
    span = mx[cs] - origin
    ratio = (zs - origin) / cp.where(span > 0, span, cp.inf)
    for p in PERCENTS:
        out[f"{prefix}/b{p:02d}_lt{tag}"] = cp.where(has, cp.bincount(cs, (ratio < p / 100).astype(cp.float64), minlength=ncell) / safe, cp.nan)
        out[f"{prefix}/b{p:02d}_le{tag}"] = cp.where(has, cp.bincount(cs, (ratio <= p / 100).astype(cp.float64), minlength=ncell) / safe, cp.nan)


def vci(cs, zs, n, ncell, mx, out: dict, prefix: str, origin: float = 0.0, tag: str = ""):
    has = n > 0
    for k, b in enumerate(VCI_BINS):
        nb = int(MAX_Z // b) + 2
        counts = cp.bincount(cs * nb + cp.floor((zs - origin) / b).astype(cs.dtype), minlength=ncell * nb).reshape(ncell, nb)
        p = counts / cp.where(has, n, 1)[:, None]
        entropy = -cp.sum(cp.where(p > 0, p * cp.log(cp.where(p > 0, p, 1.0)), 0.0), axis=1)
        span = mx - origin
        for name, bins in (("ceil", cp.ceil(span / b)), ("floor1", cp.floor(span / b) + 1), ("occupied", cp.sum(counts > 0, axis=1).astype(cp.float64))):
            norm = cp.log(cp.where(bins > 1, bins, 2.0))
            out[f"{prefix}/vc{k}_{name}{tag}"] = cp.where(has, cp.where(bins > 1, entropy / norm, 0.0), cp.nan)
        out[f"{prefix}/vc{k}_entropy{tag}"] = cp.where(has, entropy, cp.nan)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("laz")
    ap.add_argument("out", type=Path)
    ap.add_argument("--grid", required=True, help="FAIB's bem_chm.tif: the ground is made on its grid and CRS")
    ap.add_argument("--cells", required=True, help="FAIB's csm.tif: the 20 m cells the metrics are made on")
    args = ap.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    t = {}
    start = time.time()

    from pyproj import CRS

    with rasterio.open(args.grid) as g:
        target = CRS.from_wkt(g.crs.to_wkt())
        target = target.sub_crs_list[0] if target.is_compound else target
        x0, y1, res, w, h = g.transform.c, g.transform.f, g.transform.a, g.width, g.height
    with rasterio.open(args.cells) as c:
        cx0, cy1, cres, cw, ch = c.transform.c, c.transform.f, c.transform.a, c.width, c.height
    xs, ys, zs, ground, _, classes, first, withheld = read_returns(args.laz, target, t, extras=True)
    lx, ly = (xs - x0).astype(np.float32), (ys - y1).astype(np.float32)
    col = np.floor((xs - cx0) / cres).astype(np.int32)
    row = np.floor((cy1 - ys) / cres).astype(np.int32)
    del xs, ys

    gw, gh = int(round(w * res / GROUND_RES)), int(round(h * res / GROUND_RES))
    (fine,) = ground_rasters(lx[ground], ly[ground], zs[ground], [(GROUND_RES, gw, gh)], t)

    t0 = time.time()
    dz = cp.asarray(zs)
    launch(ABOVE_GROUND, dz.size, (cp.asarray(lx), cp.asarray(ly), dz, np.int64(dz.size), fine.ravel(), np.float32(GROUND_RES), np.int32(gw), np.int32(gh)))
    del fine
    dcol, drow = cp.asarray(col), cp.asarray(row)
    inside = (dcol >= 0) & (dcol < cw) & (drow >= 0) & (drow < ch) & ~cp.isnan(dz) & (dz <= MAX_Z)
    cell = (drow * cw + dcol)[inside].astype(cp.int32)
    z = cp.maximum(dz[inside], 0.0)
    dcls, dfirst, dheld = cp.asarray(classes)[inside], cp.asarray(first)[inside], cp.asarray(withheld)[inside]
    del dz, dcol, drow
    sync()
    t["heights_s"] = round(time.time() - t0, 2)

    t0 = time.time()
    ncell = cw * ch
    out: dict = {}
    faib_classes = cp.isin(dcls, cp.asarray(FAIB_CLASSES, dtype=dcls.dtype))
    out["faibwh/all/n"] = cp.bincount(cell[faib_classes], minlength=ncell).astype(cp.float64)
    sets = {"faib": faib_classes & ~dheld, "any": ~dheld}
    for sname, smask in sets.items():
        for cname, cut in CUTOFFS.items():
            keep = smask if cut is None else smask & ((z > cut[0]) if cut[1] else (z >= cut[0]))
            cs, zsorted, n = cell_statistics(cell[keep], z[keep], ncell, out, f"{sname}/{cname}")
            if cname in ("all", "ge1.3", "ge1.37"):
                mx = out[f"{sname}/{cname}/max"]
                bincentiles(cs, zsorted, n, ncell, mx, out, f"{sname}/{cname}")
                vci(cs, zsorted, n, ncell, mx, out, f"{sname}/{cname}")
                if cut is not None:  # bins and bincentiles counted from the cutoff
                    bincentiles(cs, zsorted, n, ncell, mx, out, f"{sname}/{cname}", cut[0], "_fromcut")
                    vci(cs, zsorted, n, ncell, mx, out, f"{sname}/{cname}", cut[0], "_fromcut")
            del cs, zsorted
        sc, sz, sf = cell[smask], z[smask], dfirst[smask]
        n_all = cp.bincount(sc, minlength=ncell).astype(cp.float64)
        n_first = cp.bincount(sc[sf], minlength=ncell).astype(cp.float64)
        out[f"{sname}/all/n_first"] = n_first
        for c in GAP_CUTOFFS:
            below = sz < c
            out[f"{sname}/-/cov_gap_{c}"] = cp.where(n_first > 0, cp.bincount(sc[sf & below], minlength=ncell) / cp.where(n_first > 0, n_first, 1), cp.nan)
            out[f"{sname}/-/dns_gap_{c}"] = cp.where(n_all > 0, cp.bincount(sc[below], minlength=ncell) / cp.where(n_all > 0, n_all, 1), cp.nan)
    sync()
    t["metrics_s"] = round(time.time() - t0, 2)

    t0 = time.time()
    np.savez_compressed(args.out / "metrics.npz", **{k: cp.asnumpy(v).astype(np.float32).reshape(ch, cw) for k, v in out.items()})
    t["write_s"] = round(time.time() - t0, 2)
    t["total_s"] = round(time.time() - start, 2)
    info = {
        "laz": Path(args.laz).name,
        "device": cp.cuda.runtime.getDeviceProperties(0)["name"].decode(),
        "returns_in_cells": int(z.size),
        "withheld_in_cells": int(dheld.sum()),
        "faib_class_returns": int(sets["faib"].sum()),
        "readings": len(out),
        "cells": {"x0": cx0, "y1": cy1, "res": cres, "width": cw, "height": ch},
        "timings_s": t,
    }
    (args.out / "metrics.json").write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


if __name__ == "__main__":
    main()
