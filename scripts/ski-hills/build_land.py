"""The mountains round a ski hill, for PGMaps Field's packed terrain.

    python3 scripts/ski-hills/build_land.py            # all hills
    python3 scripts/ski-hills/build_land.py revelstoke

Reads 16 of Mapterhorn's elevation tiles a hill (https://mapterhorn.com/attribution) at zoom 10, about 48 m to a
cell and 98 km across, and writes `src/pages/dev-ski-hills/data/<hill>-land.bin`. Metro lays the ride package's own
finer ground over it (`scripts/ski-hills/elevation-archive.mjs`), so Field's hill stands among its mountains with no network.
Run it again only to add a hill or take newer elevation.

The file: six little-endian int32 (1, the zoom of a 256-pixel tile, its first column and row, columns, rows), then
zlib. The heights are whole metres, as Mapterhorn's are at this zoom. Each is stored as its difference from the plane
through its neighbours to the left, above and above left, zigzag coded, the low bytes of all of them and then the high.
"""

import io
import json
import math
import struct
import sys
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

DATA = Path(__file__).resolve().parents[2] / "src/pages/dev-ski-hills/data"
TILES = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"
ZOOM = 10
ACROSS = 4


def read_tile(x: int, y: int) -> np.ndarray:
    request = urllib.request.Request(TILES.format(z=ZOOM, x=x, y=y), headers={"User-Agent": "pgmaps-build"})
    with urllib.request.urlopen(request, timeout=30) as reply:
        rgb = np.asarray(Image.open(io.BytesIO(reply.read())).convert("RGB")).astype(np.float64)
    if rgb.shape != (512, 512, 3):
        raise ValueError(f"Unexpected tile {rgb.shape}")
    return rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768


def build(hill: str) -> None:
    boundary = json.loads((DATA / f"{hill}.json").read_text())["boundary"]
    lng = (min(p[0] for p in boundary) + max(p[0] for p in boundary)) / 2
    lat = (min(p[1] for p in boundary) + max(p[1] for p in boundary)) / 2
    n = 2**ZOOM
    # The hill lies as near the middle as whole tiles allow.
    left = round((lng + 180) / 360 * n - ACROSS / 2)
    top = round((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n - ACROSS / 2)
    places = [(left + i % ACROSS, top + i // ACROSS) for i in range(ACROSS**2)]
    with ThreadPoolExecutor(8) as pool:
        tiles = list(pool.map(lambda at: read_tile(*at), places))
    ground = np.vstack([np.hstack(tiles[r * ACROSS : (r + 1) * ACROSS]) for r in range(ACROSS)])
    heights = np.round(ground).astype(np.int32)
    if heights.min() < -500 or heights.max() > 9000:
        raise ValueError("Heights out of range")
    step = heights.copy()
    step[:, 1:] -= heights[:, :-1]
    step[1:, :] -= heights[:-1, :]
    step[1:, 1:] += heights[:-1, :-1]
    coded = ((step << 1) ^ (step >> 31)).astype(np.uint16)
    planes = (coded & 255).astype(np.uint8).tobytes() + (coded >> 8).astype(np.uint8).tobytes()
    size = ACROSS * 2
    out = DATA / f"{hill}-land.bin"
    out.write_bytes(struct.pack("<6i", 1, ZOOM + 1, left * 2, top * 2, size, size) + zlib.compress(planes, 9))
    print(f"{out.name}: {out.stat().st_size / 1e6:.2f} MB, {heights.min()} to {heights.max()} m")


for name in sys.argv[1:] or json.loads(Path(__file__).with_name("hills.json").read_text()):
    build(name)
