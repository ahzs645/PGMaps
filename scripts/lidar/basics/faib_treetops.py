"""FAIB's treetops made again from FAIB's own CHM, and matched cell for cell with FAIB's shapefile.

    python -I faib_treetops.py <FAIB bem_chm.tif> <FAIB treetops.shp> [lines.geojson]

The specification (Provincial Lidar Forest Information Product Specifications v4.0, §5.2.1) says
only "a smoothed version of the CHM", then a 3 × 3 focal maximum, treetops of 4 m or more, removed
on terrain over 70° and within 20 m of a mapped BC transmission line. This tries the candidate
smoothings and reports how many of FAIB's treetops each finds. `lines.geojson` is BC Transmission
Lines (WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP, Open Government Licence - BC) in EPSG:3005.

On 092K004 2.1.1 a 3 × 3 mean that skips empty cells, a strict maximum (the centre taller than all
eight neighbours) and the 70° rule found 32,789 of FAIB's 33,031 treetops (99.3 %) with 45 extra.
"""

import argparse
import json

import numpy as np
import pyogrio
import rasterio
from rasterio import features
from scipy import ndimage as ndi


def strict_maxima(smoothed, chm, min_height=4.0):
    """Cells taller than all eight neighbours on the smoothed CHM, 4 m or more on the CHM itself."""
    filled = np.where(np.isnan(smoothed), -np.inf, smoothed)
    padded = np.pad(filled, 1, constant_values=-np.inf)
    h, w = filled.shape
    tallest = np.ones_like(filled, dtype=bool)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy or dx:
                tallest &= filled > padded[1 + dy:1 + dy + h, 1 + dx:1 + dx + w]
    return tallest & (chm >= min_height) & ~np.isnan(chm)


def horn_degrees(z, res):
    p = np.pad(np.where(np.isnan(z), np.nanmean(z), z), 1, mode="edge")
    a, b, c = p[:-2, :-2], p[:-2, 1:-1], p[:-2, 2:]
    d, f = p[1:-1, :-2], p[1:-1, 2:]
    g, h, i = p[2:, :-2], p[2:, 1:-1], p[2:, 2:]
    dzdx = ((c + 2 * f + i) - (a + 2 * d + g)) / (8 * res)
    dzdy = ((g + 2 * h + i) - (a + 2 * b + c)) / (8 * res)
    return np.degrees(np.arctan(np.hypot(dzdx, dzdy)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("bem_chm")
    ap.add_argument("treetops")
    ap.add_argument("lines", nargs="?")
    a = ap.parse_args()
    with rasterio.open(a.bem_chm) as src:
        bem, chm = src.read(1), src.read(2)
        transform, res = src.transform, src.res[0]
    tops = pyogrio.read_dataframe(a.treetops)
    cols = np.floor((tops.geometry.x - transform.c) / transform.a).astype(int)
    rows = np.floor((tops.geometry.y - transform.f) / transform.e).astype(int)
    faib = set(zip(rows, cols))

    keep = ~(horn_degrees(bem, res) > 70)
    if a.lines:
        from shapely.geometry import shape

        near = [(shape(f["geometry"]).buffer(20), 1) for f in json.load(open(a.lines))["features"]]
        if near:
            keep &= ~features.rasterize(near, out_shape=chm.shape, transform=transform).astype(bool)

    smoothings = {
        "none": chm,
        "3x3 mean, empty cells skipped": ndi.generic_filter(chm, np.nanmean, size=3, mode="constant", cval=np.nan),
        "3x3 median, empty cells skipped": ndi.generic_filter(chm, np.nanmedian, size=3, mode="constant", cval=np.nan),
        "gaussian, sigma 1 cell": ndi.gaussian_filter(np.nan_to_num(chm), 1),
    }
    result = {"faib_treetops": len(faib), "smoothings": {}}
    for name, smoothed in smoothings.items():
        ours = set(zip(*np.nonzero(strict_maxima(smoothed, chm) & keep)))
        both = len(ours & faib)
        result["smoothings"][name] = {"found": len(ours), "matched": both, "share_of_faib": round(both / len(faib), 4),
                                      "extra": len(ours) - both, "missed": len(faib) - both}
    print(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
