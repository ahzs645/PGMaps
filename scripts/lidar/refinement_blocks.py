"""Draw repeatable validation blocks independently of inventory labels."""

import json
import numpy as np
import rasterio
from faib_sources import PANEL, ALL_SOURCES, SOURCES, VALIDATION, SOUTH


def sample_windows(sheet):
    # Grid anchored to the NW corner of the archived raster. Retain a 25 m margin.
    with rasterio.open(sheet / "bem_chm.tif") as src:
        if src.res != (1, 1) or src.crs.to_epsg() != 3153:
            raise ValueError("Expected 1 m BC Albers")
        z = src.read(2, masked=True).filled(np.nan)
        tr = src.transform
    eligible = []
    for r in range(25, len(z) - 74, 50):
        for c in range(25, z.shape[1] - 74, 50):
            core = z[r : r + 50, c : c + 50]
            if np.isfinite(core).sum() >= 2375 and (core >= 5).sum() >= 1375:
                eligible.append([int(tr.c + c), int(tr.f - r - 50)])
    rng = np.random.default_rng(int(ALL_SOURCES[sheet.name][:16], 16))
    return [eligible[i] for i in rng.choice(len(eligible), 2, replace=False)]


def block_points(cache, left, bottom, *, sheet=None):
    if sheet is not None:
        manifest = json.loads((cache / "complete.json").read_bytes())
        sources = VALIDATION if sheet == SOUTH else SOURCES
        if sheet not in sources or manifest["sources"] != sources:
            raise ValueError("Wrong regional point cache for " + sheet)
    chunks = []
    for i in range(left // PANEL, (left + 49) // PANEL + 1):
        for j in range(bottom // PANEL, (bottom + 49) // PANEL + 1):
            p = np.load(cache / f"{i}_{j}.npy", mmap_mode="r")
            if sheet is not None and (
                p.dtype != np.uint16 or p.shape != (manifest["panels"][f"{i}_{j}"], 3)
            ):
                raise ValueError("Invalid point panel")
            x = p[:, 0].astype("i4") + (i * PANEL - left) * 100
            y = p[:, 1].astype("i4") + (j * PANEL - bottom) * 100
            inside = (x >= 0) & (x < 5000) & (y >= 0) & (y < 5000)
            chunks.append(np.c_[x[inside], y[inside], p[inside, 2]])
    return np.concatenate(chunks) / 100
