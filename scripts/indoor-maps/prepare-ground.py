"""Stand the UNBC campus on its LiDAR ground: ground grid and floor datum.

Reads PGMaps' own LiDAR analysis products (`npm run lidar:fetch-analysis`, LidarBC 13 July 2024,
EPSG:3157, CGVD2013) and the City outlines, and writes three public files beside the page:

  campus-ground.bin      bare ground every 2 m as little-endian uint16 centimetres, 0 where unmeasured
  campus-ground.json     the grid, the inputs' digests and where Floor 1 stands
  trail-terrain.json     ground at the Sport Centre approach and bus stop

Run from PGMaps:  python3 scripts/indoor-maps/prepare-ground.py
Requires numpy, pyproj, shapely >= 2.1, tifffile and imagecodecs.
"""
from hashlib import sha256
from pathlib import Path
import json

import numpy as np
from pyproj import Transformer
import shapely
from shapely.geometry import shape
import tifffile

root = Path(__file__).resolve().parents[2]
page = root / 'src/pages/dev-indoor-maps'
lidar = root / 'public/data/lidar-analysis/bc-093g086'
WEST, NORTH = 511498, 5972415  # the analysis crop's own corner
digests = {}
for name, digest in {
    'dtm-1m.tif': 'b1259f310ceed97a11f25883d7df609390b977a293b622f9e4946a7853ad00e2',
    'dsm-1m.tif': None,
    'ground-support-distance.tif': None,
}.items():
    digests[name] = sha256((lidar / name).read_bytes()).hexdigest()
    expected = digest or json.loads((lidar / 'checksums.json').read_text()).get(name)
    if isinstance(expected, dict):
        expected = expected.get('sha256')
    if expected and digests[name] != expected:
        raise ValueError(f'{name} is not the published analysis. Check its grid and CRS first.')


def read(name):
    grid = tifffile.imread(lidar / name).astype(float)
    grid[grid < -100] = np.nan
    return grid


ground, surface, support = read('dtm-1m.tif'), read('dsm-1m.tif'), read('ground-support-distance.tif')
utm = Transformer.from_crs(4326, 3157, always_xy=True)


def outline(feature):
    city = json.loads((page / f'unbc-{feature}.geojson').read_text())
    return shapely.transform(shape(city['geometry']), utm.transform, interleaved=False)


# --- Ground grid -----------------------------------------------------------------------------
# A longitude and latitude grid so the page needs no projection. 2 m holds a footpath's grade; the
# source's own cells are 1 m. Unmeasured: under a roof, or more than 3 m from a ground return.
trails = json.loads((page / 'trails.json').read_text())
# Approach samples can be interpolated under cover. Keep these separate from the measured grid.
bus = [-122.81372868157538, 53.891912388582]
samples = {}
for node in ['n0009', 'n0010', 'n0313', 'n0079', 'n0304', 'e0236']:
    px, py = utm.transform(*(bus if node == 'e0236' else trails['nodes'][node]['coordinate']))
    h = float(ground[int(NORTH - py), int(px - WEST)])
    assert 700 < h < 800
    samples[node] = round(h, 1)
(page / 'trail-terrain.json').write_text(json.dumps(dict(trails=trails['sourceSha256'], ground=samples), indent=2) + '\n')

paths = json.loads((page / 'campus-paths.json').read_text())
nodes = np.array(
    [n['coordinate'] for n in trails['nodes'].values()] + list(paths['coordinates'].values())
)
west, south = nodes.min(0) - 0.0006
east, north = nodes.max(0) + 0.0006
# The grid keeps its corner and grows by whole cells, so the heights already in it stay as they are. It grows on a side
# where a path has less than about 7 m left, to 65 m past that path.
kept = json.loads((page / 'campus-ground.json').read_text())
step = kept['step']


def grow(cells):
    return int(np.ceil(cells)) if cells > 30 else 0


before = dict(west=grow((kept['west'] - west) / step[0]), north=grow((north - kept['north']) / step[1]))
columns = before['west'] + kept['columns'] + grow((east - kept['west']) / step[0] - kept['columns'])
lines = before['north'] + kept['rows'] + grow((kept['north'] - south) / step[1] - kept['rows'])
west, north = kept['west'] - before['west'] * step[0], kept['north'] + before['north'] * step[1]
LNG, LAT = np.meshgrid(west + (np.arange(columns) + 0.5) * step[0], north - (np.arange(lines) + 0.5) * step[1])
E, N = utm.transform(LNG, LAT)

OPEN = 2.2  # Only mask raised cells inside the City outlines.
covered = np.zeros(ground.shape, bool)
rr, cc = np.mgrid[0:ground.shape[0], 0:ground.shape[1]]
for feature in ('187676', '187677', '187629'):
    poly = outline(feature)
    x0, y0, x1, y1 = poly.bounds
    w = (slice(max(0, int(NORTH - y1)), int(NORTH - y0) + 1), slice(int(x0 - WEST), int(x1 - WEST) + 1))
    hit = shapely.contains_xy(poly, cc[w] + WEST + 0.5, NORTH - rr[w] - 0.5)
    covered[w] |= hit & (surface[w] - ground[w] > OPEN)
measured = np.where((support <= 3) & ~covered, ground, np.nan)


def sample(grid, x, y):
    """Bilinear between cell centres, using only measured corners; unmeasured where fewer than three are."""
    fx, fy = x - WEST - 0.5, NORTH - y - 0.5
    i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
    total, weight, count = np.zeros(x.shape), np.zeros(x.shape), np.zeros(x.shape, int)
    for dj in (0, 1):
        for di in (0, 1):
            a, b = j + dj, i + di
            ok = (a >= 0) & (a < grid.shape[0]) & (b >= 0) & (b < grid.shape[1])
            value = np.where(ok, grid[np.clip(a, 0, grid.shape[0] - 1), np.clip(b, 0, grid.shape[1] - 1)], np.nan)
            good = np.isfinite(value)
            part = np.abs(1 - di - (fx - i)) * np.abs(1 - dj - (fy - j))
            total += np.where(good, value * part, 0)
            weight += np.where(good, part, 0)
            count += good
    return np.where((count >= 3) & (weight > 0.2), total / np.maximum(weight, 1e-9), np.nan)


heights = sample(measured, E, N)
base = int(np.floor(np.nanmin(heights))) - 1
packed = np.where(np.isfinite(heights), np.rint((heights - base) * 100), 0).astype('<u2')
assert packed.max() < 65535
(page / 'campus-ground.bin').write_bytes(packed.tobytes())

# --- Where Floor 1 stands --------------------------------------------------------------------
# The floor drawings have a zero of their own. Each proposed entrance ties it to the ground: the
# ground at the door less the door's height in the drawing. The median resists one wrong match.
proposal = json.loads((page / 'entrances.json').read_text())
# `fitCampus(original)` in alignment.ts; campusGround.test.ts fails when the two part.
fit = [
    [0.3391907187783565, 0.0057369614207661195, -13671767.010471782],
    [0.0057369614207661195, -0.3391907187783565, 7150256.3727715425],
]
back = Transformer.from_crs(3857, 3157, always_xy=True)
doors = []
for d in proposal['candidates']:
    px, py = 500 + 5 * d['x'], 1040 + 5 * d['z']
    x, y = back.transform(*(m[0] * px + m[1] * py + m[2] for m in fit))
    r, c = int(NORTH - y), int(x - WEST)
    near = ground[r - 4:r + 5, c - 4:c + 5][support[r - 4:r + 5, c - 4:c + 5] <= 1]
    doors.append(dict(room=d['room'], height=d['height'], ground=round(float(np.median(near)), 1)))
zeros = [d['ground'] - d['height'] for d in doors]
agree = [z for z in zeros if abs(z - np.median(zeros)) < 2]
zero = float(np.mean(agree))
for d, z in zip(doors, zeros):
    print(d, f'puts Floor 1 at {z:.1f} m')

meta = dict(
    source='LidarBC 2024, tile 093G086 4.4.4, 13 July 2024',
    datum='CGVD2013',
    inputs=digests,
    trails=trails['sourceSha256'],
    paths=sha256((page / 'campus-paths.json').read_bytes()).hexdigest(),
    sha256=sha256(packed.tobytes()).hexdigest(),
    west=float(west), north=float(north), step=[float(s) for s in step], columns=columns, rows=lines, base=base,
    floor1=round(zero, 1),
    floor1Spread=round(max(agree) - min(agree), 1),
    doors=doors,
)
(page / 'campus-ground.json').write_text(json.dumps(meta, indent=2) + '\n')
print(columns, lines, f'{np.isfinite(heights).mean():.1%} measured, {np.nanmin(heights):.1f} to {np.nanmax(heights):.1f} m', 'Floor 1 at', meta['floor1'])
