"""Brightness of the same 2023 crowns in leaf-on (6 Sep 2018) and leaf-off (28 Oct 2023) LiDAR.

    python crown_brightness.py TILE...

Dim in both years points to a dead tree; dim only in October to a bare broadleaf.
"""

import sys

import numpy as np

from common import FOREST
from outline_crowns import read_window

if __name__ == "__main__":
    for tile in sys.argv[1:]:
        crowns = np.load(FOREST / f"{tile}_crowns2023.npz")
        height, out = crowns["ht"], {}
        for year in (2018, 2023):
            i, j, h, rn, returns, brightness = read_window(tile, year)
            lab = crowns["L"][i, j]
            up = (rn == 1) & (lab > 0) & (h > 0.5 * height[lab])
            n = np.bincount(lab[up], minlength=len(height))
            total = np.bincount(lab[up], brightness[up], len(height))
            out[f"br{year}"] = np.where(n >= 15, total / np.maximum(n, 1), np.nan)
            out[f"sg{year}"] = np.bincount(lab[up], (returns[up] == 1).astype(float), len(height)) / np.maximum(n, 1)
        np.savez(FOREST / f"{tile}_brightness.npz", **out)
        k = (height >= 10) & np.isfinite(out["br2018"]) & np.isfinite(out["br2023"])
        a, b = (out[f"br{y}"][k] / np.median(out[f"br{y}"][k]) for y in (2018, 2023))
        print(
            f"{tile}: {k.sum()} trees; dim both years {((a < 0.7) & (b < 0.85)).mean():.1%}, dim in October only {((a >= 0.7) & (b < 0.85)).mean():.1%}"
        )
