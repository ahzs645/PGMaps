"""Photo chips (24 m) and LiDAR (14 m round) at the City's labelled trees. Full tiles are deleted once cropped.

    python get_labelled_trees.py TILE... [--photos 2018 2020 2023 2026] [--lidar 2018 2023 2026]

Pick tiles with get_inventory.py. Ten tiles with all seven dates take ~4 GB and most of an hour.
Writes chips/photoYEAR_TILE.npz (c chips, i index into trees.json) and chips/lidarYEAR_TILE.npz (p points: x, y from the
tile's corner b, height, brightness, return, returns, class).
"""

import argparse
import json
from multiprocessing import Pool

import laspy
import numpy as np
import rasterio
from rasterio.windows import Window
from scipy.ndimage import distance_transform_edt

from common import CHIPS, LIDAR_YEARS, PHOTO_YEARS, TILE, WORK, bounds, city_file, ground_heights
from labels import group, old_enough

HALF = 160  # chip half side, pixels
EDGE = 5  # metres kept round the tile


def trees_on(tile):
    x0, y0, x1, y1 = bounds(tile)
    for n, t in enumerate(json.load(open(WORK / "trees.json"))):
        x, y = t["geometry"]["x"], t["geometry"]["y"]
        if x0 <= x < x1 and y0 <= y < y1 and group(t["attributes"]) and old_enough(t["attributes"]):
            yield n, x, y


def photo_chips(path, tile):
    chips, index = [], []
    with rasterio.open(path) as s:
        for n, x, y in trees_on(tile):
            u, v = ~s.transform * (x, y)
            w = Window(int(u) - HALF, int(v) - HALF, 2 * HALF, 2 * HALF)
            chips.append(s.read(window=w, boundless=True, fill_value=0))
            index.append(n)
    return dict(c=np.array(chips), i=np.array(index))


def lidar_points(path, tile):
    b, n = np.array(bounds(tile)[:2]), TILE + 2 * EDGE
    mark = np.zeros((n, n), bool)
    for _, x, y in trees_on(tile):
        mark[int(y - b[1] + EDGE), int(x - b[0] + EDGE)] = True
    near = distance_transform_edt(~mark) <= 15
    kept, ground = [], []
    with laspy.open(path) as f:
        for c in f.chunk_iterator(4_000_000):
            x, y, z, cl = np.asarray(c.x) - b[0], np.asarray(c.y) - b[1], np.asarray(c.z), np.asarray(c.classification)
            i, j = (y + EDGE).astype(int), (x + EDGE).astype(int)
            k = (i >= 0) & (i < n) & (j >= 0) & (j < n) & ~np.isin(cl, (7, 18))
            g = k & (cl == 2)
            ground.append(np.c_[x[g], y[g], z[g]])
            k[k] = near[i[k], j[k]]
            cols = (x, y, z, c.intensity, c.return_number, c.number_of_returns, cl)
            kept.append(np.column_stack([np.asarray(v)[k] for v in cols]))
    kept, ground = np.concatenate(kept), np.concatenate(ground)
    both = np.r_[ground, kept[:, :3]]
    i, j = (both[:, 1] + EDGE).astype(int), (both[:, 0] + EDGE).astype(int)
    is_ground = np.arange(len(both)) < len(ground)
    kept[:, 2] = ground_heights(i, j, both[:, 2], is_ground, (n, n), 1)[len(ground) :]
    return dict(p=kept.astype(np.float32), b=b)


def one(job):
    kind, year, tile = job
    out = CHIPS / f"{kind}{year}_{tile}.npz"
    if out.exists():
        return *job, "have"
    try:
        with city_file(kind, year, tile) as path:
            data = (photo_chips if kind == "photo" else lidar_points)(path, tile)
        part = out.with_name("part_" + out.name)
        np.savez_compressed(part, **data)
        part.rename(out)
        return *job, len(data["c" if kind == "photo" else "p"])
    except Exception as e:
        return *job, "FAILED", repr(e)[:200]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("tiles", nargs="+")
    p.add_argument("--photos", nargs="*", type=int, default=PHOTO_YEARS)
    p.add_argument("--lidar", nargs="*", type=int, default=LIDAR_YEARS)
    a = p.parse_args()
    jobs = [("photo", y, t) for t in a.tiles for y in a.photos] + [("lidar", y, t) for t in a.tiles for y in a.lidar]
    with Pool(3) as pool:
        results = []
        for r in pool.imap_unordered(one, jobs):
            print(*r, flush=True)
            results.append(r)
    raise SystemExit(any("FAILED" in map(str, r) for r in results))
