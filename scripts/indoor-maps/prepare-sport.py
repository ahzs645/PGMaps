"""Make the Northern Sport Centre exterior from the three public CAD plans.

Run from PGMaps: python3 scripts/indoor-maps/prepare-sport.py (numpy, shapely >= 2.1).
City outline 187677 supplies the overall height and extent of the covered approach.
The two curved roof profiles are schematic. See docs/indoor-maps.md.
"""
from hashlib import sha256
from pathlib import Path
import gzip
import json
import struct

import numpy as np
import shapely as sh

page = Path(__file__).resolve().parents[2] / 'src/pages/dev-indoor-maps'
placement = json.loads((page / 'floor-placement.json').read_text())
fit = placement['facilities']['14']
source = (page / 'facility-floors.json').read_bytes()
city_bytes = (page / 'unbc-187677.geojson').read_bytes()
if (sha256(source).hexdigest() != placement['facilityFloors'] or
        sha256(city_bytes).hexdigest() != '822f99ca9267a26baf17f60ad6d721824e2afa3e49692fee61ec9f328668d0c4'):
    raise ValueError('Check the floor placement and covered approach against the new plans.')
city = json.loads(city_bytes)
plans = {p['id']: p for p in json.loads(source)['floors']}


def envelope(level):
    """Bridge doorway gaps, then trace only the outside of the walls in local metres."""
    plan = plans[level]
    walls = sh.convex_hull(sh.polygons(np.reshape(plan['walls'], (-1, 4, 2)) / 10))
    floor = sh.polygons(np.reshape(plan['fill'], (-1, 3, 2)) / 10)
    area = sh.union_all([*walls, *floor], grid_size=0.01)
    closed = area.buffer(0.8, join_style='mitre').buffer(-0.8, join_style='mitre')
    return sh.Polygon(max(sh.get_parts(closed), key=lambda g: g.area).exterior).simplify(0.24)


# The upper track runs around the entire field house and gym. Its four
# long straight walls separate the high halls from projecting stair bays.
track = envelope('14-3')
outline = np.array(track.exterior.coords)
edges = np.abs(np.diff(outline, axis=0))
sides = outline[:-1][edges[:, 1] > 20, 0]
ends = outline[:-1][edges[:, 0] > 25, 1]
halls = sh.box(min(sides), min(ends), max(sides), max(ends))
assert 6900 < halls.area < 7000
# The spine and stair bays reach Upper. The angled lobby and squash wing
# reach Main. Only Lower projects behind the two halls. Ignore drafting
# strokes outside the lower east stair bay.
upper = halls.union(track)
lobby = envelope('14-2')
# The central strip on Main separates the two double-height openings.
left, _, right, _ = lobby.intersection(sh.LineString([(-80, 0), (80, 0)])).bounds
assert -11 < left < -9 and 9 < right < 11
high = halls.difference(sh.box(left, min(ends), right, max(ends)))
main = upper.union(lobby)
rear = envelope('14-1').intersection(sh.box(-20, -50, 20, -20))
lower = upper.union(rear)
footprint = main.union(rear)
assert footprint.geom_type == 'Polygon' and not footprint.interiors

# Corners 61-64 of City outline 187677 span the covered west approach.
# Invert place-floors.py. Keep only the overhang beyond the lobby walls.
corners = np.array(city['geometry']['coordinates'][0][61:65])
lat = np.deg2rad(fit['center'][1])
scale = [111412.84 * np.cos(lat) - 93.5 * np.cos(3 * lat),
         111132.92 - 559.82 * np.cos(2 * lat) + 1.175 * np.cos(4 * lat)]
c, s = np.cos(fit['angle']), np.sin(fit['angle'])
canopy = sh.Polygon((corners - fit['center']) * scale @ [[c, s], [s, -c]] + fit['anchor']).difference(main)

# Heights above Lower. The City gives one building height. Intermediate caps
# follow the display storeys. Never put a floor over the track opening.
levels = fit['elevations']
base = levels['14-1']
entry = levels['14-2'] - base
track_height = levels['14-3'] - base
spine = track_height + (track_height - entry)
top = city['properties']['BuildingHeight'] + city['properties']['GroundElevation'] - base
vertices = {}
walls = []
surfaces = []


def point(p, height, rgb):
    x, z = p
    return vertices.setdefault((round(x * 1000), round(height * 1000), round(z * 1000), rgb), len(vertices))


def wall(a, b, bottom, ceiling, rgb, target, end_height=None):
    i, j = (point(p, bottom, rgb) for p in (a, b))
    k = point(a, ceiling, rgb)
    m = point(b, end_height if end_height is not None else ceiling, rgb)
    target.extend([i, k, j, j, k, m])


def shade(rgb, light):
    return sum(round((rgb >> s & 255) * light) << s for s in (16, 8, 0))


def horizontal(area, height, colour):
    for triangle in sh.get_parts(sh.constrained_delaunay_triangles(area)):
        surfaces.extend(point(p, height, colour) for p in triangle.exterior.coords[:-1])


def band(area, bottom, ceiling, above, colour, target=walls):
    for ring in sh.get_parts(sh.boundary(sh.orient_polygons(area))):
        coords = np.array(ring.coords)
        for a, b in zip(coords, coords[1:]):
            dx, dz = b - a
            rgb = shade(0x408094, 0.9 + 0.12 * (dz - 0.45 * dx) / np.hypot(dx, dz))
            # Keep below-grade wall faces visible from Lower, but let
            # terrain meet the angled lobby at its own higher grade.
            if bottom == 0 and lower.boundary.distance(sh.Point((a + b) / 2)) < 0.001:
                wall(a, b, bottom, -0.12, rgb, walls)
                wall(a, b, -0.12, ceiling, rgb, surfaces)
            else:
                wall(a, b, bottom, ceiling, rgb, target)
    horizontal(area.difference(above), ceiling, colour)


def curved_roof(rect):
    # UNBC's viewbook shows a shallow curved profile. Use one display storey
    # of rise and shade smoothly across the span. No surveyed pitch or radius.
    x0, z0, x1, z1 = rect.bounds
    rise = track_height - entry
    previous = None
    for t in np.linspace(-1, 1, 25):
        z = z0 + (z1 - z0) * (t + 1) / 2
        height = top - rise * t * t
        colour = shade(0x75c2ca, 1 - t * 0.14 - t * t * 0.05)
        i, j = (point((x, z), height, colour) for x in (x0, x1))
        if previous:
            v, h, a, b = previous
            surfaces.extend([a, b, i, b, j, i])
            for x, rgb in [(x0, 0x306577), (x1, 0x428398)]:
                wall((x, v), (x, z), spine, h, rgb, walls, height)
        previous = z, height, i, j
    for z, rgb in [(z0, 0x3e7d90), (z1, 0x346978)]:
        wall((x0, z), (x1, z), spine, top - rise, rgb, walls)


# The open track looks down onto Lower and the central part of Main.
# Keep these unlabelled slabs just below the corresponding active plan.
horizontal(lower, -0.12, 0xadc4ce)
horizontal(lobby, entry - 0.12, 0xbdd1d8)

# A zero wall base is extended into the terrain by shellVertices.
band(footprint, 0, entry, main, 0x91c5cb)
band(main, entry, track_height, upper, 0x90cdd2)
band(upper, track_height, spine, high, 0x99d6db)
for hall in sh.get_parts(high):
    curved_roof(hall)
band(canopy, track_height - 0.45, track_height - 0.2, sh.Polygon(), 0xb0dce0, surfaces)

# Same compact indexed drawing as prepare-exterior.py. Keep the skirt
# depth-tested against the ground, and lower roof faces above the DEM.
indices = walls + surfaces
header = struct.pack('<5I', 1, len(vertices), len(indices), len(walls), len(indices))
points = np.array(list(vertices), dtype='<i4').T.tobytes()
deltas = np.diff(indices, prepend=0).astype('<i4').tobytes()
(page / 'sport-exterior.bin').write_bytes(gzip.compress(header + points + deltas + b'[]', mtime=0))
print(f'{len(vertices)} vertices, {len(indices) // 3} faces, {footprint.area:.0f} m² plus {canopy.area:.0f} m² canopy')
