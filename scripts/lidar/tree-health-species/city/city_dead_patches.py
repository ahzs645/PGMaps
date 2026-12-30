"""Dead trees as patches on the photos, from the maps city_dead_trees.py made.

    python city_dead_patches.py [TILE...]     (default: every finished tile)

A patch is a connected area DTE-aerial calls dead, after removing specks. It is counted where it appears on the photo, so it
does not depend on the photo lining up with the LiDAR. Touching dead crowns make one patch: report area as well as number.
Writes citydead/TILE_patches.npz for each year: x, y (moved on to the LiDAR), area, height (tallest canopy within 2 m, 2023),
conifer (the score city_conifers.py gave the crown it covers most, NaN if none).
"""

import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image
from scipy import ndimage as nd

from city_dead_trees import OUT, SIZE, YEARS
from common import TILE, WORK, bounds

SMALLEST = 3  # m2


def patches(tile, year, smallest=SMALLEST):
    """Patch numbers on the 10 cm photo, and each one's area in m2 (0 for those too small)."""
    mask = np.asarray(Image.open(OUT / f"{tile}_mask{year}.png"))
    lab, n = nd.label(nd.binary_opening(mask, np.ones((3, 3))))
    area = np.bincount(lab.ravel(), minlength=n + 1) / 100
    area[0] = 0
    keep = np.nonzero(area >= smallest)[0]
    new = np.zeros(n + 1, np.int32)
    new[keep] = np.arange(1, len(keep) + 1)
    return new[lab], np.r_[0, area[keep]]


def shift(tile, year):
    z = np.load(OUT / f"{tile}_shift{year}.npz")
    full = lambda a: nd.zoom(a, TILE * 2 / len(a), order=1, mode="nearest", grid_mode=True)
    return full(z["east"]), full(z["south"])


def table(tile):
    z = np.load(OUT / f"{tile}_crowns.npz")
    L, tops = z["L"].astype(int), z["tops"]
    tall = nd.maximum_filter(z["C"].astype(np.float32), 9)
    x0, _, _, y1 = bounds(tile)
    conifer = np.full(len(tops), np.nan)
    scored = WORK / "citywide/map" / f"{tile}.npz"
    if scored.exists():
        s = np.load(scored)
        i, j = np.floor((y1 - s["y"]) * 2).astype(int), np.floor((s["x"] - x0) * 2).astype(int)
        ok = (i >= 0) & (j >= 0) & (i < TILE * 2) & (j < TILE * 2)
        at = {tuple(t): k for k, t in enumerate(tops)}
        for a, b, p in zip(i[ok], j[ok], s["p"][ok]):
            if (a, b) in at:
                conifer[at[a, b]] = p
    out = {}
    for year in YEARS:
        if not (OUT / f"{tile}_mask{year}.png").exists():
            out |= {f"{k}{year}": np.zeros(0) for k in ("x", "y", "area", "height", "conifer")}
            continue
        lab, area = patches(tile, year)
        n = len(area) - 1
        i, j = np.nonzero(lab)
        k = lab[i, j].astype(np.int64)
        cy, cx = (np.bincount(k, v, minlength=n + 1)[1:] / np.bincount(k, minlength=n + 1)[1:] for v in (i, j))
        east, south = shift(tile, year)
        a, b = (cy / 5).astype(int), (cx / 5).astype(int)
        dx, dy = east[a, b], south[a, b]  # a patch moves as one
        y, x = cy / 10 - dy, cx / 10 - dx
        ci, cj = (np.clip((v * 2).astype(int), 0, TILE * 2 - 1) for v in (y, x))
        li = ((i / 10 - dy[k - 1]) * 2).astype(int).clip(0, TILE * 2 - 1)
        lj = ((j / 10 - dx[k - 1]) * 2).astype(int).clip(0, TILE * 2 - 1)
        crown = L[li, lj]
        pair, count = np.unique(k * 10_000_000 + crown, return_counts=True)
        owner, best = np.zeros(n + 1, int), np.zeros(n + 1)
        for p, c in zip(pair, count):
            q, w = divmod(int(p), 10_000_000)
            if w and c > best[q]:
                best[q], owner[q] = c, w
        good = best[1:] >= 0.4 * area[1:] * 100
        kind = np.where(good, conifer[owner[1:]], np.nan)
        out |= {f"x{year}": x0 + x, f"y{year}": y1 - y, f"area{year}": area[1:], f"height{year}": tall[ci, cj], f"conifer{year}": kind}
    part = OUT / f"part_{tile}_patches.npz"
    np.savez_compressed(part, **out)
    part.rename(OUT / f"{tile}_patches.npz")
    return tile, *(v for y in YEARS for v in (len(out[f"area{y}"]), out[f"area{y}"].sum() / (TILE**2 / 1e4)))


if __name__ == "__main__":
    tiles = sys.argv[1:] or sorted(p.name[:9] for p in OUT.glob("*_dead.npz"))
    with Pool(2) as pool:
        for t, a, b, c, d in pool.imap(table, tiles):
            print(f"{t}: 2020 {a} patches, {b:.0f} m2 a hectare; 2023 {c} patches, {d:.0f} m2 a hectare", flush=True)
