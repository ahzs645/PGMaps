"""Recreate the existing elevated BC return index, adding ground for the network."""

import json
from pathlib import Path

import laspy
import numpy as np
from common import read
from scipy.interpolate import LinearNDInterpolator
from scipy.spatial import cKDTree


def prepare(row):
    k = row["site"]
    meta = json.loads(Path("data", k + "-source.json").read_text())
    if meta["sheet"] != row["sheet"] or meta["epsg"] != 3157:
        raise ValueError(k)
    las = laspy.read(Path("data", k + ".laz"))
    xy = np.column_stack([las.x, las.y])
    z = np.asarray(las.z)
    g = las.classification == 2
    dem = LinearNDInterpolator(xy[g], z[g])(xy)
    gap = np.isnan(dem)
    dem[gap] = z[g][cKDTree(xy[g]).query(xy[gap])[1]]
    local = xy - meta["centre"]
    keep = (np.linalg.norm(local, axis=1) < float(row["radius_m"]) + 4) & ~np.isin(
        las.classification, [7, 18]
    )
    raw = np.column_stack([local, z - dem])[keep]
    p = np.load(Path("inputs/air", k + ".npz"))["xyz"]
    np.testing.assert_array_equal(raw[raw[:, 2] >= 2], p)
    np.savez(Path("clouds", k + ".npz"), xyz=raw)
    print(k, len(raw), len(p), flush=True)


if __name__ == "__main__":
    Path("clouds").mkdir(exist_ok=True)
    for row in read("BC-plots"):
        prepare(row)
