"""Tree outlines from LiDAR for the forest windows: 0.5 m canopy map, treetops by a window that grows with height, watershed.

    python outline_crowns.py TILE... [--years 2018 2023]

Writes forest/TILE_crownsYEAR.npz: L crown number per cell (0 none), C canopy height, ht tree height, br mean
first-return brightness in the upper half of the crown, n returns behind it, x0/y1 the window's top left corner.
"""

import argparse
from multiprocessing import Pool

import laspy
import numpy as np
from scipy.ndimage import gaussian_filter, maximum_filter
from skimage.segmentation import watershed

from common import FOREST, WINDOW, ground_heights, window

N = WINDOW * 2  # 0.5 m cells


def read_window(tile, year):
    """The window's points without noise: row, column, height above ground, return number, returns, brightness."""
    las = laspy.read(FOREST / f"{tile}_lidar{year}.laz")
    x0, y1 = window(tile)
    x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
    c = np.asarray(las.classification)
    k = (x > x0) & (x < x0 + WINDOW) & (y < y1) & (y > y1 - WINDOW) & ~np.isin(c, (7, 18))
    i = ((y1 - y[k]) * 2).astype(int).clip(0, N - 1)
    j = ((x[k] - x0) * 2).astype(int).clip(0, N - 1)
    h = ground_heights(i, j, z[k], c[k] == 2, (N, N), 2)
    return (
        i,
        j,
        h,
        np.asarray(las.return_number)[k],
        np.asarray(las.number_of_returns)[k],
        np.asarray(las.intensity)[k].astype(float),
    )


def one(job):
    tile, year = job
    i, j, h, rn, _, brightness = read_window(tile, year)
    first = (rn == 1) & (h < 60)
    canopy = np.zeros((N, N))
    np.maximum.at(canopy, (i[first], j[first]), h[first])
    canopy = np.where(canopy > 0, canopy, maximum_filter(canopy, 3))
    smooth = gaussian_filter(canopy, 0.8)
    marks = np.zeros((N, N), int)
    count = 0
    for low, high, size in ((5, 12, 5), (12, 20, 5), (20, 60, 7)):
        for cell in np.argwhere((smooth == maximum_filter(smooth, size)) & (smooth >= low) & (smooth < high)):
            count += 1
            marks[tuple(cell)] = count
    crowns = watershed(-smooth, marks, mask=smooth >= 3)
    height = np.zeros(count + 1)
    np.maximum.at(height, crowns.ravel(), canopy.ravel())
    crowns[canopy < 0.5 * height[crowns]] = 0
    lab = crowns[i, j]
    up = (rn == 1) & (h > 3) & (lab > 0) & (h > 0.5 * height[lab])
    n = np.bincount(lab[up], minlength=count + 1)
    mean = np.bincount(lab[up], brightness[up], count + 1) / np.maximum(n, 1)
    x0, y1 = window(tile)
    np.savez(
        FOREST / f"{tile}_crowns{year}.npz",
        L=crowns,
        C=canopy.astype(np.float32),
        ht=height,
        br=mean,
        n=n,
        x0=x0,
        y1=y1,
    )
    return f"{tile} {year}: {count} trees, {first.sum() / WINDOW**2:.0f} first returns per m2, tall trees {np.percentile(height[1:], 90):.0f} m"


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("tiles", nargs="+")
    p.add_argument("--years", nargs="+", type=int, default=[2018, 2023])
    a = p.parse_args()
    with Pool(4) as pool:
        for line in pool.imap(one, [(t, y) for t in a.tiles for y in a.years]):
            print(line, flush=True)
