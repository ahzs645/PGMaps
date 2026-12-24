"""Snow clearing priorities as lines on the campus's own walking paths.

UNBC draws its four plans as wide highlight bands. `unbc-winter.geojson` has them registered to the map. This finds
the stretches of the walking paths that each band runs along and writes them to the `snow` part of `path-edits.json`,
the file the campus editor reads and saves. Everything else in that file is kept.

    python3 scripts/indoor-maps/snow_routes.py          # report only
    python3 scripts/indoor-maps/snow_routes.py --write  # replaces the snow part

Running it with --write takes back changes to the priorities that were saved from the editor.
"""

import json
import re
import sys
from itertools import pairwise
from math import hypot
from pathlib import Path

from shapely import make_valid, transform
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import nearest_points, unary_union

HOME = Path(__file__).resolve().parents[2] / 'src/pages/dev-indoor-maps'

# The bands are about 8 m wide and were placed by eye, so a path is on one while it is within this of it.
SLACK = 1.5
# A path runs along a band when at least this share of a stretch is on it.
SHARE = 0.55
# Anything shorter crosses a band, or clips its corner.
LEAST = 12
# A road or a car park entrance that the band stops at. The path goes on over it.
GAP = 25

# What the bands cannot settle by themselves, read from the plans. By path: from, to, priority (0 for none).
REVIEWED = {
    # The bands of two priorities overlap where they meet. The change is at the junction.
    'L04': [('n0042', 'n0043', 1), ('n0043', 'n0044', 0), ('n0044', 'n0053', 3), ('n0053', 'n0054', 0)],
    'L08': [
        ('n0115', 'n0117', 3),
        ('n0117', 'n0120', 1),
        ('n0120', 'n0121', 0),
        ('n0121', 'n0134', 4),
        # The crossing at Ceremonial Road. The plan draws it a few metres south of the marked one.
        ('n0134', 'n0157', 3),
        # The trail east of Lot B. The band swings wider than the path does.
        ('n0190', 'n0204', 4),
    ],
    # Both ends of the bus loop. The east side is Priority 2 from the shelter to the west doors.
    'L10': [('n0212', 'n0220', 0), ('n0220', 'n0226', 4), ('n0226', 'n0231', 2), ('n0231', 'n0243', 3)],
    'L11': [('n0244', 'n0245', 2), ('n0245', 'n0260', 4)],
    'L18': [('n0312', 'n0332', 4)],
    'L07': [('n0096', 'n0103', 1), ('n0103', 'n0114', 4)],
    'L09': [('n0205', 'n0209', 4), ('n0209', 'n0211', 0)],
    # L07 is the path here. L19 is the other side of the same trees.
    'L19': [('n0333', 'n0112', 0)],
    # The change is 14 m past the middle of a long stretch, so it goes to the next point.
    'W27': [('n3600', 'n3702', 2), ('n3702', 'n3705', 4)],
    # A marked crossing between two priorities.
    'W40': [('n0044', 'n0288', 0)],
    # Round the courtyard by its own path. The outdoor stairs are not on the plans.
    'W34': [('n2904', 'n4405', 4)],
    'W35': [('n4401', 'n4503', 4)],
    'W36': [('n4401', 'n0249', 0)],
    'W37': [('n4403', 'n0252', 0)],
    'W38': [('n4403', 'n2802', 4)],
}
# Whole paths that are too short to tell from a crossing, or that lead to a door on the plan's list.
WHOLE = {
    'W01': 1,
    'W20': 1,
    'W21': 1,
    'W09': 2,
    'W12': 2,
    'W14': 2,
    'W28': 2,
    'W29': 2,
    'W42': 2,
    'W43': 2,
    'W22': 3,
    'W02': 4,
    'W06': 4,
}

# Walks on the plans that have no path on the map. Roughly where each runs, in metres east and north of the trail
# file's origin; the line is then moved to the middle of its band. A path's point joins the walk to that path.
WALKS = [
    ('Lot A · south sidewalk', 1, ['n0042', (96, -25), (99, -34)]),
    ('Lot A · north sidewalk', 2, ['n0289', (90, 91), (103, 94.5)]),
    ('Childcare Centre · south exit path', 2, [(-289, -95), (-296, -106), (-289, -114), (-275, -122)]),
    (
        'Childcare Centre · playground path',
        3,
        [(-257, -77), (-250, -83), (-253, -92), (-262, -98), (-269, -103), (-278, -103), (-287, -114)],
    ),
    ('Library · north drop-off', 3, ['n2104', (24, 194), (21, 183)]),
    (
        'Residence 2 · west walk',
        4,
        [(-271, 1), (-286, 9), (-299, 5), (-316, -28), (-333, -60), (-330, -67), (-318, -80), (-309, -98), (-290, -132)],
    ),
    ('Childcare Centre · north walk', 4, [(-294, -47), (-304, -62), (-311, -84), (-309, -98)]),
    ('Bioenergy · west walk', 4, ['n2503', (-235, 133), (-243, 136)]),
    ('Power plant · east walk', 4, ['n0316', (-72, 103), (-82, 106), (-80, 116)]),
    ('Conference Centre · north walk', 4, ['n0325', (-58, 48), (-69, 34)]),
    ('Library · west walk', 4, ['n0258', (-30, 193), (-15, 195), 'n3203']),
    ('Library · southwest walk', 4, [(-22, 193), (-26, 180), (-31, 166)]),
    ('Agora · upper north walk', 4, ['n0252', (-20, 113), (4, 121), (7, 130)]),
    (
        'McCaffray Hall · north walk',
        4,
        ['n3403', (-2, 38), (2, 45), (34, 54), (33, 64), (40, 73), (50, 78), 'n0046'],
    ),
    ('Teaching and Learning · west walk', 4, ['n3703', (-71, 293), (-75, 302), (-64, 301)]),
    ('Bus loop · island walk', 4, [(-47, -19), (-36, -24), (-22, -26)]),
    (
        'Sport Centre · south walk',
        4,
        ['n1703', (21, -335), (23, -347), (45, -356), (62, -359), (75, -355), (90, -353), (113, -343), (106, -331)],
    ),
    ('Sport Centre · south exit', 4, [(51, -334), (50, -346), (47, -356)]),
    ('Sport Centre · east walk', 4, [(107, -268), (126, -263), (136, -291)]),
    ('Residence 1 · south door', 4, ['n0089', (-207, 12), (-203, 25)]),
]
# Their bands lie partly over the wall they run beside. These lines go round the outside of it.
OUTSIDE = {'Childcare Centre · north walk', 'Sport Centre · south walk', 'Sport Centre · east walk'}
# UNBC's own totals, printed beside each plan's legend.
LEGEND = {1: 627, 2: 1609, 3: 860, 4: 2472}


def network(trails, paths):
    """The reviewed walking paths, as `revisePaths` in campusPaths.ts makes them: where each point is, and the points
    each path runs through."""
    at = {key: node['coordinate'] for key, node in trails['nodes'].items()} | paths['coordinates']
    joins = paths['joins']
    lines = {}
    for edge in trails['edges']:
        path = edge['sourceRoute']
        a, b = (joins.get(edge[end], edge[end]) for end in ('from', 'to'))
        if path and a != b:
            line = lines.setdefault(path, [a])
            if line[-1] != a:
                raise SystemExit(f'{path} is not one line.')
            line.append(b)
    for added in paths['additions']:
        lines[added['id']] = added['nodes']
    return at, lines


def along(points, step):
    """The places every `step` metres along a line, with both of its ends."""
    line = LineString(points)
    count = max(2, round(line.length / step))
    return [line.interpolate(i / count, normalized=True).coords[0] for i in range(count + 1)]


def centred(points, band, keep, step=2.5, reach=8):
    """A rough line moved to the middle of its band. The ends in `keep` stay where they are."""
    for _ in range(3):
        points = along(points, step)
        moved = []
        for i, (x, y) in enumerate(points):
            (ax, ay), (bx, by) = points[max(0, i - 1)], points[min(len(points) - 1, i + 1)]
            long = hypot(bx - ax, by - ay) or 1
            nx, ny = (ay - by) / long, (bx - ax) / long
            across = LineString([(x - nx * reach, y - ny * reach), (x + nx * reach, y + ny * reach)])
            cut = across.intersection(band)
            parts = [p for p in getattr(cut, 'geoms', [cut]) if p.length > 1]
            near = min(parts, key=lambda p: p.distance(LineString([(x, y), (x, y + 0.01)])), default=None)
            # Where two bands meet the cut is as long as the reach allows, and says nothing about the middle.
            fixed = (i == 0 and keep[0]) or (i == len(points) - 1 and keep[1])
            middle = near.interpolate(0.5, normalized=True) if near and near.length < 11 and not fixed else None
            moved.append((middle.x, middle.y) if middle else (x, y))
        # Each point goes towards the middle of its neighbours, which takes the corners of the band off.
        for _ in range(3):
            moved = [
                p
                if i in (0, len(moved) - 1)
                else tuple((moved[i - 1][k] + 2 * p[k] + moved[i + 1][k]) / 4 for k in (0, 1))
                for i, p in enumerate(moved)
            ]
        points = moved
    return list(LineString(points).simplify(0.12).coords)


def outside(points, walls, clear=1.5):
    """A line kept clear of the buildings, but for its two ends, which may be at a door."""
    out = [points[0]]
    for x, y in along(points, 2.5)[1:-1]:
        here = Point(x, y)
        kept = walls.buffer(clear)
        out.append(nearest_points(kept.exterior, here)[0].coords[0] if kept.contains(here) else (x, y))
    out.append(points[-1])
    for _ in range(2):
        middle = [tuple((a[k] + 2 * b[k] + c[k]) / 4 for k in (0, 1)) for a, b, c in zip(out, out[1:], out[2:])]
        out = [out[0], *middle, out[-1]]
    return list(LineString(out).simplify(0.12).coords)


def matched(line, xy, bands):
    """The priority of each stretch of a path that runs along a band."""
    stretches = [LineString([xy[a], xy[b]]) for a, b in pairwise(line)]
    found = []
    for stretch in stretches:
        least = SHARE * stretch.length
        on = [k for k, band in bands.items() if stretch.length and stretch.intersection(band).length >= least]
        found.append(min(on, default=0))
    for least, short in ((GAP, 0), (LEAST, None)):
        start = 0
        while start < len(found):
            end = start
            while end < len(found) and found[end] == found[start]:
                end += 1
            metres = sum(s.length for s in stretches[start:end])
            before = found[start - 1] if start else 0
            after = found[end] if end < len(found) else 0
            if short == 0 and not found[start] and before and before == after and metres <= least:
                found[start:end] = [before] * (end - start)
            elif short is None and found[start] and metres < least:
                found[start:end] = [before if before == after else 0] * (end - start)
            start = end
    return found


def sections(line, found):
    if found and found[0] and len(set(found)) == 1:
        return [{'priority': found[0]}]
    out, start = [], 0
    for i in range(1, len(found) + 1):
        if i == len(found) or found[i] != found[start]:
            if found[start]:
                out.append({'priority': found[start], 'from': line[start], 'to': line[i]})
            start = i
    return out


def make():
    def read(name):
        return json.loads((HOME / name).read_text())

    trails = read('trails.json')
    at, lines = network(trails, read('campus-paths.json'))
    p = trails['projection']
    mx, my = p['x_m_per_degree'], p['y_m_per_degree']

    def metres(lng, lat):
        return (lng - p['longitude']) * mx, (lat - p['latitude']) * my

    def place(x, y):
        return [round(p['longitude'] + x / mx, 7), round(p['latitude'] + y / my, 7)]

    xy = {key: metres(*c[:2]) for key, c in at.items()}
    bands = {
        f['properties']['priority']: make_valid(transform(shape(f['geometry']), lambda c: [metres(*xy) for xy in c]))
        for f in read('unbc-winter.geojson')['features']
    }
    wide = {k: unary_union(band).buffer(SLACK) for k, band in bands.items()}
    site = read('campus-site.json')
    (olng, olat), (sx, sy), unit = site['origin'], site['metres'], site['unit']
    walls = [
        Polygon([metres(olng + x * unit / sx, olat + y * unit / sy) for x, y in zip(ring[::2], ring[1::2])])
        for building in site['buildings']
        for ring in (rings[0] for rings in building['rings'])
    ]
    plan = {'walks': {}, 'sections': {}}
    long = dict.fromkeys(LEGEND, 0.0)
    for path, line in sorted(lines.items()):
        found = matched(line, xy, wide)
        if path in WHOLE:
            found = [WHOLE[path]] * len(found)
        for a, b, priority in REVIEWED.get(path, []):
            i, j = line.index(a), line.index(b)
            found[i:j] = [priority] * (j - i)
        own = sections(line, found)
        if own:
            plan['sections'][path] = own
        for k, a, b in zip(found, line, line[1:]):
            if k:
                long[k] += hypot(xy[a][0] - xy[b][0], xy[a][1] - xy[b][1])
    walks = dict.fromkeys(LEGEND, 0.0)
    for i, (name, priority, guide) in enumerate(WALKS):
        rough = [xy[g] if isinstance(g, str) else g for g in guide]
        ends = [isinstance(guide[0], str), isinstance(guide[-1], str)]
        points = centred(rough, bands[priority], ends)
        if name in OUTSIDE:
            points = outside(points, min(walls, key=lambda w: w.distance(LineString(points))))
        key = f'S{i + 1:02}'
        line = [place(*c) for c in points]
        for end, k in ((0, 0), (-1, 1)):
            if ends[k]:
                line[end] = guide[end]
        plan['walks'][key] = {'name': name, 'line': line}
        plan['sections'][key] = [{'priority': priority}]
        walks[priority] += LineString(points).length
    return plan, long, walks


def formatted(value):
    """As `formatEdits` in pathEditsFile.ts writes it: a coordinate, a run of points and a section on one line each."""
    text = json.dumps(value, indent=2, ensure_ascii=False)
    text = re.sub(r'\[\n\s+(?=[-\d"])([^\[\]]*?)\n\s+\]', lambda m: '[' + re.sub(r'\n\s+', ' ', m[1]) + ']', text)
    return re.sub(r'\{\n\s+("priority"[^{}]*?)\n\s+\}', lambda m: '{ ' + re.sub(r'\n\s+', ' ', m[1]) + ' }', text) + '\n'


if __name__ == '__main__':
    plan, long, walks = make()
    for k, total in LEGEND.items():
        both = long[k] + walks[k]
        print(f'P{k}: {long[k]:.0f} m on paths + {walks[k]:.0f} m of other walks = {both:.0f} m; plan {total} m')
    if '--write' in sys.argv:
        file = HOME / 'path-edits.json'
        edits = json.loads(file.read_text())
        edits['snow'] = {key: dict(sorted(plan[key].items())) for key in ('walks', 'sections')}
        file.write_text(formatted(edits))
        print('Wrote', file)
