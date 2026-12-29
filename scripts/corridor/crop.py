"""Prepare a local metric strip from a LidarBC LAZ. See docs/corridor-replication.md."""

import argparse
import json
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer
from scipy.spatial import cKDTree

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("scan", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument(
    "--origin",
    nargs=2,
    type=float,
    default=[511520, 5960457],
    help="East and north in projected metres",
)
parser.add_argument("--bearing", type=float, default=270)
parser.add_argument("--length", type=int, default=1620)
parser.add_argument("--width", type=float, default=36)
args = parser.parse_args()
if args.length < 1 or args.width <= 0:
    parser.error("Strip dimensions must be positive")

# x follows the span direction, y points to the right. Keep the extra
# margin for ground searches but do not output that margin.
angle = np.deg2rad(args.bearing)
u = np.array([np.sin(angle), np.cos(angle)])
v = np.array([u[1], -u[0]])
origin = np.array(args.origin)
ground, returns = [], []
with laspy.open(args.scan) as src:
    crs = src.header.parse_crs()
    if crs is None or not crs.is_projected or crs.axis_info[0].unit_name != "metre":
        raise ValueError("Use a LAZ file in a projected metre CRS")
    to_geo = Transformer.from_crs(crs.to_2d(), 4326, always_xy=True)
    for c in src.chunk_iterator(1_000_000):
        e = np.asarray(c.x) - origin[0]
        n = np.asarray(c.y) - origin[1]
        x = e * u[0] + n * u[1]
        y = e * v[0] + n * v[1]
        cls = np.asarray(c.classification)
        area = (x >= 0) & (x < args.length) & (np.abs(y) < args.width / 2)
        margin = (x >= -8) & (x < args.length + 8) & (np.abs(y) < args.width / 2 + 8)
        for sel, target in [
            (area & (cls == 1), returns),
            (margin & (cls == 2), ground),
        ]:
            if sel.any():
                multi = (np.asarray(c.return_number)[sel] == 1) & (
                    np.asarray(c.number_of_returns)[sel] > 1
                )
                target.append(
                    np.column_stack((x[sel], y[sel], np.asarray(c.z)[sel], multi))
                )
if not ground or not returns:
    raise ValueError("No ground or unclassified returns in this strip")
g = np.vstack(ground)
p = np.vstack(returns)
tree = cKDTree(g[:, :2])
dist, idx = tree.query(p[:, :2])
keep = (dist < 3) & (p[:, 2] - g[idx, 2] > 2)
high = np.column_stack([p[keep, :3], g[idx[keep], 2], p[keep, 3]])


# Small reference grid for bilinear lookup of geographic points in this strip.
def grid_row(x):
    samples = []
    for y in [-args.width / 2, 0, args.width / 2]:
        E, N = origin + x * u + y * v
        d, i = tree.query((x, y), k=20)
        z = round(float(np.median(g[i, 2])), 2) if d[-1] < 6 else None
        samples.append([*to_geo.transform(E, N), z])
    return samples


surface = [grid_row(x) for x in range(int(args.length) + 1)]
args.output.write_text(
    json.dumps(
        dict(
            file=args.scan.name,
            half=args.width / 2,
            surface=surface,
            points=high.round(3).tolist(),
        ),
        allow_nan=False,
        separators=(",", ":"),
    )
)
print(args.scan.name, len(high), "elevated returns")
