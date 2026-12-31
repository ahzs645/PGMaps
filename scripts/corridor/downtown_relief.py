"""Compile the City scene's *display* relief from AWS Terrain Tiles.

Run from the PGMaps root using Python 3 with Pillow. The city export
uses local east and south in metres. The elevation tile samples are
read at pixel centres and interpolated bilinearly. A 20 m output grid
does not increase the precision of the source (about 22.5 m/pixel).
The separate 100 m grid is only for the horizon beyond the city sheet.
Keep downloads in a cache outside the application.
"""

import json
import math
import sys
import urllib.request
from functools import lru_cache
from pathlib import Path

from PIL import Image

SIZE = 256
ORIGIN = (-122.746, 53.916)
SCALE = (65707.719203, 111303.437026)
TILES = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
TARGET = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/corridor/output/city-8km/relief.json"


def compile_grid(cache, zoom, half, step):
    cache.mkdir(parents=True, exist_ok=True)
    pixels = SIZE * (2**zoom)

    @lru_cache(maxsize=16)
    def tile(x, y):
        name = f"{zoom}/{x}/{y}.png"
        path = cache / name.replace("/", "-")
        if not path.exists():
            print(f"Reading {name}")
            with urllib.request.urlopen(f"{TILES}/{name}", timeout=40) as res:
                path.write_bytes(res.read())
        image = Image.open(path)
        if image.size != (SIZE, SIZE) or image.mode != "RGB":
            raise ValueError(f"Unexpected tile format in {path}")
        image.load()
        return image

    def sample(x, y):
        r, g, b = tile(x // SIZE, y // SIZE).getpixel((x % SIZE, y % SIZE))
        value = r * 256 + g + b / 256 - 32768
        if not 400 < value < 2000:
            raise ValueError(f"Elevation outside the expected local range at {x}, {y}")
        return value

    def height(east, south):
        lon = ORIGIN[0] + east / SCALE[0]
        lat = ORIGIN[1] - south / SCALE[1]
        px = (lon + 180) / 360 * pixels - 0.5
        py = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * pixels - 0.5
        x, y = math.floor(px), math.floor(py)
        dx, dy = px - x, py - y
        a = sample(x, y) * (1 - dx) + sample(x + 1, y) * dx
        b = sample(x, y + 1) * (1 - dx) + sample(x + 1, y + 1) * dx
        return round(a * (1 - dy) + b * dy, 1)

    axis = range(-half, half + 1, step)
    values = [height(x, z) for z in axis for x in axis]
    print(f"{len(axis)} x {len(axis)}, {min(values)} to {max(values)} m")
    return {"origin": ORIGIN, "side": len(axis), "spacing": step, "elevations": values}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python scripts/corridor/downtown_relief.py CACHE")
    cache = Path(sys.argv[1])
    grid = compile_grid(cache, 12, 4000, 20)
    grid["horizon"] = compile_grid(cache, 10, 12000, 100)
    TARGET.write_text(json.dumps(grid, separators=(",", ":")) + "\n")
