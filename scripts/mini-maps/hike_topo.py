"""Build shared local terrain blocks along BC hikes from Copernicus GLO-30.

The grid and pack selection match src/lib/routeTools/trailTopo.ts. ZIP members
hold raw deflate streams so the phone can keep only the blocks of one trip.
"""
import argparse
from collections import defaultdict
from functools import lru_cache
import json
import math
from pathlib import Path
from zipfile import ZipFile, ZipInfo
import zlib

import numpy as np
import rasterio

from bc_trails_dem import fetch_tiles, neighbours

N = 64


def blocks(path):
    for (x1, y1), (x, y) in zip(path, path[1:]):
        dx, dy = (x-x1)*2400, (y-y1)*3600
        n = max(1, math.ceil(max(abs(dx), abs(dy))/16))
        for i in range(n+1):
            xx, yy = x1*2400+dx*i/n, y1*3600+dy*i/n
            for a in range(math.floor((xx-46)/N), math.floor((xx+46)/N)+1):
                for b in range(math.floor((yy-46)/N), math.floor((yy+46)/N)+1):
                    yield a, b


def region(x):
    return sum(x*N >= lon*2400 for lon in [-123, -121, -118])


def build(guide, out, cache, fetch):
    tiles = set()
    with ZipFile(guide) as src:
        for member in src.namelist():
            if member == "index.json":
                continue
            for data in json.loads(src.read(member)).values():
                tiles.update(blocks(data["line"]))

    groups = defaultdict(list)
    keys = set()
    for x, y in sorted(tiles):
        groups[region(x)].append((x, y))
        for i in (0, N-1):
            for j in (0, N-1):
                for south, west, _, _, _ in neighbours(np.array([(x*N+i)/2400]), np.array([(y*N+j)/3600])):
                    keys.add((int(west[0]), int(south[0])))
    files = fetch_tiles(keys, cache, fetch)

    @lru_cache(maxsize=7)
    def heights(key):
        with rasterio.open(files[key]) as dataset:
            return dataset.read(1)

    for part, area in sorted(groups.items()):
        path = out/f"bc-topo-{part}.zip"
        with ZipFile(path, "w") as archive:
            for x, y in area:
                xx, yy = np.meshgrid((x*N+np.arange(N))/2400, (y*N+np.arange(N))/3600)
                grid = np.zeros_like(xx)
                for south, west, row, col, weight in neighbours(xx, yy):
                    for b in np.unique(south):
                        for a in np.unique(west):
                            sel = (south == b) & (west == a)
                            if sel.any():
                                grid[sel] += heights((a, b))[row[sel], col[sel]] * weight[sel]
                if not (-500 <= grid.min() <= grid.max() < 7000):
                    raise ValueError((x, y))
                # Two differences preserve every rounded metre and compress slopes.
                delta = np.diff(np.diff(np.rint(grid).astype(int), axis=1, prepend=0), axis=0, prepend=0)
                compressor = zlib.compressobj(9, wbits=-15)
                packed = compressor.compress(delta.astype("<i2").tobytes()) + compressor.flush()
                archive.writestr(ZipInfo(f"{x}_{y}"), packed)
        print(path, len(area), path.stat().st_size, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("guide", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--dem-cache", type=Path, required=True)
    parser.add_argument("--fetch-dem", action="store_true")
    args = parser.parse_args()
    build(args.guide, args.out, args.dem_cache, args.fetch_dem)
