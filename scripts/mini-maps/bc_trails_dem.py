"""Sample public Copernicus GLO-30 tiles along BC Albers trails at build time."""

import math
import os
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
import shapely
from pyproj import Transformer

# https://copernicus-dem-30m.s3.amazonaws.com/readme.html
BUCKET = "https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com"


def tile_name(key):
    lon, lat = key
    if not (-180 <= lon < 0 and 0 <= lat < 90):
        raise ValueError(f"Not a BC terrain tile: {key}")
    return f"Copernicus_DSM_COG_10_N{lat:02d}_00_W{-lon:03d}_00_DEM"


def check_tile(path, key):
    lon, lat = key
    with rasterio.open(path) as tile:
        x, y = tile.xy(0, 0)
        if (
            tile.crs.to_epsg() != 4326
            or tile.height != 3600
            or tile.count != 1
            or abs(x - lon) > 1e-7
            or abs(y - lat - 1) > 1e-7
            or abs(tile.transform.a * tile.width - 1) > 1e-7
            or abs(tile.transform.e * tile.height + 1) > 1e-7
        ):
            raise ValueError(f"Unexpected DEM grid for {path.name}")


def fetch_tiles(keys, cache, download):
    cache.mkdir(parents=True, exist_ok=True)

    def fetch(key):
        name = tile_name(key)
        path = cache / (name + ".tif")
        if path.is_file():
            check_tile(path, key)
        elif not download:
            raise FileNotFoundError(f"Missing {path}. To download missing tiles, add --fetch-dem.")
        else:
            with tempfile.TemporaryDirectory(dir=cache) as folder:
                tmp = Path(folder) / path.name
                subprocess.run(
                    [
                        "curl",
                        "-fsS",
                        "--retry",
                        "3",
                        "--connect-timeout",
                        "15",
                        "--max-time",
                        "180",
                        f"{BUCKET}/{name}/{path.name}",
                        "-o",
                        str(tmp),
                    ],
                    check=True,
                )
                check_tile(tmp, key)
                os.replace(tmp, path)
        return key, path

    keys = sorted(set(keys))
    with ThreadPoolExecutor(max_workers=8) as pool:
        paths = {}
        for key, path in pool.map(fetch, keys):
            paths[key] = path
            if len(paths) % 20 == 0 or len(paths) == len(keys):
                print(f"DEM tiles ready: {len(paths)}/{len(keys)}", flush=True)
    return paths


# Copernicus posts include the northern and western edges. The eastern and
# southern posts belong to the next tile. Longitude density changes at 50/60°.
def neighbours(lon, lat):
    if not (np.all((-150 < lon) & (lon < -100)) and np.all((45 < lat) & (lat < 65))):
        raise ValueError("Trail outside the supported BC terrain grid")
    y = -lat * 3600
    north = np.floor(y).astype(np.int32)
    for row, vertical in ((north, 1 - (y - north)), (north + 1, y - north)):
        south = -(row // 3600) - 1
        width = np.where(south < 50, 3600, np.where(south < 60, 2400, 1800))
        x = lon * width
        west = np.floor(x).astype(np.int32)
        for col, horizontal in ((west, 1 - (x - west)), (west + 1, x - west)):
            yield south, col // width, row % 3600, col % width, vertical * horizontal


def sample(lon, lat, cache, download):
    # Gather all four bilinear neighbours first. Open each GeoTIFF once, even
    # when a trail crosses a tile boundary or doubles back on itself.
    groups = {}
    for south, west, rows, cols, weights in neighbours(lon, lat):
        keys = south * 1000 + west
        order = np.argsort(keys, kind="stable")
        for positions in np.split(order, np.flatnonzero(np.diff(keys[order])) + 1):
            i = positions[0]
            key = (int(west[i]), int(south[i]))
            groups.setdefault(key, []).append(
                (positions, rows[positions], cols[positions], weights[positions])
            )
    paths = fetch_tiles(groups, cache, download)
    heights = np.zeros(len(lon))
    for key, blocks in groups.items():
        with rasterio.open(paths[key]) as tile:
            grid = tile.read(1, masked=True).filled(np.nan)
        for positions, rows, cols, weights in blocks:
            values = grid[rows, cols]
            if not np.all((-500 <= values) & (values <= 9000)):
                raise ValueError(f"Invalid elevation values in {paths[key]}")
            heights[positions] += values * weights
    return heights


def sample_points(line):
    xy = shapely.get_coordinates(line)
    delta = np.diff(xy, axis=0)
    distances = np.r_[0, np.cumsum(np.hypot(delta[:, 0], delta[:, 1]))]
    if not np.isfinite(distances[-1]) or distances[-1] <= 0:
        raise ValueError("A trail segment has no usable length")
    steps = np.linspace(0, distances[-1], 1 + math.ceil(distances[-1] / 30))
    return np.column_stack([np.interp(steps, distances, axis) for axis in xy.T])


def statistics(parts, length):
    gain = loss = 0.0
    for raw in parts:
        # Dampen isolated surface spikes without shifting the endpoints.
        z = raw.copy()
        z[1:-1] = (raw[:-2] + 2 * raw[1:-1] + raw[2:]) / 4
        changes = np.diff(z)
        gain += changes[changes > 0].sum()
        loss -= changes[changes < 0].sum()
    result = dict(climb=round(float(gain), 1), descent=round(float(loss), 1))
    if len(parts) != 1:
        # Never draw a false slope across a gap, or count it as a climb.
        return dict(result, terrain="cop30-parts")
    if len(z) > 101:
        z = np.interp(np.linspace(0, len(z) - 1, 101), np.arange(len(z)), z)
    return dict(
        result,
        terrain="cop30",
        profile=np.rint(z).astype(int).tolist(),
        grade=round(float(100 * (z[-1] - z[0]) / length), 1),
    )


def profiles(features, cache, download):
    slices = {}
    points = []
    offset = 0
    for fid, geometry, length in features:
        if length <= 0:
            raise ValueError(f"Missing mapped length for {fid}")
        parts = []
        for line in shapely.get_parts(geometry):
            coords = sample_points(line)
            points.append(coords)
            parts.append(slice(offset, offset + len(coords)))
            offset += len(coords)
        slices[fid] = (parts, length)
    if not points:
        return {}
    print(f"Sampling {offset:,} locations on {len(slices):,} lines", flush=True)
    transform = Transformer.from_crs(3005, 4326, always_xy=True)
    lon, lat = transform.transform(*np.concatenate(points).T)
    heights = sample(lon, lat, cache, download)
    return {
        fid: statistics([heights[part] for part in parts], length)
        for fid, (parts, length) in slices.items()
    }
