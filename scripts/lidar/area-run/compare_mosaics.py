"""Windowed change counts for archived and current 1 m area DEM and CHM files."""

import argparse
import json
from contextlib import ExitStack
from pathlib import Path

import numpy as np
import rasterio
from pyproj import CRS
from rasterio.windows import Window


def delta(a, b, mask):
    va, vb = np.isfinite(a), np.isfinite(b)
    common = va & vb & mask
    diff = np.rint(b[common].astype(float) * 100) - np.rint(a[common].astype(float) * 100)
    mag = np.abs(diff)
    totals = dict(n=int(diff.size), gained=int((mask & vb & ~va).sum()), lost=int((mask & va & ~vb).sum()),
                  equal=int((mag == 0).sum()), within_1cm=int((mag <= 1).sum()),
                  over_10cm=int((mag > 10).sum()), over_50cm=int((mag > 50).sum()),
                  over_1m=int((mag > 100).sum()), max_cm=int(mag.max(initial=0)),
                  abs_sum_cm=int(mag.sum()), signed_sum_cm=int(diff.sum()))
    if not totals["max_cm"]:
        return totals, None
    return totals, np.unravel_index(np.flatnonzero(common)[mag.argmax()], a.shape)


def add(acc, stats):
    for k, v in stats.items():
        prev = acc.get(k, 0)
        acc[k] = max(prev, v) if k == "max_cm" else prev + v


def measure(sources, row, col):
    ref = sources["dem"]
    left, top = max(0, col - 3), max(0, row - 3)
    window = Window(left, top, min(ref.width, col + 4) - left, min(ref.height, row + 4) - top)
    result = {"point": list(ref.xy(row, col))}
    for name, src in sources.items():
        a = src.read(1, window=window, masked=True).filled(np.nan)
        centre = a[row - top, col - left]
        vals = a[np.isfinite(a)]
        result[name] = [round(float(centre), 2) if np.isfinite(centre) else None]
        result[name].extend([round(float(fn(vals)), 2) if vals.size else None
                             for fn in (np.min, np.median, np.max)])
    return result


def compare(old, new, name, mask_path):
    results, extremes = {}, {}
    with ExitStack() as stack:
        mask = stack.enter_context(rasterio.open(mask_path))
        sources = {prefix + kind: stack.enter_context(rasterio.open(folder / f"{name}_{kind}_1m.tif"))
                   for folder, prefix in [(new, ""), (old, "original_")] for kind in ("dem", "chm")}
        ref = sources["dem"]
        crs = CRS(ref.crs)
        if (ref.transform.a != 1 or ref.transform.e != -1 or ref.transform.b or ref.transform.d
                or not crs.is_projected or any(a.unit_conversion_factor != 1 for a in crs.axis_info[:2])):
            raise ValueError("Expected projected, north-up 1 m rasters")
        for dataset in [*sources.values(), mask]:
            if dataset.shape != ref.shape or dataset.transform != ref.transform or dataset.count != 1:
                raise ValueError(f"Grid mismatch for {dataset.name}")
            if dataset is mask:
                # GDAL's cutline mask can have only the horizontal part of a compound CRS.
                if CRS(dataset.crs).to_2d() != crs.to_2d():
                    raise ValueError("Boundary mask CRS mismatch")
            elif CRS(dataset.crs) != crs or dataset.dtypes != ("float32",):
                raise ValueError(f"CRS or dtype mismatch for {dataset.name}")
        for kind in ("dem", "chm"):
            totals = results[kind] = {"inside": {}, "all": {}}
            for y in range(0, ref.height, 128):
                window = Window(0, y, ref.width, min(128, ref.height - y))
                a, b = [sources[k].read(1, window=window, masked=True).filled(np.nan)
                        for k in ("original_" + kind, kind)]
                inside = mask.read(1, window=window, masked=True).filled(0) > 0
                for scope, m in [("all", True), ("inside", inside)]:
                    stats, pos = delta(a, b, m)
                    if scope == "inside" and pos is not None and stats["max_cm"] > totals[scope].get("max_cm", 0):
                        extremes[kind] = measure(sources, y + int(pos[0]), int(pos[1]))
                    add(totals[scope], stats)
    extremes["fields"] = "Cell centre followed by the minimum, median and maximum in the surrounding 7 by 7 window."
    return results, extremes


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archived", type=Path)
    p.add_argument("current", type=Path)
    p.add_argument("mask", type=Path, help="Aligned operating-area mask from the mosaic step")
    p.add_argument("out", type=Path)
    p.add_argument("--name", required=True)
    args = p.parse_args()
    counts, points = compare(args.archived, args.current, args.name, args.mask)
    args.out.mkdir(exist_ok=True)
    for key, data in [("area-change", counts), ("largest-changes", points)]:
        with (args.out / (key + ".json")).open("x") as f:
            json.dump(data, f, indent=2, allow_nan=False)
