"""Offline north-up terrain grids. Derive each extent from the full line."""
import argparse
import json
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

import numpy as np
import rasterio

from bc_trails_dem import fetch_tiles

N = 65


def build(guide, out, cache, fetch):
    groups = defaultdict(list)
    maps = {}
    with ZipFile(guide) as src:
        for member in sorted(src.namelist()):
            if member == "index.json":
                continue
            for key, data in json.loads(src.read(member)).items():
                x, y = np.array(data["line"]).T
                cx, cy = (x.min()+x.max())/2, (y.min()+y.max())/2
                scale = np.cos(np.radians(cy))
                half = max(0.005, 0.61 * max(np.ptp(x)*scale, np.ptp(y)))
                west, north, size = cx-half/scale, cy+half, 2*half
                xx, yy = np.meshgrid(west+np.linspace(0, size/scale, N), north-np.linspace(0, size, N))
                name = member[:-5]+"/"+key
                grid = np.full((N, N), np.nan)
                maps[name] = ([west, north, size/scale, size], grid)
                for lon in range(int(np.floor(xx.min())), int(np.floor(xx.max()))+1):
                    for lat in range(int(np.ceil(yy.min()))-1, int(np.ceil(yy.max()))):
                        pos = np.where((np.floor(xx)==lon) & (np.ceil(yy)==lat+1))
                        groups[(lon, lat)].append((grid, pos, xx[pos]-lon, lat+1-yy[pos]))
    for key, path in fetch_tiles(groups, cache, fetch).items():
        with rasterio.open(path) as tile:
            z = tile.read(1)
            for grid, pos, dx, dy in groups[key]:
                i = np.clip(np.rint(dx*tile.width).astype(int), 0, tile.width-1)
                j = np.clip(np.rint(dy*tile.height).astype(int), 0, tile.height-1)
                grid[pos] = z[j, i]
    with ZipFile(out, "w") as archive:
        for name, (extent, grid) in maps.items():
            if not (np.isfinite(grid).all() and -500 < grid.min() <= grid.max() < 7000):
                raise ValueError(name)
            # Row-major signed differences in metres.
            packed = np.diff(np.rint(grid.ravel()).astype(int), prepend=0).tolist()
            payload = json.dumps([extent, packed], separators=(",", ":")).encode()
            archive.writestr(ZipInfo(name), payload, compress_type=ZIP_DEFLATED, compresslevel=9)
    print(f"{len(maps)} relief maps")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("guide", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--dem-cache", type=Path, required=True)
    parser.add_argument("--fetch-dem", action="store_true")
    options = parser.parse_args()
    build(options.guide, options.out, options.dem_cache, options.fetch_dem)
