#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "rasterio", "scipy"]
# ///
"""Build the forest /dev/ski-hills draws: tree cover over the hill, and single trees to stand on it.

    uv run scripts/ski-hills/build_forest.py [hill ...] [--trees-only]

Run it after build_hills.py, and for a hill with a ride package after that package is rebuilt
(--trees-only then reads nothing over the network but the terrain tiles not yet kept). The canopy is
the 1 m surface less the 1 m ground of Natural Resources Canada's HRDEM mosaic (Open Government
Licence - Canada), unless the ride package supplies a satellite canopy raster. Both are read in windows.

The single trees are found once, by the ride's detector (vendor/hart-ski-hill/scripts/treetops.py),
so the map and the ride agree about where a hill's trees are. A hill with a ride package (one under
vendor/hart-ski-hill/public/hills whose centre is inside the hill's boundary: the package `ride`
names in hills.ts) takes that package's trees.bin as it is; any other hill has its trees found by
the same detector here. Either way the map then leaves out the trees on its
lifts, ungladed runs and buildings, as the ride clears its own when it starts.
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
from rasterio.warp import transform as warp_transform
from rasterio.windows import from_bounds
from scipy import ndimage

from build_hills import CACHE, GAME, HILLS, OUT, OVERPASS, Terrain, get

sys.path.insert(0, str(GAME / "scripts"))
from treetops import HRDEM, package_trees, read_canopy, trees_in  # noqa: E402

# How far past the boundary, in metres: the cover, which fades out there, and the single trees.
# `cell` is what trees are found in, and the map's own filters drawn in: 1 m where every tree is
# kept, 2 m where most are thinned out.
FOREST = {
    "revelstoke": {"cover_margin": 3000, "cover_cell": 9, "tree_margin": 900, "cell": 2},
    "troll": {"cover_margin": 1400, "cover_cell": 6, "tree_margin": 800, "cell": 2},
    "hart": {"cover_margin": 2000, "cover_cell": 5, "tree_margin": 900, "cell": 1},
}
MOST_TREES = 48_000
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


def ride_package(boundary):
    """The ride package whose hill.json centre lies inside this boundary (longitude, latitude), if any."""
    found = []
    for meta in sorted((GAME / "public" / "hills").glob("*/hill.json")):
        centre = json.loads(meta.read_text())["center"]
        x, y, inside = centre["lon"], centre["lat"], False
        for (x0, y0, *_), (x1, y1, *_) in zip(boundary, boundary[1:] + boundary[:1]):
            if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0:
                inside = not inside
        if inside:
            found.append(meta.parent)
    if len(found) > 1:
        raise SystemExit(f"More than one ride package lies in this hill: {found}")
    return found[0] if found else None


def found_trees(how, near, folder):
    """Every tree in the box `near` (Web Mercator): x, y, height and crown."""
    if folder is None:
        x, y, heights, crowns, missing = trees_in("EPSG:3857", *near, cell=how["cell"])
        print(f"  {missing:.2%} of the tree area without LiDAR")
        return x, y, heights, crowns
    crs, square, east, north, heights, crowns = package_trees(folder)
    ex, ny = warp_transform("EPSG:3857", crs, [near[0], near[2], near[2], near[0]], [near[3], near[3], near[1], near[1]])
    if min(ex) < square[0] or max(ex) > square[2] or min(ny) < square[1] or max(ny) > square[3]:
        raise SystemExit(
            f"The trees of {folder} do not reach as far as the map's; widen trees.spanM in its config or narrow tree_margin"
        )
    x, y = (np.asarray(v) for v in warp_transform(crs, "EPSG:3857", east, north))
    inside = (x >= near[0]) & (x < near[2]) & (y > near[1]) & (y <= near[3])
    print(f"  the trees of the ride package {folder.name}")
    return x[inside], y[inside], heights[inside], crowns[inside]


def build(hill_id, trees_only=False):
    hill = json.loads((OUT / f"{hill_id}.json").read_text())
    how = FOREST[hill_id]
    ring = [(to_x(p[0]), to_y(p[1])) for p in hill["boundary"]]
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    stretch = 1 / math.cos(math.radians(HILLS[hill_id]["box"][0]))  # Mercator metres to one on the ground

    def box_past(margin):
        m = margin * stretch
        return min(xs) - m, min(ys) - m, max(xs) + m, max(ys) + m

    print(hill_id)
    folder = ride_package(hill["boundary"])
    box = box_past(how["cover_margin"])
    if not trees_only:
        size = how["cover_cell"] * stretch
        shape = (round((box[3] - box[1]) / size), round((box[2] - box[0]) / size))
        # Measured three times finer than it is drawn: a cell is part trees, part gap.
        source = None
        if folder and (config := GAME / "scripts/hills" / (folder.name + ".json")).is_file():
            source = json.loads(config.read_text()).get("trees", {}).get("canopy")
        fine_shape = (shape[0] * 3, shape[1] * 3)
        fine = read_canopy(source, "EPSG:3857", box, fine_shape) if source else canopy_in(box, fine_shape)
        cover = (fine > 2.5).reshape(shape[0], 3, shape[1], 3).mean(axis=(1, 3))
        path = OUT / f"{hill_id}-cover.webp"
        Image.fromarray(np.round(cover * 255).astype("u1")).save(path, quality=72, method=6)
        print(f"  cover {cover.mean():.0%}, {path.stat().st_size / 1024:.0f} kB")

    near = box_past(how["tree_margin"])
    cell = how["cell"] * stretch
    shape = (round((near[3] - near[1]) / cell), round((near[2] - near[0]) / cell))
    grid = transform_from_bounds(*near, shape[1], shape[0])
    tx, ty, heights, crowns = found_trees(how, near, folder)
    # The map's own filters are drawn on a grid of `cell`; each tree is looked up in its cell.
    cols, rows = (np.floor(v).astype(int) for v in ~grid * (tx, ty))
    rows, cols = np.clip(rows, 0, shape[0] - 1), np.clip(cols, 0, shape[1] - 1)
    keep = np.ones(len(tx), bool)

    def mask(shapes):
        return rasterize(shapes, shape, transform=grid, all_touched=True).astype(bool) if shapes else np.zeros(shape, bool)

    line = lambda points: {"type": "LineString", "coordinates": [(to_x(p[0]), to_y(p[1])) for p in points]}
    outline = lambda points: {"type": "Polygon", "coordinates": [points]}
    grown = lambda shapes, by: ndimage.distance_transform_edt(~mask(shapes)) * how["cell"] < by if shapes else mask([])
    found = len(tx)
    keep &= ~grown([outline(b) for b in buildings_of(hill_id, near)], 2.5)[rows, cols]
    # Cables and chairs read as trees, and a mapped line can stray a few metres off its cut.
    keep &= ~grown([line(lift["line"]) for lift in hill["lifts"]], CLEAR_OF_LIFT_M)[rows, cols]
    keep &= ~grown([line(p["line"]) for r in hill["runs"] if not r["gladed"] for p in r["parts"]], CLEAR_OF_RUN_M)[
        rows, cols
    ]
    tx, ty, heights, crowns, rows, cols = tx[keep], ty[keep], heights[keep], crowns[keep], rows[keep], cols[keep]

    away = ndimage.distance_transform_edt(~mask([outline(ring)]))[rows, cols] * how["cell"]
    share = 1 - (1 - OUTSIDE_SHARE) * np.clip(away / how["tree_margin"], 0, 1)
    if len(tx) <= MOST_TREES:
        share[:] = 1
    rng = np.random.default_rng(1)
    # Weighted draw without replacement; its order is the file's.
    order = np.argsort(rng.exponential(size=len(tx)) / share)[:MOST_TREES]
    kept = len(tx)
    tx, ty, heights, crowns = tx[order], ty[order], heights[order], crowns[order]
    x, y = (tx - near[0]) / (near[2] - near[0]), (near[3] - ty) / (near[3] - near[1])
    terrain = Terrain()
    feet = [
        terrain.height(to_lng(near[0] + u * (near[2] - near[0])), to_lat(near[3] - v * (near[3] - near[1])))
        for u, v in zip(x, y)
    ]
    trees = np.zeros(len(x), dtype=[("x", "<u2"), ("y", "<u2"), ("foot", "<u2"), ("h", "u1"), ("r", "u1")])
    trees["x"], trees["y"] = np.round(x * 65535), np.round(y * 65535)
    trees["foot"] = np.round(np.array(feet) * 20)
    trees["h"] = np.round(heights * 5)
    trees["r"] = np.round(crowns * 10)

    def corners(b):
        return np.array([to_lng(b[0]), to_lat(b[1]), to_lng(b[2]), to_lat(b[3])], "<f8").tobytes()

    path = OUT / f"{hill_id}-trees.bin"
    path.write_bytes(corners(near) + corners(box) + trees.tobytes())
    print(
        f"  {len(x)} of the {kept} trees clear of lifts, runs and houses ({found} found),"
        f" median {np.median(heights):.1f} m, {path.stat().st_size / 1024:.0f} kB"
    )


if __name__ == "__main__":
    hills = [a for a in sys.argv[1:] if not a.startswith("--")]
    for item in hills or list(FOREST):
        build(item, trees_only="--trees-only" in sys.argv)
