"""Publish the selected labels only after independent point and area checks."""

import sys
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import rasterio as rio

from maps import write


def verify(root):
    labels = np.load("labels.npy", mmap_mode="r")
    mask = np.load("treetops.npy", mmap_mode="r")
    with rio.open(root / "city/chm.tif") as ds:
        grid = ds.transform
        assert labels.shape == mask.shape == ds.shape
    ref = pq.read_table("crowns.parquet", use_threads=False)
    ids = ref["crown_id"].to_numpy()
    x = (ref["x_m"].to_numpy() - grid.c).astype(int)
    y = (grid.f - ref["y_m"].to_numpy()).astype(int)
    assert np.array_equal(labels[y, x], ids) and (mask[y, x] == 1).all()
    areas = np.zeros(int(labels.max()) + 1, "i8")
    for r in range(0, len(labels), 1024):
        counts = np.bincount(labels[r : r + 1024].ravel())
        areas[: len(counts)] += counts
    assert np.array_equal(areas[ids], ref["area_m2"].to_numpy())
    print("Verified crown locations and areas", len(ref), flush=True)
    write("labels", labels, grid, "Crown ID, zero unassigned", 0)
    write(
        "treetops", mask, grid, "3 m minimum, 1 peak, 0 other or excluded, 2 unknown", 2
    )


if __name__ == "__main__":
    verify(Path(sys.argv[1]))
