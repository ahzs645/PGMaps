"""How far each photo sits from the LiDAR, per quarter of the forest window (up to ~7 m in the City's photos).

    python align_photos.py TILE... [--photos 2020 2023] [--lidar 2018]

The canopy map is lit from many sun positions; the one that looks most like the photo gives the shift.
"""

import argparse
import json
from multiprocessing import Pool

import numpy as np
import rasterio
from scipy.ndimage import gaussian_filter, map_coordinates

from common import FOREST, PIXEL


def shaded(canopy, azimuth, elevation, cell=0.5):
    n, m = canopy.shape
    yy, xx = np.mgrid[:n, :m].astype(float)
    dx, dy, tan = np.sin(azimuth), np.cos(azimuth), np.tan(elevation)
    shadow = np.zeros_like(canopy, bool)
    for k in range(1, int(30 / tan / cell), 2):
        shadow |= map_coordinates(canopy, [yy - dy * k, xx + dx * k], order=0, cval=0) > canopy + k * cell * tan + 0.3
    gy, gx = np.gradient(gaussian_filter(canopy, 1), cell)
    light = (np.sin(elevation) - np.cos(elevation) * (gx * dx - gy * dy)) / np.sqrt(1 + gx**2 + gy**2)
    return np.where(shadow, 0.15, 0.3 + np.clip(light, 0, 1))


def standard(a):
    return (a - a.mean()) / a.std()


def one(job):
    tile, year, lidar_year = job
    canopy = np.load(FOREST / f"{tile}_crowns{lidar_year}.npz")["C"].astype(float)
    with rasterio.open(FOREST / f"{tile}_photo{year}.tif") as s:
        photo = s.read([1, 2, 3]).astype(float).mean(0)
    at = (np.arange(632) + 0.5) * 0.5 / PIXEL  # 0.5 m grid with the 8 m margin (16 cells)
    grey = map_coordinates(gaussian_filter(photo, 3), np.meshgrid(at, at, indexing="ij"), order=1)
    best = None
    for azimuth in range(110, 261, 25):
        for elevation in (25, 40, 55):
            lit = gaussian_filter(shaded(canopy, np.radians(azimuth), np.radians(elevation)), 0.8)
            c = standard(lit[100:500, 100:500])
            score = max(
                (c * standard(grey[116 + dy : 516 + dy, 116 + dx : 516 + dx])).mean()
                for dx in range(-12, 13, 2)
                for dy in range(-12, 13, 2)
            )
            if best is None or score > best[0]:
                best = (score, azimuth, elevation, lit)
    lit, quarters = best[3], []
    for i in (16, 316):
        for j in (16, 316):
            c = standard(lit[i + 4 : i + 264, j + 4 : j + 264])
            match = {
                (dx, dy): float((c * standard(grey[i + 20 + dy : i + 280 + dy, j + 20 + dx : j + 280 + dx])).mean())
                for dx in range(-14, 15)
                for dy in range(-14, 15)
            }
            k = max(match, key=match.get)
            second = max(v for u, v in match.items() if np.hypot(u[0] - k[0], u[1] - k[1]) > 6)
            quarters.append([match[k], k[0] * 0.5, k[1] * 0.5, second])
    return dict(t=tile, y=year, sun=best[1:3], q=quarters)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("tiles", nargs="+")
    p.add_argument("--photos", nargs="+", type=int, default=[2020, 2023])
    p.add_argument("--lidar", type=int, default=2018)
    a = p.parse_args()
    out = FOREST / "shifts.json"
    done = {(r["t"], r["y"]): r for r in json.load(open(out))} if out.exists() else {}
    with Pool(4) as pool:
        for r in pool.imap(one, [(t, y, a.lidar) for t in a.tiles for y in a.photos]):
            done[r["t"], r["y"]] = r
            print(
                r["t"],
                r["y"],
                "quarters (match, east m, south m, next best match)",
                np.round(r["q"], 2).tolist(),
                flush=True,
            )
    json.dump(list(done.values()), open(out, "w"))
    print("Trust a quarter only where its match is well above the next best one.")
