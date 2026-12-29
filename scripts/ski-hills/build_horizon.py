#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow"]
# ///
"""How high the ground stands round each run and lift, for the "Sun today" bar on its details.

    uv run scripts/ski-hills/build_horizon.py [hill ...]

Run it after build_hills.py, which gives the lines, and build_land.py, which gives the mountains further off.
From places along each line it looks out in every direction and keeps the steepest angle up to the ground. The page
then only asks whether the sun is over that angle (`sunHours.ts`), with no elevation to load, on the web or a phone.

Near the hill the ground is Mapterhorn's at zoom 13 (about 6 m here, https://mapterhorn.com/attribution) or the finest
it has (Troll 12), out to NEAR_M; past it `<hill>-land.bin` (about 48 m), out to FAR_M. The first look is FIRST_M
away, so a steep slope shades itself and a bump under the skis does not. The earth's curve is taken off, less the
usual bending of light by the air. Trees and buildings are not in it: it is bare ground.

Writes `src/pages/dev-ski-hills/data/<hill>-horizon.json`: `directions` (how many, clockwise from true north) and, for
each run and lift by its id, `places` evenly along the page's own line for it, each a string of two hexadecimal digits a
direction: the angle in thirds of a degree, at most 85 degrees. Level or lower is 0.
"""

import json
import math
import struct
import sys
import urllib.error
import zlib

import numpy as np

import build_hills
from build_hills import HILLS, OUT, metres

DIRECTIONS = 72
STEPS_PER_DEGREE = 3
PLACE_EVERY_M = 150
MOST_PLACES = 16
FIRST_M, NEAR_M, FAR_M = 20, 4000, 40_000
NEAR_ZOOM = 13
EARTH_M = 6_371_000
BENDING = 0.13  # the share of the earth's curve that refraction gives back
MERCATOR_M = 40_075_016.7


def land(hill):
    """The heights in `<hill>-land.bin` (`build_land.py`), and the zoom, column and row of its corner."""
    raw = (OUT / f"{hill}-land.bin").read_bytes()
    version, zoom, left, top, columns, rows = struct.unpack("<6i", raw[:24])
    if version != 1:
        raise ValueError(f"Unknown land file {version}")
    packed = np.frombuffer(zlib.decompress(raw[24:]), np.uint8)
    shape = (rows * 256, columns * 256)
    half = shape[0] * shape[1]
    zigzag = packed[:half].astype(np.int32) | (packed[half:].astype(np.int32) << 8)
    step = ((zigzag >> 1) ^ -(zigzag & 1)).reshape(shape)
    return np.cumsum(np.cumsum(step, axis=0), axis=1).astype(np.float64), zoom, left, top


def near(points):
    """The finer ground round the points, as `land` gives its own: the finest zoom Mapterhorn has for all of it."""
    build_hills.CACHE.mkdir(parents=True, exist_ok=True)
    lat = max(abs(p[1]) for p in points)
    reach = (NEAR_M + 100) / (MERCATOR_M * math.cos(math.radians(lat)))
    xs, ys = mercator(np.array([p[:2] for p in points]))
    for zoom in range(NEAR_ZOOM, 9, -1):
        build_hills.TERRAIN_ZOOM = zoom
        terrain = build_hills.Terrain()
        n = 2**zoom
        left, right = int((xs.min() - reach) * n), int((xs.max() + reach) * n)
        top, bottom = int((ys.min() - reach) * n), int((ys.max() + reach) * n)
        try:
            rows = [np.hstack([terrain.tile(x, y) for x in range(left, right + 1)]) for y in range(top, bottom + 1)]
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            continue
        print(f"  ground near the hill at zoom {zoom}")
        # In 256-pixel tiles, as the land file counts them: a 512-pixel tile is four of the next zoom.
        return np.vstack(rows), zoom + 1, left * 2, top * 2
    raise ValueError("Mapterhorn has no ground here")


def mercator(lnglat):
    x = (lnglat[..., 0] + 180) / 360
    y = (1 - np.arcsinh(np.tan(np.radians(lnglat[..., 1]))) / math.pi) / 2
    return x, y


def heights(ground, x, y):
    grid, zoom, left, top = ground
    px = np.clip(x * 2**zoom * 256 - left * 256 - 0.5, 0, grid.shape[1] - 1.001)
    py = np.clip(y * 2**zoom * 256 - top * 256 - 0.5, 0, grid.shape[0] - 1.001)
    c, r = px.astype(int), py.astype(int)
    fx, fy = px - c, py - r
    upper = grid[r, c] * (1 - fx) + grid[r, c + 1] * fx
    lower = grid[r + 1, c] * (1 - fx) + grid[r + 1, c + 1] * fx
    return upper * (1 - fy) + lower * fy


def distances(start, end, share):
    """From start to end, each step a share of the distance and never under 6 m, so the cells ahead are not stepped over."""
    out = [start]
    while out[-1] < end:
        out.append(out[-1] + max(6.0, out[-1] * share))
    return np.array(out)


def horizon(places, fine, coarse):
    """Angles in degrees, a row a place and a column a direction."""
    lnglat = np.array(places)
    x, y = mercator(lnglat)
    unit = 1 / (MERCATOR_M * np.cos(np.radians(lnglat[:, 1])))
    foot = heights(fine, x, y)
    bearing = np.radians(np.arange(DIRECTIONS) * 360 / DIRECTIONS)
    best = np.zeros((len(places), DIRECTIONS))
    for ground, steps in ((fine, distances(FIRST_M, NEAR_M, 0.01)), (coarse, distances(NEAR_M, FAR_M, 0.008))):
        for away in steps:
            reach = (away * unit)[:, None]
            there = heights(ground, x[:, None] + np.sin(bearing) * reach, y[:, None] - np.cos(bearing) * reach)
            drop = away**2 / (2 * EARTH_M) * (1 - BENDING)
            best = np.maximum(best, np.degrees(np.arctan2(there - drop - foot[:, None], away)))
    return best


def along(line, count):
    """`count` places evenly along the line, each in the middle of its share of it."""
    at = [0.0]
    for a, b in zip(line, line[1:]):
        at.append(at[-1] + metres(a, b))
    want = (np.arange(count) + 0.5) / count * at[-1]
    return list(zip(np.interp(want, at, [p[0] for p in line]), np.interp(want, at, [p[1] for p in line])))


def build(hill_id):
    hill = json.loads((OUT / f"{hill_id}.json").read_text())
    # The same line as the page's profile (`itemProfile` in `skiHill.ts`).
    lines = {run["id"]: run["profile"] or run["parts"][0]["line"] for run in hill["runs"]}
    lines |= {lift["id"]: lift["line"] for lift in hill["lifts"]}
    places, spans = [], {}
    for key, line in lines.items():
        length = sum(metres(a, b) for a, b in zip(line, line[1:]))
        count = min(MOST_PLACES, max(2, round(length / PLACE_EVERY_M)))
        spans[key] = (len(places), len(places) + count)
        places += along(line, count)
    angles = horizon(places, near(places), land(hill_id))
    steps = np.clip(np.round(angles * STEPS_PER_DEGREE), 0, 255).astype(np.uint8)
    out = {
        "directions": DIRECTIONS,
        "stepsPerDegree": STEPS_PER_DEGREE,
        "lines": {key: [row.tobytes().hex() for row in steps[a:b]] for key, (a, b) in spans.items()},
    }
    path = OUT / f"{hill_id}-horizon.json"
    path.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"{hill_id}: {len(lines)} lines, {len(places)} places, {angles.max():.0f} degrees at most, {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    for name in sys.argv[1:] or HILLS:
        build(name)
