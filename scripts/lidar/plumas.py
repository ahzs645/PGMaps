"""Build the small paired display tiles for /dev/lidar/change from public USGS EPT.

Separate from the BC analysis pipeline. See docs/lidar-change.md for versions.
"""

import argparse
import base64
import datetime
import gzip
import json
import math
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

import laspy
import numpy as np
import pyproj
from scipy import interpolate, ndimage, spatial

from crown_proposals import proposals

PROJECTS = ("CA_NoCAL_Wildfires_PlumasNF_B2_2018", "CA_SierraNevada_4_2022")
SITES = {
    "forest": (-121.22617223824436, 39.970508275985104),
    "hillside": (-121.23320566771064, 39.97949142882356),
    "open": (-121.22851671473313, 39.970508275985104),
}
RIM = 110
XY = np.stack(np.meshgrid(np.arange(-100, 101), np.arange(-100, 101)), axis=-1).reshape(-1, 2)


def crop(project, site, cache, *, radius=RIM, max_depth=None):
    """Walk all intersecting octree nodes including their coarser parent returns."""

    def get(key):
        filename = project + ".json" if key == "ept.json" else f"{project}-{key.rsplit('/', 1)[-1]}"
        path = cache / filename
        if not path.exists():
            with urlopen(
                f"https://usgs-lidar-public.s3.amazonaws.com/{project}/{key}", timeout=45
            ) as stream:
                data = stream.read()
            path.write_bytes(data)
        return path

    root = json.loads(get("ept.json").read_text())
    assert root["srs"]["horizontal"] == "3857" and root["dataType"] == "laszip"
    bounds = root["bounds"]
    origin = pyproj.Transformer.from_crs(4326, 3857, always_xy=True).transform(*site)
    scale = math.cos(math.radians(site[1]))

    def nodes(start):
        hierarchy = json.loads(get(f"ept-hierarchy/{start}.json").read_text())
        for key, count in hierarchy.items():
            depth, i, j, _ = map(int, key.split("-"))
            if max_depth is not None and depth > max_depth:
                continue
            width = (bounds[3] - bounds[0]) / (2**depth)
            if any(
                abs(bounds[a] + width * (k + 0.5) - origin[a]) > width / 2 + radius / scale
                for a, k in enumerate((i, j))
            ):
                continue
            if count == -1:
                assert key != start
                yield from nodes(key)
            elif count > 0:
                yield key, count

    def read(item):
        key, count = item
        las = laspy.read(get(f"ept-data/{key}.laz"), laz_backend=laspy.LazBackend.Lazrs)
        assert len(las.points) == count
        p = np.column_stack((las.x, las.y, las.z, las.classification, las.gps_time))
        p[:, :2] = (p[:, :2] - origin) * scale
        return p[(abs(p[:, :2]) < radius).all(axis=1)]

    with ThreadPoolExecutor(4) as pool:
        return np.concatenate(list(pool.map(read, nodes("0-0-0-0"))))


def terrain(points):
    """Class 2 centroids on a local metre grid, limited to 5 m from observed ground."""
    g = points[points[:, 3] == 2, :3]
    i, j = np.floor(g[:, :2] + RIM).astype(int).T
    cells = i * (2 * RIM) + j
    counts = np.bincount(cells)
    sums = np.stack([np.bincount(cells, weights=v) for v in g.T], axis=1)
    means = sums[counts > 0] / counts[counts > 0, None]
    tree = spatial.cKDTree(means[:, :2])
    surface = interpolate.LinearNDInterpolator(means[:, :2], means[:, 2])

    def sample(xy):
        v = surface(xy)
        v[tree.query(xy)[0] > 5] = np.nan
        return v

    return sample


def crowns(grid, ground):
    """Illustrative crowns. Require neighboring support to reject isolated spikes."""
    robust = ndimage.rank_filter(grid, rank=-3, size=3, mode="constant")
    smooth = ndimage.gaussian_filter(np.maximum(0, robust), 1.25)
    peaks = (ndimage.maximum_filter(smooth, 7) == smooth) & (smooth > 5)
    for i, j in zip(*np.where(peaks)):
        window = grid[max(0, i - 2) : i + 3, max(0, j - 2) : j + 3]
        height = np.partition(window.ravel(), -3)[-3]
        if height < 8 or (window > 0.45 * height).sum() < 6:
            continue
        area = (grid[max(i - 4, 0) : i + 5, max(j - 4, 0) : j + 5] > 0.5 * height).sum()
        width = np.clip(np.sqrt(area) * 0.93, 0.10 * height, min(9, 0.43 * height))
        z = ground[i : i + 2, j : j + 2].mean()
        if np.isfinite(z):
            yield [j - 99.5, i - 99.5, round(z, 2), round(height, 2), round(width, 2)]


def packed(values):
    cm = np.rint(values * 100)
    assert np.nanmax(abs(cm)) < 32768
    return base64.b64encode(np.where(np.isfinite(cm), cm, -32768).astype("<i2").tobytes()).decode()


def survey(project, points, dtm, origin):
    p = points[(abs(points[:, :2]) < 100).all(axis=1) & np.isin(points[:, 3], [1, 2])]
    h = p[:, 2] - dtm(p[:, :2])
    valid = np.isfinite(h) & (h >= -1) & (h < 75)
    h = np.maximum(0, h[valid])
    p = p[valid]
    # Original LAS global encoding 17, adjusted standard GPS time. Both years use 18 leap seconds.
    epoch = datetime.date(1980, 1, 6)
    days = [
        str(epoch + datetime.timedelta(days=int(day)))
        for day in np.unique(np.floor((p[:, 4] + 1e9 - 18) / 86400))
    ]
    grid = np.full((200, 200), -1.0)
    j, i = (p[:, :2] + 100).astype(int).T
    np.maximum.at(grid, (i, j), h)
    ground = dtm(XY).reshape(201, 201) - origin
    ids = np.random.default_rng(13017).choice(len(h), 150000, replace=False)
    sample = np.column_stack([p[ids, :2], p[ids, 2] - origin, h[ids]])
    result = {
        "project": project,
        "days": days,
        "points": packed(sample),
        "total": len(p),
        "trees": list(crowns(grid, ground)),
        "ground": packed(ground),
        "canopy": packed(grid),
    }
    print(project, days, len(p), "retained returns", flush=True)
    _, pulses = np.unique(p[:, 4], return_inverse=True)
    cloud = np.round(np.column_stack([p[:, :2], h]), 2)
    return result, grid, ground, cloud, pulses



def build(name, cache, output):
    site = SITES[name]
    points = [crop(project, site, cache) for project in PROJECTS]
    surfaces = [terrain(p) for p in points]
    origin = round(np.nanmean([s([[0, 0]])[0] for s in surfaces]))
    a, b = [
        survey(project, p, surface, origin) for project, p, surface in zip(PROJECTS, points, surfaces)
    ]
    draw = min(int(row[4].max()) + 1 for row in (a, b))
    for scan, grid, _, cloud, pulses in (a, b):
        inputs = {key: scan[key] for key in ("canopy", "ground", "trees")}
        centres = subprocess.run(
            ["node_modules/.bin/tsx", Path(__file__).with_name("crown_proposals.ts")],
            input=json.dumps(inputs), text=True, capture_output=True, check=True
        )
        scan["proposals"] = proposals(cloud, pulses, json.loads(centres.stdout), len(grid), draw)
        print(len(scan["proposals"]), "review locations", flush=True)
    common = (a[1] >= 0) & (b[1] >= 0)
    for row in (a, b):
        # Match the centimetre values available to the histogram and CSV at threshold boundaries.
        v = np.rint(100 * row[1][common]) / 100
        row[0].update(
            high=round(100 * np.mean(v > 5), 1),
            low=round(100 * np.mean((v >= 0.5) & (v <= 5)), 1),
            p95=round(float(np.quantile(v, 0.95)), 1),
        )
    data = {
        "version": 1,
        "id": name,
        "site": site,
        "scans": [a[0], b[0]],
        "z": origin,
        "cells": int(common.sum()),
        "residual": round(float(np.nanmedian(b[2] - a[2])), 2),
    }
    raw = json.dumps(data, allow_nan=False, separators=(",", ":")).encode()
    (output / f"{name}.json.gz").write_bytes(gzip.compress(raw, compresslevel=6, mtime=0))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(".lidar-work/plumas"))
    parser.add_argument("--output", type=Path, default=Path("public/data/lidar/plumas"))
    parser.add_argument("--site", choices=SITES)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    args.output.mkdir(parents=True, exist_ok=True)
    for key in [args.site] if args.site else SITES:
        print("Preparing", key, flush=True)
        build(key, args.cache, args.output)
