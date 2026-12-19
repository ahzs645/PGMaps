"""Stand the UNBC campus on its LiDAR ground: lab roofs, ground grid and floor datum.

Reads PGMaps' own LiDAR analysis products (`npm run lidar:fetch-analysis`, LidarBC 13 July 2024,
EPSG:3157, CGVD2013) and the City outlines, and writes four public files beside the page:

  campus-buildings.json  roof planes of the Forestry Laboratory (City outline 187629)
  campus-ground.bin      bare ground every 2 m as little-endian uint16 centimetres, 0 where unmeasured
  campus-ground.json     the grid, the inputs' digests and where Floor 1 stands
  trail-terrain.json     ground at the Sport Centre approach and bus stop

Run from PGMaps:  python3 scripts/indoor-maps/prepare-ground.py
Requires numpy, pyproj, scipy, shapely >= 2.1, tifffile and imagecodecs.
"""
from hashlib import sha256
from pathlib import Path
import json

import numpy as np
from pyproj import Transformer
from scipy.ndimage import distance_transform_edt, label, median_filter, minimum_filter
import shapely
from shapely.geometry import shape
import tifffile

root = Path(__file__).resolve().parents[2]
page = root / 'src/pages/dev-indoor-maps'
lidar = root / 'public/data/lidar-analysis/bc-093g086'
WEST, NORTH = 511498, 5972415  # the analysis crop's own corner
LEFT, TOP = 560, 520  # the window worked on, in cells from that corner
WIDTH, HEIGHT = 360, 520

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
geo = Transformer.from_crs(3157, 4326, always_xy=True)
web = Transformer.from_crs(3157, 3857, always_xy=True)


def outline(feature):
    city = json.loads((page / f'unbc-{feature}.geojson').read_text())
    return shapely.transform(shape(city['geometry']), utm.transform, interleaved=False)


# --- Roofs -----------------------------------------------------------------------------------
# Neighbouring cells within STEP of each other are one roof; a bigger jump is a wall. Each roof is
# one plane, so it stays a few triangles and its edges stay straight.
STEP = 0.7
SMALLEST = 14  # m2: smaller pieces are plant, vents and edge cells, and join the roof they touch
OPEN = 2.2  # m above the ground: lower cells are courtyard, and the terrain shows there


def roofs(feature):
    poly = outline(feature)
    x0, y0, x1, y1 = (int(v) for v in poly.buffer(6).bounds)
    cols, rows = np.arange(x0, x1), np.arange(y1, y0, -1)
    r, c = NORTH - rows, cols - WEST
    top = median_filter(surface, 3)[np.ix_(r, c)]
    base = ground[np.ix_(r, c)]
    X, Y = np.meshgrid(cols + 0.5, rows - 0.5)
    inside = shapely.contains_xy(poly, X, Y)
    built = inside & (top - base > OPEN) & np.isfinite(top)

    # Cells join across an edge when their heights agree.
    n = np.arange(built.size).reshape(built.shape)
    parent = np.arange(built.size)

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in (((slice(None), slice(None, -1)), (slice(None), slice(1, None))),
                 ((slice(None, -1), slice(None)), (slice(1, None), slice(None)))):
        join = built[a] & built[b] & (np.abs(top[a] - top[b]) < STEP)
        for i, j in zip(n[a][join], n[b][join]):
            parent[find(i)] = find(j)
    piece = np.where(built, np.array([find(i) for i in range(built.size)]).reshape(built.shape), -1)

    # A gently climbing chain can join two levels: split a piece whose heights are not one plane.
    def plane(mask):
        A = np.column_stack((X[mask] - x0, Y[mask] - y0, np.ones(mask.sum())))
        z = top[mask]
        keep = np.ones(len(z), bool)
        for _ in range(4):
            fit = np.linalg.lstsq(A[keep], z[keep], rcond=None)[0]
            error = np.abs(A @ fit - z)
            keep = error < max(0.25, 2.5 * np.median(error))
        if np.hypot(*fit[:2]) > 1:  # steeper than 45 degrees is an edge, not a roof
            fit = np.array([0, 0, np.median(z)])
        return fit, np.median(np.abs(A @ fit - z))

    ids, fits, next_id = np.full(built.shape, -1), {}, 0
    queue = [piece == i for i in np.unique(piece[built])]
    while queue:
        mask = queue.pop()
        if mask.sum() < SMALLEST:
            continue
        fit, spread = plane(mask)
        z = top[mask]
        if spread > 0.45 and mask.sum() > 4 * SMALLEST:
            # Cut at the widest part of the height histogram's emptiest band.
            cut = np.median(z)
            best = None
            for q in np.linspace(np.percentile(z, 12), np.percentile(z, 88), 24):
                low, high = z[z < q], z[z >= q]
                cost = low.var() * len(low) + high.var() * len(high)
                if best is None or cost < best:
                    best, cut = cost, q
            parts = []
            for side in (mask & (top < cut), mask & (top >= cut)):
                lab, k = label(side)
                parts += [lab == i for i in range(1, k + 1)]
            if max(p.sum() for p in parts) < mask.sum():
                queue += parts
                continue
        ids[mask] = next_id
        fits[next_id] = fit
        next_id += 1
    # Every other built cell, and a rim outside the outline, takes the nearest roof.
    nearest = distance_transform_edt(ids < 0, return_distances=False, return_indices=True)
    filled = ids[tuple(nearest)]
    courtyard = inside & ~built
    lab, k = label(courtyard)
    for i in range(1, k + 1):  # a stray low cell is not a courtyard
        if (lab == i).sum() < 40:
            courtyard[lab == i] = False
    filled = np.where(courtyard, next_id, filled)

    cells = shapely.box(X - 0.5, Y - 0.5, X + 0.5, Y + 0.5)
    near = shapely.contains_xy(poly.buffer(4), X, Y)
    shapes, keys = [], []
    for i in range(next_id + 1):
        mask = near & (filled == i)
        if not mask.any():
            continue
        for part in shapely.get_parts(shapely.union_all(cells[mask])):
            shapes.append(part)
            keys.append(i)
    # Shared edges are simplified once, so neighbours still meet; then the City's outline trims them.
    clean = shapely.coverage_simplify(np.array(shapes), 2.2)
    parts = []
    for key, piece_shape in zip(keys, clean):
        if key == next_id:
            continue
        for part in shapely.get_parts(shapely.intersection(shapely.make_valid(piece_shape), poly)):
            # Slivers along a courtyard are railings and steps, not roofs.
            if part.geom_type == 'Polygon' and part.area >= 12 and not part.buffer(-0.8).is_empty:
                parts.append((key, part.simplify(0.15)))

    origin = np.array(poly.centroid.coords[0])
    lng, lat = geo.transform(*origin)
    shrink = np.cos(np.deg2rad(lat))
    home = np.array(web.transform(*origin))

    def place(x, y):
        return (np.array(web.transform(x, y)).T - home) * shrink

    result, errors = [], []
    for key, part in parts:
        fit = fits[key]
        mask = filled == key
        lo, hi = np.percentile(top[mask & built], [3, 97])
        inner = shapely.contains_xy(part, X, Y)
        if inner.sum():
            errors.append((top[inner] - np.clip(fit[0] * (X[inner] - x0) + fit[1] * (Y[inner] - y0) + fit[2], lo, hi)))
        faces = [np.array(t.exterior.coords)[:3] for t in shapely.get_parts(shapely.constrained_delaunay_triangles(part))]
        rings = [np.array(part.exterior.coords)[:-1]] + [np.array(h.coords)[:-1] for h in part.interiors]
        points, index = [], {}

        def vertex(p):
            k = (round(p[0], 3), round(p[1], 3))
            if k not in index:
                index[k] = len(points)
                z = np.clip(fit[0] * (p[0] - x0) + fit[1] * (p[1] - y0) + fit[2], lo, hi)
                points.append([*place(*p), z])
            return index[k]

        ring_index = [[vertex(p) for p in ring] for ring in rings]
        triangles = [vertex(p) for face in faces for p in face]
        # Walls run to below the lowest ground they can meet, so no slope leaves one hanging.
        foot = np.nanmin(minimum_filter(np.where(np.isfinite(base), base, 9999), 5)[inner]) if inner.any() else np.nanmin(base)
        result.append(dict(
            foot=int(round((foot - 2) * 100)),
            vertices=[int(round(v * 100)) for p in points for v in p],
            triangles=triangles,
            rings=ring_index,
        ))
    e = np.concatenate(errors)
    area = sum(p.area for _, p in parts)
    print(feature, f'{len(result)} roofs, {sum(len(p["triangles"]) // 3 for p in result)} triangles,',
          f'{area:.0f} of {poly.area:.0f} m2 built, plane against DSM: median {np.nanmedian(np.abs(e)):.2f} m,',
          f'90% within {np.nanpercentile(np.abs(e), 90):.2f} m')
    return dict(feature=int(feature), center=[round(lng, 8), round(lat, 8)], parts=result)


# The main campus comes from prepare-exterior.py. Use its City polygon
# only to mask unmeasured ground under buildings in the grid below.
buildings = [roofs('187629')]
(page / 'campus-buildings.json').write_text(json.dumps(buildings, separators=(',', ':')) + '\n')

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
step = [2 / (111320 * np.cos(np.deg2rad(53.891))), 2 / 111320]
columns, lines = int((east - west) / step[0]), int((north - south) / step[1])
LNG, LAT = np.meshgrid(west + (np.arange(columns) + 0.5) * step[0], north - (np.arange(lines) + 0.5) * step[1])
E, N = utm.transform(LNG, LAT)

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
    [0.33919074438927316, 0.005736962441702585, -13671766.823822519],
    [0.005736962441702585, -0.33919074438927316, 7150257.085958667],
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
