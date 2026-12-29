"""Measure the campus's roads and walks: one even surface through the LiDAR's ground points.

Reads the ground points (class 2) of LidarBC's survey of July 2024 as LAZ files in EPSG:3857, as the point-cloud viewer has
them, and `campus-roads.json` and `outdoor-pieces.json` beside the page. Writes `campus-paved.bin` there: the height of each
half metre of road, parking, walk, plaza, crossing and gravel, and of one lawn, packed as `unpacked` in `groundGrade.ts` reads
it. Only `groundGrade.test.ts` uses the file, to work out `campus-grade.bin`. Write that again afterwards (see
docs/indoor-maps.md).

The surface bends as little as it can and still passes the points within about 2 cm. What is shorter than about 8 m is
smoothed away, on gravel about 5 m. Points far off it (a curb, a planter, a car) hardly count.

Run from PGMaps:  python3 scripts/indoor-maps/prepare-paving.py <folder of .laz files>     (3 minutes, 1.5 GB)
Requires numpy, scipy, shapely >= 2.1, pyproj and laspy with lazrs.
"""
from pathlib import Path
import gzip
import json
import sys

import laspy
import numpy as np
from pyproj import Transformer
import scipy.ndimage as nd
import scipy.sparse as sp
import scipy.sparse.linalg as sl
import shapely
from shapely.geometry import shape

page = Path(__file__).resolve().parents[2] / 'src/pages/dev-indoor-maps'
# `gradeGrid` in groundGrade.ts.
WEST, NORTH, COLUMNS, ROWS, BASE = -122.8188, 53.896, 1350, 1950, 700
STEP = 0.5 / 65_700, 0.5 / 111_300
METRES = STEP[0] * 65_600.33, STEP[1] * 111_250
STIFF, GRAVEL, NOISE = 20.0, 0.15, 0.02
KINDS = 'road', 'parking', 'walk', 'plaza', 'crossing', 'gravel'
near = np.ones((3, 3))


def cells(places):
    lng, lat = np.moveaxis(np.asarray(places, float), -1, 0)
    return np.stack([(lng - WEST) / STEP[0] - 0.5, (NORTH - lat) / STEP[1] - 0.5], -1)


def fill(outline, on):
    left, top, right, bottom = outline.bounds
    c0, c1 = max(0, int(left)), min(COLUMNS, int(right) + 2)
    r0, r1 = max(0, int(top)), min(ROWS, int(bottom) + 2)
    if c1 > c0 and r1 > r0:
        on[r0:r1, c0:c1] |= shapely.contains_xy(outline, *np.meshgrid(np.arange(c0, c1), np.arange(r0, r1)))


features = json.loads((page / 'campus-roads.json').read_text())['features']
paved, hard = np.zeros((2, ROWS, COLUMNS), bool)
under_roofs = []
for feature in features:
    kind = feature['properties']['kind']
    if kind not in KINDS:
        continue
    outline = shapely.transform(shape(feature['geometry']), cells)
    fill(outline, paved)
    if kind != 'gravel':
        fill(outline, hard)
    if feature['id'] in ('court', 'agora-north-passage'):
        under_roofs.append(outline.buffer(3))
# The lawn between the porch of Facilities Management and its bank is level with both, up to the head of the steps.
lawn = [
    [-122.8147310, 53.8922872],
    [-122.8147207, 53.8922884],
    [-122.8147067, 53.8922959],
    [-122.8146967, 53.8923180],
    [-122.8147052, 53.8923558],
    [-122.8147214, 53.8924063],
    [-122.8147830, 53.8923961],
]
fill(shapely.Polygon(cells(lawn)), paved)
# Steps and ramps are drawn on the ground at their foot and head.
steps = np.zeros((ROWS, COLUMNS), bool)
pieces = json.loads((page / 'outdoor-pieces.json').read_text())
for flight in pieces['stairs'] + pieces['ramps']:
    line = shapely.LineString(cells([flight['foot'], flight['head']]))
    fill(line.buffer(flight['width'] + 2, cap_style='flat'), steps)
# University Way's bridge over the creek: the points are those of the bank under it.
bridge = shapely.box(*cells([-122.80877, 53.89013]), *cells([-122.8080, 53.89057])).normalize()
over = np.zeros_like(steps)
fill(bridge, over)
paved &= ~steps & ~over

# --- The points ------------------------------------------------------------------------------
to_degrees = Transformer.from_crs(3857, 4326, always_xy=True)
found = []
for path in sorted(Path(sys.argv[1]).glob('*.laz')):
    points = laspy.read(path)
    ground = np.asarray(points.classification) == 2
    places = np.stack(to_degrees.transform(np.asarray(points.x)[ground], np.asarray(points.y)[ground]), -1)
    found.append(np.column_stack([cells(places), np.asarray(points.z)[ground]]))
points = np.vstack(found)
column, row = np.floor(points[:, 0]).astype(int), np.floor(points[:, 1]).astype(int)
points = points[(column >= 0) & (row >= 0) & (column + 1 < COLUMNS) & (row + 1 < ROWS)]
# The survey saw the upper walk where the Agora's court goes on under it.
upper = (points[:, 2] > 761.4) & np.any([shapely.contains_xy(o, points[:, 0], points[:, 1]) for o in under_roofs], 0)
points = points[~upper & ~shapely.contains_xy(bridge, points[:, 0], points[:, 1])]

# --- The surface -----------------------------------------------------------------------------
mask = nd.binary_dilation(paved, near) & ~steps & ~over
stiff = np.where(nd.binary_dilation(hard, near), 1.0, GRAVEL)
number = np.full(mask.shape, -1)
number[mask] = np.arange(mask.sum())
size = int(mask.sum())

c, r, height = points.T
i, j = np.floor(c).astype(int), np.floor(r).astype(int)
corners = np.stack([number[j, i], number[j, i + 1], number[j + 1, i], number[j + 1, i + 1]], 1)
inside = (corners >= 0).all(1)
u, v = (c - i)[inside], (r - j)[inside]
shares = np.stack([(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v], 1)
middle = np.median(height[inside])
z = height[inside] - middle
read = sp.csr_matrix((shares.ravel(), (np.repeat(np.arange(len(z)), 4), corners[inside].ravel())), (len(z), size))


def bend(places, shares, scale):
    """How much the surface bends at each cell where all of `places` beside it are paved."""
    at = np.argwhere(mask)
    beside = [(at + place).clip(0, (ROWS - 1, COLUMNS - 1)).T for place in places]
    cells = np.stack([number[a, b] for a, b in beside], 1)
    whole = (cells >= 0).all(1)
    weight = np.sqrt(np.min([stiff[a, b] for a, b in beside], 0)[whole])
    values = np.array(shares) * weight[:, None] * scale
    rows = np.repeat(np.arange(whole.sum()), len(shares))
    return sp.csr_matrix((values.ravel(), (rows, cells[whole].ravel())), (int(whole.sum()), size))


area = np.sqrt(METRES[0] * METRES[1])
bends = sp.vstack(
    [
        bend([(0, -1), (0, 0), (0, 1)], [1, -2, 1], area / METRES[0] ** 2),
        bend([(-1, 0), (0, 0), (1, 0)], [1, -2, 1], area / METRES[1] ** 2),
        bend([(0, 0), (0, 1), (1, 0), (1, 1)], [1, -1, -1, 1], np.sqrt(2) * area / (METRES[0] * METRES[1])),
    ]
)
bends = (bends.T @ bends) * STIFF
# A first guess: the mean of the points round each cell.
total, count = np.zeros((2, ROWS, COLUMNS))
np.add.at(total, (j, i), height - middle)
np.add.at(count, (j, i), 1)
guess, left = np.zeros_like(total), np.ones(mask.shape, bool)
for reach in (2, 6, 20, 60):
    share = nd.gaussian_filter(count, reach)
    known = left & (share > 0.02)
    guess[known] = nd.gaussian_filter(total, reach)[known] / share[known]
    left &= ~known
surface, trust = guess[mask], np.ones(len(z))
for _ in range(2):
    normal = (read.T @ sp.diags(trust) @ read + bends + sp.eye(size) * 1e-7).tocsr()
    diagonal = 1 / normal.diagonal()
    ahead = sl.LinearOperator((size, size), lambda x: diagonal * x)
    surface, _ = sl.cg(normal, read.T @ (trust * z), x0=surface, rtol=1e-6, maxiter=1500, M=ahead)
    off = z - read @ surface
    trust = 1 / (1 + (off / NOISE) ** 2)
print(f'{len(z)} points, half within {np.median(abs(off)) * 100:.1f} cm, 90% within {np.percentile(abs(off), 90) * 100:.1f} cm')

# --- Packed as `unpacked` reads it -------------------------------------------------------------
heights = np.zeros(mask.shape)
heights[mask] = surface + middle - BASE
heights = np.where(paved, np.round(heights * 100), 0).astype(int)
flat = heights.ravel()


def before(count, whole_row=False):
    moved = np.zeros_like(flat)
    moved[count:] = flat[:-count]
    moved = moved.reshape(heights.shape)
    if whole_row:
        moved[:, 0] = 0
    return moved


side, up, corner = before(1, True), before(COLUMNS), before(COLUMNS + 1)
latest = np.maximum.accumulate(np.where(flat > 0, np.arange(flat.size), -1))
last = np.zeros_like(flat)
last[1:] = np.where(latest[:-1] >= 0, flat[latest[:-1]], 0)
likely = np.where(up > 0, up, last.reshape(heights.shape))
likely = np.where(side > 0, side, likely)
likely = np.where((side > 0) & (up > 0) & (corner > 0), side + up - corner, likely)
off = heights - likely
code = np.where(heights > 0, np.where(off < 0, -2 * off, 2 * off + 1), 0)
packed = (code & 255).astype('u1').tobytes() + (code >> 8).astype('u1').tobytes()
(page / 'campus-paved.bin').write_bytes(gzip.compress(packed, 9, mtime=0))
print(f'{int(paved.sum())} cells')
