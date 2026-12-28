"""What an area run needs so that tiles meet: which tiles touch, and the ground each lends the next.

A tile's ground TIN made from its own returns alone stretches long, thin triangles to its edge, and the
DEM steps where it meets the next tile's TIN: a few centimetres on most cells, metres on a few. With
the neighbours' ground returns within `BORDER_M` in the TIN, both tiles get the same surface along
their shared edge. FAIB joins its tiles the same way (a 20 m buffer), and so does `rs_tile`.

A tile reads its LAZ once. As it does, it saves its *border*: the class 2 returns that lie within
`BORDER_M` of a neighbour's box. Only ground is lent: a tile's canopy still comes from its own returns.
No GPU, LAZ or raster code here, so `test_edges.py` runs anywhere.
"""

import math
import os
import struct
from pathlib import Path

import numpy as np

BORDER_M = 20.0  # the ground TIN's chunk buffer (`BUFFER` in ../chm-compare/engine_gpu.py)
HEADER_BYTES = 375


def header_box(head: bytes):
    """A LAS header's extent on whole metres (x0, y0, x1, y1): the grid `tile_products.py` uses."""
    if len(head) < 227 or head[:4] != b"LASF":
        raise ValueError("not a LAS/LAZ header")
    max_x, min_x, max_y, min_y = struct.unpack_from("<4d", head, 179)
    return math.floor(min_x), math.floor(min_y), math.ceil(max_x), math.ceil(max_y)


def neighbours(boxes: dict) -> dict:
    """For each tile, the tiles whose boxes come within BORDER_M of its own (corners included)."""
    def near(a, b):
        return (a[0] - BORDER_M < b[2] and b[0] - BORDER_M < a[2] and a[1] - BORDER_M < b[3] and b[1] - BORDER_M < a[3])

    return {t: sorted(u for u in boxes if u != t and near(boxes[t], boxes[u])) for t in boxes}


def reading_order(boxes: dict) -> list:
    """Rows across the area's shorter side, so few tiles wait for a neighbour not yet read."""
    if not boxes:
        return []
    b = np.array(list(boxes.values()), float)
    cx, cy = (b[:, 0] + b[:, 2]) / 2, (b[:, 1] + b[:, 3]) / 2
    along, across, step = (cy, cx, b[:, 3] - b[:, 1]) if np.ptp(cy) >= np.ptp(cx) else (cx, cy, b[:, 2] - b[:, 0])
    row = np.floor((along - along.min()) / np.median(step) + 0.5)
    names = list(boxes)
    return [names[i] for i in np.lexsort((across, row))]


def inside(x, y, box):
    return (x >= box[0] - BORDER_M) & (x < box[2] + BORDER_M) & (y >= box[1] - BORDER_M) & (y < box[3] + BORDER_M)


def save_border(path: Path, laz: str, box, gx, gy, gz, lend_to: dict):
    """The ground returns (offsets from the tile's x0, y1) any tile of `lend_to` (name: box) needs."""
    keep = np.zeros(gx.size, bool)
    for other in lend_to.values():
        moved = (other[0] - box[0], other[1] - box[3], other[2] - box[0], other[3] - box[3])
        keep |= inside(gx, gy, moved)
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f"{path.stem}.{os.getpid()}.part.npz")
    np.savez_compressed(part, laz=laz, lend_to=np.array(sorted(lend_to), dtype=str), origin=np.array([box[0], box[3]], float),
                        x=gx[keep], y=gy[keep], z=gz[keep])
    os.replace(part, path)
    return int(keep.sum())


def border_serves(path: Path, laz: str, tiles) -> bool:
    """Whether a border saved earlier is this file's (not an older flight's) and holds what `tiles` need."""
    try:
        with np.load(path) as b:
            return str(b["laz"]) == laz and set(tiles) <= set(b["lend_to"].tolist())
    except (OSError, ValueError, KeyError, EOFError):
        return False


def borrowed(box, paths):
    """The neighbours' ground within BORDER_M of `box`, as float32 offsets from its x0, y1."""
    xs, ys, zs = [], [], []
    for p in paths:
        with np.load(p) as b:
            ox, oy = b["origin"]
            x, y = b["x"].astype(np.float64) + (ox - box[0]), b["y"].astype(np.float64) + (oy - box[3])
            k = inside(x, y, (0, box[1] - box[3], box[2] - box[0], 0))
            xs.append(x[k])
            ys.append(y[k])
            zs.append(b["z"][k])
    if not xs:
        return tuple(np.zeros(0, np.float32) for _ in range(3))
    return tuple(np.concatenate(v).astype(np.float32) for v in (xs, ys, zs))
