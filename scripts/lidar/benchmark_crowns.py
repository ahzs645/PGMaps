"""CPU timings for whole-sheet and block segmentation on a common BC Albers surface."""

import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np
import rasterio
from scipy import ndimage as ndi
from skimage.segmentation import watershed

from faib_products import crowns
from faib_sources import sha
from crown_grid import raster_method
from pyproj import Transformer


def segment(z, dem, method):
    if method.startswith("pg-"):
        return raster_method(z, method[3:])[2]
    # Include slope screening for the FAIB-style trial. Edge context and
    # ancillary transmission data are unavailable on the clipped input.
    peaks, steep = crowns(dem, z)
    markers = ndi.label(peaks & ~steep)[0]
    if method == "faib-peaks":
        return markers
    return watershed(-z, markers, mask=z >= 2)


def trial(dem, z, n):
    methods = ["pg-raw", "pg-mean", "pg-wide", "faib-peaks", "faib-watershed"]
    times = {k: [] for k in methods}
    counts = {}
    rng = np.random.default_rng(725)
    for iteration in range(-1, n):
        for k in rng.permutation(methods).tolist():
            start = perf_counter()
            labels = segment(z, dem, k)
            ms = (perf_counter() - start) * 1000
            if iteration >= 0:
                times[k].append(ms)
            counts[k] = int(labels.max())
            del labels
    return {
        k: dict(
            markers=counts[k],
            median_ms=round(float(np.median(v)), 4),
            p25_ms=round(float(np.percentile(v, 25)), 4),
            p75_ms=round(float(np.percentile(v, 75)), 4),
        )
        for k, v in times.items()
    }


def benchmark(sheet, output):
    albers = Transformer.from_crs(3157, 3153, always_xy=True)
    path = sheet / "bem_chm.tif"
    with rasterio.open(path) as ds:
        if ds.crs.to_epsg() != 3153 or sheet.name != "093G086444":
            raise ValueError("Expected 093G086444 BC Albers")
        dem, z = ds.read()
        row, col = ds.index(*albers.transform(511825, 5972275))
        # A square around the same block in Albers, with context on each side.
        window = np.s_[row - 41 : row + 41, col - 41 : col + 41]
        stats = dict(
            source=sha(path),
            shape=list(z.shape),
            window=trial(dem[window], z[window], 101),
            sheet=trial(dem, z, 7),
        )
        output.write_text(json.dumps(stats, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--sheet", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    benchmark(**vars(p.parse_args()))
