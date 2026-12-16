#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "rasterio", "scipy"]
# ///
"""Build the forest /dev/ski-hills draws: tree cover over the hill, and single trees to stand on it.

    uv run scripts/ski-hills/build_forest.py [hill ...]

Run it after build_hills.py. The canopy is the 1 m surface less the 1 m ground of Natural Resources
Canada's HRDEM mosaic (Open Government Licence - Canada), read over HTTP and never downloaded whole.
Tree feet are sampled from the Mapterhorn tiles the page draws, so a tree stands on the ground under it.

Writes to src/pages/dev-ski-hills/data:
  <hill>-cover.webp   share of the ground under trees, 0 to 255, square to Web Mercator
  <hill>-trees.bin    the trees' box and then the cover's, each west, south, east, north as Float64,
                      then 8 bytes a tree:
                      Uint16 x and y (share of its box in Web Mercator, from the north-west corner),
                      Uint16 foot (1/20 m), Uint8 height (1/5 m), Uint8 crown radius (1/10 m).
                      The trees are in random order: any first part of them is an even, thinner forest.
"""

import json
import math
import sys
import urllib.parse

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_bounds as transform_from_bounds
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds
from scipy import ndimage

from build_hills import CACHE, HILLS, OUT, OVERPASS, Terrain, get

HRDEM = "/vsicurl/https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/2_4-mosaic-1m-{}.tif"
# How far past the boundary, in metres: the cover, which fades out there, and the single trees.
# `cell` is what trees are found in: 1 m where every tree is kept, 2 m where most are thinned out.
FOREST = {
    "revelstoke": {"cover_margin": 3000, "cover_cell": 9, "tree_margin": 900, "cell": 2},
    "hart": {"cover_margin": 2000, "cover_cell": 5, "tree_margin": 900, "cell": 1},
}
MOST_TREES = 48_000
MIN_TREE_M = 3.0
OUTSIDE_SHARE = 0.3  # of the trees at the margin's outer edge, against those inside the boundary
CLEAR_OF_LIFT_M, CLEAR_OF_RUN_M = 7, 6
RADIUS = 6378137.0

to_x = lambda lng: math.radians(lng) * RADIUS
to_y = lambda lat: math.asinh(math.tan(math.radians(lat))) * RADIUS
to_lng = lambda x: math.degrees(x / RADIUS)
to_lat = lambda y: math.degrees(math.atan(math.sinh(y / RADIUS)))


def read(kind, box, shape):
    with rasterio.open(HRDEM.format(kind)) as src, WarpedVRT(src, crs="EPSG:3857", resampling=Resampling.bilinear) as vrt:
        window = from_bounds(*box, vrt.transform)
        band = vrt.read(1, window=window, out_shape=shape, masked=True, resampling=Resampling.average)
    return band


def canopy_in(box, shape):
    surface, ground = read("dsm", box, shape), read("dtm", box, shape)
    missing = np.ma.getmaskarray(surface) | np.ma.getmaskarray(ground)
    print(f"  canopy {shape[1]} x {shape[0]}, {missing.mean():.2%} without LiDAR")
    return np.clip(np.where(missing, 0, surface.filled(0) - ground.filled(0)), 0, 45).astype("float32")


def buildings_of(hill_id, box):
    path = CACHE / f"{hill_id}-buildings.json"
    if not path.exists():
        where = ",".join(f"{v:.5f}" for v in (to_lat(box[1]), to_lng(box[0]), to_lat(box[3]), to_lng(box[2])))
        query = f'[out:json][timeout:90];way["building"]({where});out geom;'
        path.write_bytes(get(OVERPASS, urllib.parse.urlencode({"data": query}).encode()))
    ways = json.loads(path.read_bytes())["elements"]
    return [[(to_x(p["lon"]), to_y(p["lat"])) for p in way["geometry"]] for way in ways if len(way.get("geometry") or []) > 3]


def build(hill_id):
    hill = json.loads((OUT / f"{hill_id}.json").read_text())
    how = FOREST[hill_id]
    ring = [(to_x(p[0]), to_y(p[1])) for p in hill["boundary"]]
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    stretch = 1 / math.cos(math.radians(HILLS[hill_id]["box"][0]))  # Mercator metres to one on the ground

    def box_past(margin):
        m = margin * stretch
        return min(xs) - m, min(ys) - m, max(xs) + m, max(ys) + m

    print(hill_id)
    box = box_past(how["cover_margin"])
    size = how["cover_cell"] * stretch
    shape = (round((box[3] - box[1]) / size), round((box[2] - box[0]) / size))
    # Measured three times finer than it is drawn: a cell is part trees, part gap.
    fine = canopy_in(box, (shape[0] * 3, shape[1] * 3))
    cover = (fine > 2.5).reshape(shape[0], 3, shape[1], 3).mean(axis=(1, 3))
    path = OUT / f"{hill_id}-cover.webp"
    Image.fromarray(np.round(cover * 255).astype("u1")).save(path, quality=72, method=6)
    print(f"  cover {cover.mean():.0%}, {path.stat().st_size / 1024:.0f} kB")

    near = box_past(how["tree_margin"])
    cell = how["cell"] * stretch
    shape = (round((near[3] - near[1]) / cell), round((near[2] - near[0]) / cell))
    grid = transform_from_bounds(*near, shape[1], shape[0])
    canopy = canopy_in(near, shape)
    smooth = ndimage.gaussian_filter(canopy, 0.8 / how["cell"])
    tops = np.zeros(shape, bool)
    for low, high, radius in ((MIN_TREE_M, 8, 1), (8, 16, 2), (16, 99, 3)):
        r = max(1, round(radius / how["cell"]))
        yy, xx = np.ogrid[-r : r + 1, -r : r + 1]
        highest = ndimage.maximum_filter(smooth, footprint=xx * xx + yy * yy <= r * r + 1)
        tops |= (smooth == highest) & (canopy >= low) & (canopy < high)
    # A roof is flat; a crown is not.
    mean = ndimage.uniform_filter(canopy, 5)
    rough = np.sqrt(np.maximum(0, ndimage.uniform_filter(canopy**2, 5) - mean**2))
    tops &= ~((rough < 0.6) & (canopy < 12))

    def mask(shapes):
        return rasterize(shapes, shape, transform=grid, all_touched=True).astype(bool) if shapes else np.zeros(shape, bool)

    line = lambda points: {"type": "LineString", "coordinates": [(to_x(p[0]), to_y(p[1])) for p in points]}
    outline = lambda points: {"type": "Polygon", "coordinates": [points]}
    grown = lambda shapes, by: ndimage.distance_transform_edt(~mask(shapes)) * how["cell"] < by if shapes else mask([])
    tops &= ~grown([outline(b) for b in buildings_of(hill_id, near)], 2.5)
    # Cables and chairs read as trees, and a mapped line can stray a few metres off its cut.
    tops &= ~grown([line(lift["line"]) for lift in hill["lifts"]], CLEAR_OF_LIFT_M)
    tops &= ~grown([line(p["line"]) for r in hill["runs"] if not r["gladed"] for p in r["parts"]], CLEAR_OF_RUN_M)

    rows, cols = np.nonzero(tops)
    heights = canopy[rows, cols]
    away = ndimage.distance_transform_edt(~mask([outline(ring)]))[rows, cols] * how["cell"]
    share = 1 - (1 - OUTSIDE_SHARE) * np.clip(away / how["tree_margin"], 0, 1)
    if len(rows) <= MOST_TREES:
        share[:] = 1
    rng = np.random.default_rng(1)
    # Weighted draw without replacement; its order is the file's.
    order = np.argsort(rng.exponential(size=len(rows)) / share)[:MOST_TREES]
    found = len(rows)
    rows, cols, heights = rows[order], cols[order], heights[order]
    x, y = (cols + 0.5) / shape[1], (rows + 0.5) / shape[0]
    terrain = Terrain()
    feet = [
        terrain.height(to_lng(near[0] + u * (near[2] - near[0])), to_lat(near[3] - v * (near[3] - near[1])))
        for u, v in zip(x, y)
    ]
    trees = np.zeros(len(x), dtype=[("x", "<u2"), ("y", "<u2"), ("foot", "<u2"), ("h", "u1"), ("r", "u1")])
    trees["x"], trees["y"] = np.round(x * 65535), np.round(y * 65535)
    trees["foot"] = np.round(np.array(feet) * 20)
    trees["h"] = np.round(heights * 5)
    trees["r"] = np.round(np.clip(0.6 + 0.11 * heights, 0.8, 3.6) * 10)

    def corners(b):
        return np.array([to_lng(b[0]), to_lat(b[1]), to_lng(b[2]), to_lat(b[3])], "<f8").tobytes()

    path = OUT / f"{hill_id}-trees.bin"
    path.write_bytes(corners(near) + corners(box) + trees.tobytes())
    print(f"  {len(x)} of {found} trees, median {np.median(heights):.1f} m, {path.stat().st_size / 1024:.0f} kB")


if __name__ == "__main__":
    for item in sys.argv[1:] or list(FOREST):
        build(item)
