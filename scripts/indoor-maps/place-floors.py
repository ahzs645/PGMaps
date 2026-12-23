"""Where each floor drawing stands on the map: heights, lifts and the two visitor buildings' placement.

The main building's drawing is placed by the City alignment (`alignment.ts`). The Sport Centre (14) and
Forestry Laboratory (11) floors have their own local metres, so their outer walls are turned and moved,
never scaled, onto City outlines 187677 and 187629. Every quarter turn is tried and the best overlap kept.

Writes src/pages/dev-indoor-maps/floor-placement.json. Reads the public scene description of the pinned
OpenIndoorMaps revision (`visitor.json`) from the checkout beside PGMaps, and the LidarBC ground.

Run from PGMaps:  python3 scripts/indoor-maps/place-floors.py
Requires numpy, pyproj, scipy, shapely >= 2.1, tifffile and imagecodecs.
"""
from hashlib import sha256
from pathlib import Path
import json
import os
import subprocess

import numpy as np
from pyproj import Transformer
from scipy.optimize import least_squares
import shapely
from shapely.geometry import Polygon, shape
import tifffile

root = Path(__file__).resolve().parents[2]
page = root / 'src/pages/dev-indoor-maps'
WEST, NORTH = 511498, 5972415  # the LiDAR analysis crop's corner, as in prepare-ground.py
STOREY = 4.0  # metres between the two buildings' levels: for drawing only, not measured

revision = json.loads((page / 'visitor.json').read_text())['revision']
viewer = os.environ.get('OPENINDOORMAPS_DIR') or root.parent / 'openindoormaps'
scene = json.loads(subprocess.check_output(
    ['git', '-C', str(viewer), 'show', f'{revision}:app/campus-map/scene/scene.json']))
ground = json.loads((page / 'campus-ground.json').read_text())

# Checked on every floor since the scene was described: see confirmedLifts.ts.
confirmed = json.loads((page / 'confirmed-lifts.json').read_text())
main = {
    floor: {
        # The drawing's zero: its datum is feet above the model's zero, which the doors tie to the ground.
        'elevation': round(ground['floor1'] + info['datum'] * 0.3048, 2),
        'lifts': [[lift['name'], lift['x'] / 1000, lift['y'] / 1000, lift['z'] / 1000, int(bool(lift.get('uncertain')) and lift['name'] not in confirmed)]
                  for lift in info['lifts']],
    }
    for floor, info in scene['floors'].items()
}

# The 07-224 bay continues to the upper Agora entry beside 07-275.
# Service is unverified on both drawings. These are visual markers only.
main['1']['lifts'].append(['Lift 07-224', -15.404, 1.038, 77.54, 1])
main['2']['lifts'].append(['Lift 07-224', -15.404, 0.038, 77.54, 1])

# Shafts on the two lower drawings. Mark service as unconfirmed on both clients.
main['B']['lifts'].extend([
    ['Lift 05 Library East', 52.984, 0.025, 16.833, 1],
    ['Lift Library', 53.665, 0.025, -34.182, 1],
    ['Lift 09', 56.446, 0.025, -81.407, 1],
])

utm = Transformer.from_crs(4326, 3157, always_xy=True)
dtm = tifffile.imread(root / 'public/data/lidar-analysis/bc-093g086/dtm-1m.tif')


def height(lng, lat):
    x, y = utm.transform(lng, lat)
    c, r = int(x - WEST), int(NORTH - y)
    return float(np.nanmedian(dtm[r - 1:r + 2, c - 1:c + 2]))


source = (page / 'facility-floors.json').read_bytes()
plans = {p['id']: p for p in json.loads(source)['floors']}


def outline(levels):
    parts = []
    for level in levels:
        parts += [Polygon(q).convex_hull for q in np.reshape(plans[level]['walls'], (-1, 4, 2)) / 10]
        parts += [Polygon(t) for t in np.reshape(plans[level]['fill'], (-1, 3, 2)) / 10]
    whole = shapely.union_all([p.buffer(0.05) for p in parts if p.area > 0]).buffer(1.5).buffer(-1.5)
    return max(shapely.get_parts(whole), key=lambda p: p.area)


def place(feature, levels, entry_level, anchor):
    """`anchor` is the entrance in the drawing's own x/z; the result says where that point lands."""
    city = shape(json.loads((page / f'unbc-{feature}.geojson').read_text())['geometry'])
    origin = np.array(city.centroid.coords[0])
    lat = np.radians(origin[1])
    metres = np.array([
        111412.84 * np.cos(lat) - 93.5 * np.cos(3 * lat),
        111132.92 - 559.82 * np.cos(2 * lat) + 1.175 * np.cos(4 * lat),
    ])
    target = shapely.transform(city, lambda p: (p - origin) * metres)
    plan = outline(levels)
    ring = plan.exterior
    points = np.array([ring.interpolate(d).coords[0] for d in np.arange(0, ring.length, 0.5)])
    middle = np.array(plan.centroid.coords[0])

    def turn(angle, at):
        x, z = (np.asarray(at) - middle).T
        c, s = np.cos(angle), np.sin(angle)
        return np.c_[c * x + s * z, s * x - c * z]  # z runs down the plan

    def off(p):
        return shapely.distance(target.boundary, shapely.points(turn(p[0], points) + p[1:]))

    tries = []
    for degrees in range(0, 360, 15):
        fit = least_squares(off, [np.radians(degrees), 0, 0], loss='soft_l1').x
        there = Polygon(turn(fit[0], points) + fit[1:])
        tries.append((there.intersection(target).area / there.union(target).area, fit))
    tries.sort(key=lambda t: -t[0])
    overlap, best = tries[0]
    # The same answer turns up from several starts; the runner-up is the next one really turned.
    other = next(o for o, f in tries if abs(np.angle(np.exp(1j * (f[0] - best[0])))) > np.radians(20))
    gaps = off(best)
    at = origin + (turn(best[0], [anchor])[0] + best[1:]) / metres
    base = height(*at)
    print(feature, 'overlap', round(overlap, 3), 'next turn', round(other, 3), 'median', round(np.median(gaps), 2),
          'p90', round(np.percentile(gaps, 90), 2), 'entrance', at.round(7), 'ground', round(base, 1))
    return {
        'outline': feature,
        'anchor': list(anchor),
        'center': at.round(8).tolist(),
        'angle': round(float(best[0] % (2 * np.pi)), 5),
        'overlap': round(overlap, 3),
        'nextTurn': round(other, 3),
        'medianGap': round(float(np.median(gaps)), 2),
        'elevations': {level: round(base + STOREY * (int(level[3]) - int(entry_level[3])), 2) for level in levels},
    }


result = {
    'scene': scene['graph'],
    'facilityFloors': sha256(source).hexdigest(),
    'main': main,
    # The entrances are `sportRoom` and `entry` in facilityRoutes.ts.
    'facilities': {
        '14': place(187677, ['14-1', '14-2', '14-3'], '14-2', (-15.2, 63.5)),
        '11': place(187629, ['11-1', '11-2'], '11-1', (0.5, -16.8)),
    },
}
(page / 'floor-placement.json').write_text(json.dumps(result, indent=1) + '\n')
