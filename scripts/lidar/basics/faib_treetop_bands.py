"""FAIB's 12 treetop bands (csm bands 45-56) made again from FAIB's own treetops shapefile, cell for cell.

    python -I faib_treetop_bands.py <FAIB csm.tif> <FAIB treetops.shp>

Each treetop's CHM height is put in the 20 m cell it stands in. Read from FAIB's files (product
specification v4.0 prints no command for these bands):

- percentiles are linear (R type 7);
- the standard deviation is the sample one (n - 1);
- skewness is m3 / (var * sd_sample) and kurtosis m4 / (var * var_sample), with var the population
  variance and m3, m4 the central moments: the population figures times sqrt((n - 1) / n) and
  (n - 1) / n. Kurtosis is not the excess. A cell with one treetop has 0 for both and for the
  standard deviation; one with two has skewness 0 and kurtosis 0.5;
- every band is rounded to 0.01 (a value on a half, such as the mean of two treetops, goes either way).

On 092K004 2.1.1 every band made this way is FAIB's value rounded to 0.01 on every cell whose
treetops are the shapefile's (5,439 of the 5,572 cells with treetops), but for qav on one cell, a
digit off. The other 2 % of cells hold treetops the shapefile does not (FAIB's bands count 33,277
treetops, the shapefile 32,932 inside the cells).
"""

import argparse
import json

import numpy as np
import pyogrio
import rasterio

NAMES = ["TTall", "TTavg", "TTkur", "TTmax", "TTmin", "TTp25", "TTp50", "TTp75", "TTp85", "TTqav", "TTske", "TTstd"]
FIRST_BAND = 45


def bands_for(heights: np.ndarray) -> dict:
    n = heights.size
    mean = heights.mean()
    d = heights - mean
    var = np.mean(d * d)
    out = {"TTall": n, "TTavg": mean, "TTmax": heights.max(), "TTmin": heights.min(), "TTqav": np.mean(heights * heights)}
    for q in (25, 50, 75, 85):
        out[f"TTp{q}"] = np.percentile(heights, q, method="linear")
    if n == 1:
        out.update(TTstd=0.0, TTske=0.0, TTkur=0.0)
    else:
        var_s = var * n / (n - 1)
        flat = var == 0
        out["TTstd"] = np.sqrt(var_s)
        out["TTske"] = 0.0 if flat else np.mean(d**3) / (var * np.sqrt(var_s))
        out["TTkur"] = 0.0 if flat else np.mean(d**4) / (var * var_s)
    return {k: float(v) for k, v in out.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csm")
    ap.add_argument("treetops")
    a = ap.parse_args()
    with rasterio.open(a.csm) as src:
        faib = src.read(list(range(FIRST_BAND, FIRST_BAND + len(NAMES)))).astype(np.float64)
        t = src.transform
    h, w = faib.shape[1:]
    tops = pyogrio.read_dataframe(a.treetops)
    cols = np.floor((tops.geometry.x.to_numpy() - t.c) / t.a).astype(int)
    rows = np.floor((tops.geometry.y.to_numpy() - t.f) / t.e).astype(int)
    inside = (cols >= 0) & (cols < w) & (rows >= 0) & (rows < h)
    cells = rows[inside] * w + cols[inside]
    heights = tops["CHM"].to_numpy(np.float64)[inside]
    order = np.argsort(cells, kind="stable")
    cells, heights = cells[order], heights[order]
    bounds = np.searchsorted(cells, np.arange(h * w + 1))
    ours = {k: np.full(h * w, np.nan) for k in NAMES}
    for i in range(h * w):
        if bounds[i + 1] > bounds[i]:
            for k, v in bands_for(heights[bounds[i] : bounds[i + 1]]).items():
                ours[k][i] = v
    same_tops = ours["TTall"] == faib[0].ravel()
    result = {"treetops_in_shapefile": int(inside.sum()), "treetops_in_faib_bands": int(np.nansum(faib[0])),
              "cells_with_treetops": int(np.sum(~np.isnan(faib[0]))), "cells_same_count": int(same_tops.sum()), "bands": {}}
    for k, band in zip(NAMES, faib):
        f = band.ravel()
        same = same_tops & (np.abs(ours[k] - f) <= 0.00501)  # FAIB's value is ours rounded, either way at a half
        result["bands"][k] = {"same_on_cells_with_same_treetops": round(float(same.sum() / same_tops.sum()), 4),
                              "same_on_all_cells_with_treetops": round(float(same.sum() / np.sum(~np.isnan(f))), 4)}
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
