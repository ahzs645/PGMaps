"""Build the one-hectare walks for /dev/lidar/walk: dense returns and the skyline round them.

The walks stand on the tiles `plumas.py` makes (`public/data/lidar/plumas`): this adds only what a person on the ground
needs and those leave out. See docs/lidar-walk.md.
"""

import argparse
import gzip
import io
import json
import math
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image

import plumas

HALF = 50  # one hectare
SHOWN = 300_000  # returns kept for display; `total` says how many the hectare has
SKY_HALF = 9600
SKY_STEP = 32
ZOOM = 12
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"


def skyline(site, cache):
    """Public terrain tiles (Terrarium) sampled on a local metre grid, south row first."""
    metres = 156543.03392804097 * math.cos(math.radians(site[1])) / 2**ZOOM
    lat = math.radians(site[1])
    x0 = (site[0] + 180) / 360 * 2**ZOOM * 256
    y0 = (1 - math.asinh(math.tan(lat)) / math.pi) / 2 * 2**ZOOM * 256
    axis = np.arange(-SKY_HALF, SKY_HALF + 1, SKY_STEP)
    px, py = x0 + axis / metres - 0.5, y0 - axis / metres - 0.5
    tx = np.arange(int(px.min() // 256), int((px.max() + 1) // 256) + 1)
    ty = np.arange(int(py.min() // 256), int((py.max() + 1) // 256) + 1)

    def tile(key):
        x, y = key
        path = cache / f"terrarium-{ZOOM}-{x}-{y}.png"
        if not path.exists():
            with urlopen(f"{TILES}/{ZOOM}/{x}/{y}.png", timeout=45) as stream:
                path.write_bytes(stream.read())
        rgb = np.asarray(Image.open(io.BytesIO(path.read_bytes())).convert("RGB"), dtype=float)
        return rgb @ [256, 1, 1 / 256] - 32768

    with ThreadPoolExecutor(8) as pool:
        read = list(pool.map(tile, [(x, y) for y in ty for x in tx]))
    rows = [np.hstack(read[i * len(tx) : (i + 1) * len(tx)]) for i in range(len(ty))]
    mosaic = np.vstack(rows)
    from scipy import ndimage

    yy, xx = np.meshgrid(py - ty[0] * 256, px - tx[0] * 256, indexing="ij")
    return ndimage.map_coordinates(mosaic, [yy, xx], order=1)


def build(name, cache, output):
    site = plumas.SITES[name]
    tile = json.loads(gzip.decompress((output.parent / "plumas" / f"{name}.json.gz").read_bytes()))
    points = plumas.crop(plumas.PROJECTS[1], site, cache)
    dtm = plumas.terrain(points)
    p = points[(abs(points[:, :2]) < HALF).all(axis=1) & np.isin(points[:, 3], [1, 2])]
    h = p[:, 2] - dtm(p[:, :2])
    valid = np.isfinite(h) & (h >= -1) & (h < 75)
    p, h = p[valid], np.maximum(0, h[valid])
    ids = np.random.default_rng(13017).permutation(len(h))[:SHOWN]
    sample = np.column_stack([p[ids, :2], p[ids, 2] - tile["z"], h[ids]])
    sky = skyline(site, cache)
    # The tiles' own ground meets the survey's at the site.
    middle = len(sky) // 2
    near = slice(middle - 3, middle + 4)
    axis = np.arange(-3, 4) * SKY_STEP
    xy = np.stack(np.meshgrid(axis, axis), axis=-1).reshape(-1, 2)
    shift = float(np.nanmedian(dtm(xy) - sky[near, near].ravel()))
    data = {
        "version": 1,
        "id": name,
        "days": tile["scans"][1]["days"],
        "total": len(h),
        "points": plumas.packed(sample),
        "skyline": {
            "half": SKY_HALF,
            "step": SKY_STEP,
            # Decimetres above the tile's zero.
            "heights": plumas.packed((sky + shift - tile["z"]) / 10),
        },
    }
    raw = json.dumps(data, allow_nan=False, separators=(",", ":")).encode()
    path = output / f"{name}.json.gz"
    path.write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))
    print(name, len(h), "returns,", len(ids), "shown; skyline moved", round(shift, 1), "m;", path.stat().st_size, "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(".lidar-work/plumas"))
    parser.add_argument("--output", type=Path, default=Path("public/data/lidar/walk"))
    parser.add_argument("--site", choices=plumas.SITES)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    args.output.mkdir(parents=True, exist_ok=True)
    for key in [args.site] if args.site else plumas.SITES:
        build(key, args.cache, args.output)
