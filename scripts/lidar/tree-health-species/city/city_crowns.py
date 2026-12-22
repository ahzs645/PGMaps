"""Every tree crown at least 6 m tall in the City's October 2023 LiDAR, with the 13 LiDAR measures species_features.py uses.

    python city_crowns.py all | TILE...     (138 GB of downloads for all 1,074 tiles; about 8 GB kept)

Restart it freely: finished tiles are skipped. Allow 3 GB of memory for each of the 4 workers. The files stop dead at the tile edge, so a crown touching an edge is left
out here and its border strip kept; `python city_crowns.py seams`, run after the tiles, adds those crowns.
Writes citywide/TILE.npz and citywide/seam_TILE.npz: rows (see COLUMNS), the tile's normal brightness, and strips.
"""

import json
import sys
import time
from functools import lru_cache
from multiprocessing import Pool

import laspy
import numpy as np

from common import TILE, WORK, bounds, city_file, ground_heights
from species_features import LIDAR_NAMES, cells, lidar_row, outline

OUT = WORK / "citywide"
OUT.mkdir(exist_ok=True)
STRIP = 16  # metres kept inside each edge
YEAR = 2023
LOWEST = 6  # metres; the labelled trees are all at least this tall
COLUMNS = ("x", "y", "top", "area", "unclassed", *LIDAR_NAMES)


def read_points(path, b):
    """x, y from the tile's corner, height above ground, brightness, return, returns, class."""
    las = laspy.read(path)
    cl = np.asarray(las.classification)
    x, y = np.asarray(las.x) - b[0], np.asarray(las.y) - b[1]
    k = ~np.isin(cl, (7, 18)) & (x >= 0) & (y >= 0) & (x < TILE) & (y < TILE)
    cl, x, y = cl[k], x[k], y[k]
    z = ground_heights(y.astype(int), x.astype(int), np.asarray(las.z)[k], cl == 2, (TILE, TILE), 1)
    rest = (las.intensity, las.return_number, las.number_of_returns)
    return np.column_stack([np.float32(v) for v in (x, y, z, *(np.asarray(r)[k] for r in rest), cl)])


def crown_rows(p, shape, keep):
    """One row for each crown that `keep` accepts (it is given crowns, tops); x, y in metres from the array's corner."""
    _, crowns, tops, height = outline(p, shape)
    wanted = keep(crowns, tops) & (height >= LOWEST)
    wanted[0] = False
    area = np.bincount(crowns.ravel(), minlength=len(tops)) * 0.25
    lab = crowns[cells(p, shape)]
    inside = np.nonzero(wanted[lab])[0]
    inside = inside[np.argsort(lab[inside], kind="stable")]
    lab = lab[inside]
    rows = []
    for n in np.nonzero(wanted)[0]:
        q = p[inside[np.searchsorted(lab, n) : np.searchsorted(lab, n + 1)]]
        if not len(q):
            continue
        i, j = tops[n]
        rows.append(
            [(j + 0.5) / 2, (shape[0] - i - 0.5) / 2, height[n], area[n], (q[:, 6] == 1).mean(), *lidar_row(q, 1)]
        )
    return np.array(rows, float).reshape(-1, len(COLUMNS))


def border(crowns):
    return np.unique(np.r_[crowns[0], crowns[-1], crowns[:, 0], crowns[:, -1]])


def whole(crowns, tops):
    ok = np.ones(len(tops), bool)
    ok[border(crowns)] = False
    return ok


def save(path, **data):
    part = path.with_name("part_" + path.name)
    np.savez_compressed(part, **data)
    part.rename(path)


def one_tile(tile):
    out = OUT / f"{tile}.npz"
    if out.exists():
        return tile, "have"
    start = time.time()
    try:
        b = np.array(bounds(tile))
        with city_file("lidar", YEAR, tile) as path:
            p = read_points(path, b)
        n = TILE * 2
        rows = crown_rows(p, (n, n), whole)
        rows[:, 0] += b[0]
        rows[:, 1] += b[1]
        high = p[(p[:, 4] == 1) & (p[:, 2] > 5) & (p[:, 6] != 6), 3]
        ground = p[p[:, 6] == 2, 3]
        edge = np.minimum(p[:, :2], TILE - p[:, :2]).min(1) < STRIP
        strip = p[edge]
        packed = np.c_[strip[:, :3] * 100, strip[:, 4:]].round().clip(-32768, 32767)
        save(
            out,
            rows=rows,
            trees=np.median(high) if len(high) else np.nan,
            ground=np.median(ground) if len(ground) else np.nan,
            first=(p[:, 4] == 1).mean() * len(p) / TILE**2,
            xy=np.uint32(strip[:, :2].astype(float) * 100),
            strip=packed[:, 2:].astype(np.int16),
            bright=strip[:, 3].astype(np.uint16),
        )
        return tile, len(rows), round(time.time() - start)
    except Exception as e:
        return tile, "FAILED", repr(e)[:300]


@lru_cache(maxsize=9)
def strip_points(tile):
    z = np.load(OUT / f"{tile}.npz")
    s = z["strip"].astype(float)
    return np.c_[z["xy"] / 100 + np.array(bounds(tile)[:2]), s[:, 0] / 100, z["bright"], s[:, 1:]]


def seams(tile):
    """Crowns across this tile's east and north edges, top on either side."""
    out = OUT / f"seam_{tile}.npz"
    try:
        x0, y0 = bounds(tile)[:2]
        points = {}
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                t = at.get((round(x0 / TILE * 4) + 4 * dx, round(y0 / TILE * 4) + 4 * dy))
                if t and (dx, dy) != (-1, -1) and (OUT / f"{t}.npz").exists():
                    points[dx, dy] = strip_points(t)
        rows = []
        for east in (True, False):
            if ((1, 0) if east else (0, 1)) not in points:
                continue
            low = np.array((x0 + TILE - STRIP, y0 - STRIP) if east else (x0 - STRIP, y0 + TILE - STRIP))
            size = np.array((2 * STRIP, TILE + 2 * STRIP) if east else (TILE + 2 * STRIP, 2 * STRIP))
            p = np.concatenate(list(points.values()))
            p[:, :2] -= low
            p = p[((p[:, :2] >= 0) & (p[:, :2] < size)).all(1)]
            shape = (int(size[1] * 2), int(size[0] * 2))
            m = STRIP * 2

            def crossing(crowns, tops):
                ok = np.zeros(len(tops), bool)
                ok[np.unique(crowns[:, m - 1 : m + 1] if east else crowns[m - 1 : m + 1])] = True
                along = tops[:, 0] if east else tops[:, 1]
                return ok & (along >= m) & (along < m + TILE * 2)

            r = crown_rows(p, shape, crossing)
            r[:, :2] += low
            rows.append(r)
        save(out, rows=np.concatenate(rows) if rows else np.empty((0, len(COLUMNS))))
        return tile, sum(map(len, rows))
    except Exception as e:
        return tile, "FAILED", repr(e)[:300]


every = [str(f["attributes"]["IndexNumber"]) for f in json.load(open(WORK / "index.json"))]
at = {tuple(round(v / TILE * 4) for v in bounds(t)[:2]): t for t in every}

if __name__ == "__main__":
    ask = sys.argv[1:]
    work = seams if ask == ["seams"] else one_tile
    tiles = every if ask in (["all"], ["seams"]) else ask
    if work is seams:
        tiles = [t for t in every if (OUT / f"{t}.npz").exists()]
    failed = 0
    with Pool(4) as pool:
        for n, r in enumerate(pool.imap_unordered(work, tiles, chunksize=20 if work is seams else 1), 1):
            failed += "FAILED" in map(str, r)
            print(n, *r, flush=True)
    raise SystemExit(bool(failed))
