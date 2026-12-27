"""Make the Northern Sport Centre exterior from the three public CAD plans.

Run from PGMaps: python3 scripts/indoor-maps/prepare-sport.py (numpy, shapely >= 2.1).
City outline 187677 supplies the extent of the covered approach. The curve of the
two halls is from the public LiDAR surface. See docs/indoor-maps.md.
"""
from hashlib import sha256
import json

import numpy as np
import shapely as sh

from facility_mesh import Shell, envelope, page, placement, plans, straight
from facility_rooms import polygon

fit = placement['facilities']['14']
city_bytes = (page / 'unbc-187677.geojson').read_bytes()
if sha256(city_bytes).hexdigest() != '822f99ca9267a26baf17f60ad6d721824e2afa3e49692fee61ec9f328668d0c4':
    raise ValueError('Check the covered approach against the new outline.')
city = json.loads(city_bytes)

# The upper track runs around the entire field house and gym. Its four
# long straight walls separate the high halls from projecting stair bays.
track = envelope('14-3')
outline = np.array(track.exterior.coords)
edges = np.abs(np.diff(outline, axis=0))
sides = outline[:-1][edges[:, 1] > 20, 0]
ends = outline[:-1][edges[:, 0] > 25, 1]
halls = sh.box(min(sides), min(ends), max(sides), max(ends))
assert 6900 < halls.area < 7000


def beyond(area, of, least=0.5):
    """What of a level stands out past another. The drawings of the levels differ by up to 0.2 m along the same walls."""
    past = area.difference(of)
    return sh.get_parts(past.buffer(-least / 2, join_style='mitre').buffer(least / 2 + 0.001, join_style='mitre'))


# The spine and stair bays reach Upper. The angled lobby and squash wing
# reach Main. Only Lower projects behind the two halls. Ignore drafting
# strokes outside the lower east stair bay.
upper = sh.union_all([halls, *[sh.box(*p.bounds) for p in beyond(track, halls)]], grid_size=0.01)
lobby = envelope('14-2')
# The central strip on Main separates the two double-height openings.
left, _, right, _ = lobby.intersection(sh.LineString([(-80, 0), (80, 0)])).bounds
assert -11 < left < -9 and 9 < right < 11
high = halls.difference(sh.box(left, min(ends), right, max(ends)))
main = straight(sh.union_all([upper, *beyond(lobby, upper)], grid_size=0.01).buffer(0.1, join_style='mitre').buffer(-0.1, join_style='mitre'))
rear = sh.box(*envelope('14-1').intersection(sh.box(-20, -50, 20, -23.8)).bounds)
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
# Both ends of the halls in the LidarBC surface of 2024 agree to 0.05 m. Their middle has no readings.
top, rise = 18.4, 5.5
mesh = Shell(lower)


def curved_roof(rect):
    # One smooth curve across the span, shaded towards the eaves.
    x0, z0, x1, z1 = rect.bounds
    previous = None
    for t in np.linspace(-1, 1, 25):
        z = z0 + (z1 - z0) * (t + 1) / 2
        height = top - rise * t * t
        colour = mesh.shade(0xb6cfd9, 1 - t * 0.085 - t * t * 0.02)
        i, j = (mesh.point((x, z), height, colour) for x in (x0, x1))
        if previous:
            v, h, a, b = previous
            mesh.surfaces.extend([a, b, i, b, j, i])
            for x, rgb in [(x0, 0x758c9c), (x1, 0x92abb8)]:
                mesh.wall((x, v), (x, z), spine, h, rgb, mesh.walls, height)
        previous = z, height, i, j
    for z, rgb in [(z0, 0x8a9da9), (z1, 0x758c9c)]:
        mesh.wall((x0, z), (x1, z), spine, top - rise, rgb, mesh.walls)


# The open track looks down onto Lower and the central part of Main.
# Keep these unlabelled slabs just below the corresponding active plan.
# Paint the two halls into the Lower slab itself. These muted patches
# give context through Main and Upper without creating a pickable floor
# across the void or stacking coplanar triangles over one another.
slab = lower
for cell in plans['14-1']['cells']:
    if 'markings' not in cell:
        continue
    surface = polygon([np.array(r) / 1000 for r in cell['rings']]).intersection(slab)

    def painted(name):
        lines = sh.linestrings(np.reshape(cell.get(name, []), (-1, 2, 3))[:, :, [0, 2]])
        return sh.union_all(sh.buffer(lines, .11, cap_style='square'), grid_size=.001).simplify(.025)

    paint = painted('markings')
    yellow = sh.difference(painted('yellowMarkings'), paint, grid_size=.001)
    lines = sh.union_all([paint, yellow], grid_size=.001)
    assert surface.covers(lines)
    mesh.horizontal(surface.difference(lines), -.12, 0x8eb9ad if cell['use'] == 'field' else 0xcdbd9b)
    mesh.horizontal(paint, -.12, 0xeaf2f1)
    if not yellow.is_empty:
        mesh.horizontal(yellow, -.12, 0xe0b868)
    slab = slab.difference(surface)
mesh.horizontal(slab, -0.12, 0xadc4ce)
mesh.horizontal(lobby, entry - 0.12, 0xbdd1d8)

# A zero wall base is extended into the terrain by shellVertices.
mesh.band(footprint, 0, entry, main, 0xaac3ce)
mesh.band(main, entry, track_height, upper, 0xb0c9d3)
mesh.band(upper, track_height, spine, high, 0xc6dbe1)
for hall in sh.get_parts(high):
    curved_roof(hall)
mesh.band(canopy, track_height - 0.45, track_height - 0.2, sh.Polygon(), 0xd5dedf, mesh.surfaces)

mesh.write('sport-exterior.bin')
print(f'{footprint.area:.0f} m² plus {canopy.area:.0f} m² canopy')
