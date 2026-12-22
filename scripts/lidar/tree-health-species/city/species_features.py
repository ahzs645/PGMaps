"""One row per labelled City tree that stands on a LiDAR crown: LiDAR and photo measures for each year.

    python species_features.py TILE...     (needs all the dates get_labelled_trees.py fetches by default)

Inventory points often miss the crown, and photos sit a few metres off the LiDAR, so each tree is snapped to a 2023
LiDAR crown and each photo is shifted to match the shaded canopy, with neighbours within 60 m voting. Writes species.json:
label, tile, position, height h, crown area, li (13 measures x LiDAR years), ph (13 measures x photo years).
"""

import json
import sys
from multiprocessing import Pool

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates, maximum_filter, uniform_filter
from scipy.spatial import cKDTree
from skimage.segmentation import watershed

from common import CHIPS, LIDAR_YEARS, PHOTO_YEARS, PIXEL, TILE, WORK
from labels import group

N = TILE * 2  # 0.5 m cells
HALF = 160  # chip half side, pixels
LIDAR_NAMES = (
    "height",
    "low hits",
    "z10",
    "z25",
    "z50",
    "z75",
    "brightness",
    "brightness spread",
    "single returns",
    "upper share",
    "top radius",
    "radius",
    "returns per pulse",
)
PHOTO_NAMES = (
    "ndvi20",
    "ndvi50",
    "ndvi80",
    "red",
    "green",
    "blue",
    "nir",
    "light",
    "light spread",
    "red/green",
    "blue/green",
    "shade",
    "green rule",
)


def shaded(canopy):
    """The canopy lit from 27 sun positions."""
    pad = np.pad(canopy, 60).astype(np.float32)
    n, m = canopy.shape
    gy, gx = np.gradient(gaussian_filter(canopy, 1), 0.5)
    up = 1 / np.sqrt(1 + gx**2 + gy**2)
    for azimuth in np.radians(range(100, 261, 20)):
        dx, dy = np.sin(azimuth), np.cos(azimuth)
        for elevation in np.radians((25, 40, 55)):
            tan, shadow = np.tan(elevation), np.zeros(canopy.shape, bool)
            for k in range(1, min(56, int(25 / tan / 0.5)), 2):
                i, j = 60 + int(round(-dy * k)), 60 + int(round(dx * k))
                shadow |= pad[i : i + n, j : j + m] > canopy + k * 0.5 * tan + 0.3
            light = np.clip(up * (np.sin(elevation) - np.cos(elevation) * (gx * dx - gy * dy)), 0, 1)
            yield gaussian_filter(np.where(shadow, 0.15, 0.3 + light), 0.8).astype(np.float32)


def match(small, large):
    """How well a 27 x 27 cell picture fits inside a 47 x 47 one, at each of 21 x 21 shifts."""
    w = np.lib.stride_tricks.sliding_window_view(large, (27, 27)).reshape(441, -1)
    small = (small - small.mean()) / (small.std() + 1e-6)
    return ((w @ small.ravel() / small.size) / (w.std(1) + 1e-6)).reshape(21, 21)


def cells(p, shape=(N, N)):
    n, m = shape
    return (n - 1 - (p[:, 1] * 2).astype(int)).clip(0, n - 1), (p[:, 0] * 2).astype(int).clip(0, m - 1)


def outline(p, shape=(N, N)):
    """Crowns, treetops and heights from the 2023 points (buildings, class 6, left out)."""
    i, j = cells(p, shape)
    k = (p[:, 4] == 1) & (p[:, 2] < 45) & (p[:, 6] != 6)
    canopy = np.zeros(shape)
    np.maximum.at(canopy, (i[k], j[k]), p[k, 2])
    canopy = np.where(canopy > 0, canopy, maximum_filter(canopy, 3))
    smooth = gaussian_filter(canopy, 0.8)
    marks, tops = np.zeros(shape, int), [(0, 0)]
    for low, high, size in ((3, 12, 5), (12, 20, 5), (20, 60, 7)):
        for a in np.argwhere((smooth == maximum_filter(smooth, size)) & (smooth >= low) & (smooth < high)):
            marks[tuple(a)] = len(tops)
            tops.append(tuple(a))
    crowns = watershed(-smooth, marks, mask=smooth >= 2)
    tops = np.array(tops)
    height = smooth[tuple(tops.T)]
    crowns[canopy < 0.4 * height[crowns]] = 0
    return canopy, crowns, tops, height


def lidar_row(p, typical):
    none = [np.nan] * len(LIDAR_NAMES)
    p = p[p[:, 6] != 6]
    first = p[p[:, 4] == 1]
    if len(first) < 15:
        return none
    h = max(np.percentile(first[:, 2], 99), 1)
    up = first[first[:, 2] > 0.3 * h]
    if len(up) < 15:
        return none
    r, z = np.hypot(*(up[:, :2] - np.median(up[:, :2], 0)).T), up[:, 2] / h
    return [
        h,
        (first[:, 2] < 0.3 * h).mean(),
        *np.percentile(z, [10, 25, 50, 75]),
        np.median(up[:, 3]) / typical,
        up[:, 3].std() / up[:, 3].mean(),
        (up[:, 5] == 1).mean(),
        (p[:, 2] > 0.3 * h).mean(),
        np.percentile(r[z > 0.8], 80) if (z > 0.8).sum() > 2 else 0,
        np.percentile(r, 90),
        len(p) / len(first),
    ]


def photo_row(chip, inside):
    v = uniform_filter(chip.astype(np.float32), (0, 3, 3))[:, inside]
    if v.shape[1] < 150:
        return [np.nan] * len(PHOTO_NAMES)
    total = v[:3].sum(0) + 1
    sunlit = total > np.percentile(total, 40)
    v, s = v[:, sunlit], total[sunlit]
    ndvi = (v[3] - v[0]) / (v[3] + v[0] + 1)
    return [
        *np.percentile(ndvi, [20, 50, 80]),
        *(np.median(v[k] / s) for k in range(4)),
        np.median(s),
        s.std() / s.mean(),
        np.median(v[0] / (v[1] + 1)),
        np.median(v[2] / (v[1] + 1)),
        1 - sunlit.mean(),
        (v[1] / s > 0.37).mean(),
    ]


def tile_rows(tile):
    inventory = json.load(open(WORK / "trees.json"))
    lidar = {y: np.load(CHIPS / f"lidar{y}_{tile}.npz") for y in LIDAR_YEARS}
    corner, points = lidar[2023]["b"], {y: v["p"] for y, v in lidar.items()}
    canopy, crowns, tops, height = outline(points[2023])
    chips = {}
    for y in PHOTO_YEARS:
        z = np.load(CHIPS / f"photo{y}_{tile}.npz")
        c = z["c"]
        chips[y] = {int(i): a for i, a in zip(z["i"], c) if (a.sum(0) == 0).mean() <= 0.02}  # chips with holes dropped
    trees, used, find = [], set(), cKDTree(tops[1:])
    for i in sorted(set.intersection(*(set(c) for c in chips.values()))):
        x, y = inventory[i]["geometry"]["x"], inventory[i]["geometry"]["y"]
        at = np.array((N - 1 - (y - corner[1]) * 2, (x - corner[0]) * 2))
        d, n = find.query(at)
        n += 1
        own = crowns[tuple(at.astype(int).clip(0, N - 1))]
        if own and np.hypot(*(tops[own] - at)) <= 8:
            n, d = own, np.hypot(*(tops[own] - at))
        if d > 6 or height[n] < 6 or n in used or not (at > 40).all() or not (at < N - 40).all():
            continue
        used.add(n)
        trees.append(
            dict(id=i, l=group(inventory[i]["attributes"]), t=tile, x=x, y=y, n=int(n), h=float(height[n]), at=at)
        )
    if not trees:
        return tile, []
    near = cKDTree([(q["x"], q["y"]) for q in trees])
    near = near.query_ball_point(near.data, 60)

    # photo shifts: the sun position whose shading fits best, then neighbours vote on the shift
    at = HALF + np.arange(-23, 24) * 0.5 / PIXEL
    around = {
        y: [
            map_coordinates(
                gaussian_filter(chips[y][q["id"]][:3].astype(float).mean(0), 3),
                np.meshgrid(at, at, indexing="ij"),
                order=1,
            )
            for q in trees
        ]
        for y in PHOTO_YEARS
    }
    best = {y: (-9, None) for y in PHOTO_YEARS}
    for lit in shaded(canopy):
        for y in PHOTO_YEARS:
            fit = []
            for q, g in zip(trees, around[y]):
                r, c = (int(round(v)) for v in q["at"])
                fit.append(match(lit[r - 13 : r + 14, c - 13 : c + 14].astype(float), g))
            fit = np.array(fit)
            score = np.mean([fit[n].mean(0).max() for n in near])
            if score > best[y][0]:
                best[y] = score, fit

    typical, split = {}, {}
    for y, p in points.items():
        typical[y] = np.median(p[(p[:, 4] == 1) & (p[:, 2] > 5) & (p[:, 6] != 6), 3])
        lab = crowns[cells(p)]
        order = np.argsort(lab, kind="stable")
        split[y] = order, lab[order]
    pixel = (np.arange(-HALF, HALF) + 0.5) * PIXEL
    for k, (q, n) in enumerate(zip(trees, near)):
        r, c = q.pop("at")
        q["area"] = float((crowns[int(r) - 24 : int(r) + 24, int(c) - 24 : int(c) + 24] == q["n"]).sum() * 0.25)
        q["li"], q["ph"] = [], []
        for y, p in points.items():
            order, lab = split[y]
            a, b = np.searchsorted(lab, (q["n"], q["n"] + 1))
            q["li"] += map(float, lidar_row(p[order[a:b]], typical[y]))
        for y in PHOTO_YEARS:
            fit = best[y][1]
            vote = fit[n].mean(0) + 0.5 * fit[k]
            dy, dx = ((v - 10) * 0.5 for v in np.unravel_index(vote.argmax(), vote.shape))
            rows = np.floor(r + (pixel - dy) * 2).astype(int).clip(0, N - 1)
            cols = np.floor(c + (pixel - dx) * 2).astype(int).clip(0, N - 1)
            q["ph"] += map(float, photo_row(chips[y][q["id"]], crowns[rows][:, cols] == q["n"]))
    return tile, trees


if __name__ == "__main__":
    rows = []
    with Pool(3) as pool:
        for tile, trees in pool.imap_unordered(tile_rows, sys.argv[1:]):
            rows += trees
            print(tile, len(trees), "trees on a crown", flush=True)
    json.dump(rows, open(WORK / "species.json", "w"))
