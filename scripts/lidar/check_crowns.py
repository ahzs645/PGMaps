"""Two-fold check on 3DEP returns. Run from PGMaps after installing the Plumas dependencies."""

import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import numpy as np

from plumas import PROJECTS, SITES, XY, crop, crowns, packed, terrain


def split_grids(points, surface):
    """Keep all echoes with the same GPS timestamp in the same half. Share ground control."""
    p = points[(abs(points[:, :2]) < 100).all(axis=1) & np.isin(points[:, 3], [1, 2])]
    heights = p[:, 2] - surface(p[:, :2])
    ok = np.isfinite(heights) & (heights >= -1) & (heights < 75)
    col, row = (p[ok, :2] + 100).astype(int).T
    times, pulse = np.unique(p[ok, 4], return_inverse=True)
    half = np.random.default_rng(13017).integers(0, 2, len(times))[pulse]
    grids = np.full((2, 200, 200), -1.0)
    np.maximum.at(grids, (half, row, col), np.maximum(0, heights[ok]))
    return grids


def prepare(cache, site, project):
    points = crop(project, site, cache)
    surface = terrain(points)
    ground = surface(XY).reshape(201, 201)
    ground -= np.nanmedian(ground)
    for grid in split_grids(points, surface):
        yield {
            "trees": list(crowns(grid, ground)),
            "ground": packed(ground),
            "canopy": packed(grid),
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(".lidar-work/plumas"))
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    rows = []
    for key, site in SITES.items():
        for year, project in zip([2018, 2021], PROJECTS):
            rows.append(dict(site=key, year=year, halves=list(prepare(args.cache, site, project))))
    with TemporaryDirectory() as tmp:
        inputs = Path(tmp) / "grids.json"
        inputs.write_text(json.dumps(rows, allow_nan=False))
        subprocess.run(
            ["node_modules/.bin/tsx", Path(__file__).with_suffix(".ts"), inputs], check=True
        )
