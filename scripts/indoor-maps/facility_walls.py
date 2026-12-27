"""Walls, counters, doors and floors of the Sport Centre (14) and the Forestry Laboratory (11) from the campus drawing.

The display file `facility-floors.json` has loose pieces of wall on a grid of 10 cm, which leave corners open. This traces the
closed outlines of the walls in the drawing itself, to the millimetre, and writes `facility-walls.json`. The older file
still says which level is where and which openings are doors.

Run from PGMaps with numpy, scipy and shapely >= 2.1:
  python3 scripts/indoor-maps/facility_walls.py DRAWING.json
DRAWING.json holds the `entities` of the campus DWG as libredwg-web reads them. Keep it out of the repository.
"""
import json
import math
from pathlib import Path
import sys

import numpy as np
from scipy.spatial import cKDTree
import shapely as sh

from facility_stairs import stair_runs

PAGE = Path(__file__).resolve().parents[2] / 'src/pages/dev-indoor-maps'
# The part of the drawing with each level, and its zero there, in metres. The zeros are fitted to the older file.
LEVELS = {
    '14-1': ((150, -1378, 290, -1284), (231.0980, -1332.0520)),
    '14-2': ((320, -1390, 390, -1280), (343.2969, -1308.2008)),
    '14-3': ((415, -1376, 545, -1300), (494.5796, -1329.5623)),
    '11-1': ((175, -1215.5, 206, -1174), (193.9786, -1192.9402)),
    '11-2': ((177, -1228.5, 189, -1217), (182.5403, -1233.9578)),
}
GRID = 0.002
# A wall's half thickness is under this. Rooms and shafts are wider.
THIN = 0.3
# A leaf is drawn 40 mm thick or as one line. Nothing else that thin stands in the rooms.
LEAF = 0.028
# Doors that the older file has not, by their ends in metres. The first is in the end wall of the field house's stair.
DOORS = {
    '14-1': [(-72.0, 4.3, -72.0, 5.3), (13.75, -33.31, 13.75, -32.22)],
    '14-2': [(-15.4, 64.4, -14.9, 62.7), (-12.1, 65.3, -11.6, 63.6), (-3.1, 44.45, -3.3, 45.35)],
    '11-1': [(-0.2, -11.9, -0.2, -11), (-0.2, -10.6, -0.2, -9.7), (1.5, -11.2, 1.5, -10.3), (1.5, -9.9, 1.5, -8.9),
             (0.1, -16.7, 1, -16.7), (-0.8, -15.4, -0.8, -14.5), (0.3, -5, 1.9, -5)],
    '11-2': [(-0.2, -11.9, -0.2, -11), (-0.2, -10.6, -0.2, -9.7)],
}


def slanted(origin, along, *corners):
    """A shape by its corners along a line of the drawing and across it."""
    u = np.array(along) / math.hypot(*along)
    return sh.Polygon([np.array(origin) + u * s + np.array([-u[1], u[0]]) * t for s, t in corners])


def rect(origin, along, s0, t0, s1, t1):
    return slanted(origin, along, (s0, t0), (s1, t0), (s1, t1), (s0, t1))


CLINIC = (25.6, 63.7), (5.28, 1.42)
# Counters and shelves, which the drawing gives the same lines as walls.
COUNTERS = {
    '14-2': [
        sh.Polygon([(1.72, 42.6), (4.2, 42.6), (4.2, 48), (1.5, 56), (-5, 54.6), (-5, 52.5), (-4, 52.45),
                    (-3.6, 53.6), (0, 54.4), (2.2, 47.6), (2.7, 44)]),
        rect(*CLINIC, 0.06, 0.186, 5.05, 0.8), rect(*CLINIC, 5.05, -1.05, 5.67, 0.8),
    ],
}
# Counters with their own outline in the drawing: a place in each.
COUNTER_AT = {'14-2': [(-10.9, 53), (28.5, 59.6)]}
# Those whose outline is open. The second is the reception desk, along the lines of its two sides.
COUNTER_SHAPES = {'14-2': [
    sh.Polygon([(-9.12, 53.3), (-8.12, 53.53), (-8.83, 56.2), (-9.82, 55.92)]),
    sh.Polygon([(1.57, 43.97), (2.66, 44.14), (2.76, 44.2), (2.71, 44.87), (2.43, 47.19), (2, 49.29), (1.36, 51.71),
                (0.11, 54.54), (-3.5, 53.63), (-3.6, 52.86), (-4.49, 52.96), (-4.31, 53.86), (-3.71, 54.46), (0.21, 55.53),
                (0.71, 55.29), (2.07, 52.29), (3, 49.14), (3.31, 47.36), (3.57, 44.93), (3.67, 43.86), (3.43, 43.43),
                (2.14, 43.14), (1.6, 43.1)]),
]}
# Machines and chairs.
def ring(centre, inner, outer, start, end, count=2):
    """A curved wall round a centre, between two angles."""
    way = np.linspace(start, end, count)
    return sh.Polygon([(centre[0] + r * math.cos(t), centre[1] + r * math.sin(t))
                       for r, angles in ((inner, way), (outer, way[::-1])) for t in angles])


def bowed_side(east, z0, z1):
    """One of the two bowed walls along the squash courts and the weight room on Main, from one place to another."""
    x, z, r = (-196.63 if east else 197.36), 3.44, 204.02
    ends = [math.asin((v - z) / r) for v in (z0, z1)]
    return ring((x, z), r - 0.18, r, *(ends if east else [math.pi - a for a in ends]), max(2, round((z1 - z0) / 1.5)))


# What the drawing leaves open or has as one line: the wall behind the columns of the gym and its stair's door, which is half
# a flight up. On Main a glass front with its posts, the bowed walls where rooms stand behind them, the sides of the
# courts, the frames of two pairs of doors and the front of the weight room.
MORE = {
    '14-2': [
        ring((-62.13, 38.07), 70.98, 71.08, 0.0285, 0.0694, 4),
        *[bowed_side(True, *z) for z in ((-25.8, -20.2), (-13.75, -10.1), (-4.4, -0.9), (13.6, 17.5), (29.4, 30.0))],
        *[bowed_side(False, *z) for z in ((-23.6, -20.1), (-13.75, -10.1), (-10.2, -0.9), (29.9, 32.4))],
        sh.box(-6.47, 1.3, -6.22, 11.35), sh.box(6.94, 1.3, 7.25, 11.35),
        sh.box(5.97, 11.12, 7.15, 11.35), sh.box(5.97, 13.52, 6.95, 13.8),
        sh.box(4.15, 29.88, 5.55, 30.18), sh.box(4.15, 32.12, 5.2, 32.42), sh.box(-4.72, 32.22, -3.6, 32.45),
        ring((0.36, 30.45), 2.8, 3.0, 1.39, 1.75, 3), sh.box(0.08, 49.28, 0.32, 49.66),
        sh.Polygon([(28.5, 50.86), (29.35, 51.05), (29.3, 51.2), (28.45, 51.02)]),
    ],
    '14-1': [
        # The divider of the west stair, whole across the break line.
        sh.box(-12.51, 39.38, -8.65, 39.88),
        *[sh.box(44.212, z, 44.462, z + 0.65) for z in (6.6, 14.2, 21.85, 29.45)], sh.box(47.06, 8.0, 47.4, 9.7),
    ],
}
# The glass of the greenhouse, single lines in places, by its two long walls and those across.
GLASS = [
    sh.box(-14.449, -13.1, -14.394, 20.578), sh.box(-14.449, -13.1, -4.45, -13.045),
    sh.box(-14.449, 20.524, -6.305, 20.578), sh.box(-5.377, 20.524, -4.35, 20.578),
    *[sh.box(-14.449, z, -6.915, z + 0.055) for z in (-5.208, 2.585, 10.395)],
    *[sh.box(-6.97, a, -6.915, b) for a, b in [(-13.045, 0.84), (2.36, 2.74), (4.25, 12.63), (14.17, 20.578)]],
    sh.box(-4.49, -2.472, -4.432, 2.684), sh.box(-4.49, 4.278, -4.432, 9.028),
]
NOTHING = {
    '14-2': [sh.Polygon([(-8.62, 50.52), (-7.45, 50.75), (-8.15, 53.45), (-9.25, 53.15)]),
             rect(*CLINIC, 0.0, 0.8, 5.05, 1.2), sh.box(-2, 37, -0.9, 37.62),
             # The treads at the foot of the lobby stair, between its rails.
             sh.Polygon([(1.5, 37.72), (2.62, 37.64), (2.62, 39.22), (1.5, 39.26)])],
    # What the break line of a flight leaves of its treads.
    '14-1': [sh.box(-10.4, 39.9, -8.6, 41.93)],
    '11-1': [sh.box(-3.12, -16.62, -1.55, -15.74)],
}


def linework(entities):
    lines, arcs = {k: [] for k in LEVELS}, {k: [] for k in LEVELS}
    for e in entities:
        kind = e['type']
        if e['layer'] != '1_Wall_Exist' or kind not in ('LINE', 'ARC', 'LWPOLYLINE'):
            continue
        if kind == 'LINE':
            p = [e['startPoint'], e['endPoint']]
        elif kind == 'LWPOLYLINE':
            p = list(e['vertices']) + ([e['vertices'][0]] if e.get('flag', 0) & 1 else [])
        else:
            c, r = e['center'], e['radius']
            a, sweep = e['startAngle'], (e['endAngle'] - e['startAngle']) % (2 * math.pi)
            count = max(2, min(60, round(math.sqrt(r / 1000 * sweep ** 2 / 0.024)) + 1), round(sweep / 0.2))
            p = [dict(x=c['x'] + r * math.cos(t), y=c['y'] + r * math.sin(t)) for t in np.linspace(a, a + sweep, count)]
        p = np.array([(v['x'], v['y']) for v in p]) / 1000
        for level, ((x0, y0, x1, y1), zero) in LEVELS.items():
            if len(p) and (p > (x0, y0)).all() and (p < (x1, y1)).all():
                q = (p - zero) * (1, -1)
                if kind == 'ARC':
                    centre = (np.array([c['x'], c['y']]) / 1000 - zero) * (1, -1)
                    arcs[level].append((centre, r / 1000, sweep, q))
                else:
                    lines[level].append(q)
    return lines, arcs


def swings(arcs):
    return [(c, r, q) for c, r, sweep, q in arcs if 0.7 < r < 1.35 and 0.9 < sweep < 2.2]


def leaves(arcs):
    """Where a leaf may be drawn: along both sides of its swing."""
    found = []
    for c, r, q in swings(arcs):
        for e in (q[0], q[-1]):
            u = (e - c) / math.dist(e, c)
            found.append(sh.LineString([c - u * 0.012, e + u * 0.05]).buffer(0.058, cap_style='flat'))
    return sh.union_all(found)


def steps(level):
    shapes = []
    for _, _, _, *c in stair_runs(level):
        (a, b), (c, d) = np.reshape(c, (2, 2, 2)) / 10
        shapes.append(sh.Polygon([a, b, d, c]).buffer(0))
    return sh.union_all(shapes)


def network(lines, arcs):
    """The drawing's lines with their open ends closed: on to the line in front, or across the end of a wall."""
    doors = leaves(arcs)
    parts = [sh.LineString([a, b]) for q in lines for a, b in zip(q, q[1:]) if math.dist(a, b) > 0.004]
    # A leaf's line may go on a little past it. A short end of a wall that a leaf stands beside is kept.
    parts = [p for p in parts if p.length < 0.03 or p.intersection(doors).length < (0.85 if p.length > 0.6 else 0.98) * p.length]
    parts += [sh.LineString(q) for _, r, _, q in arcs if r > 1.4 or 0.3 < r < 0.6]
    net = sh.union_all(np.array(parts), grid_size=GRID)

    def loose():
        chains = [np.array(p.coords) for p in sh.get_parts(net) if p.length > 0]
        ends = np.array([e for c in chains for e in (c[0], c[-1])])
        ways = np.array([v / math.hypot(*v) for c in chains for v in (c[0] - c[1], c[-1] - c[-2])])
        alone = np.array([len(n) == 1 for n in cKDTree(ends).query_ball_point(ends, 0.0005)])
        return ends[alone], ways[alone]

    pieces, more = np.array(sh.get_parts(net)), []
    tree = sh.STRtree(pieces)
    for p, v in zip(*loose()):
        ray = sh.LineString([p + v * 0.001, p + v * 0.06])
        hits = [sh.Point(p).distance(ray.intersection(pieces[i])) for i in tree.query(ray, predicate='intersects')]
        if hits:
            more.append(sh.LineString([p, p + v * (min(hits) + GRID)]))
    net = sh.union_all(np.array([net, *more]), grid_size=GRID)
    ends, ways = loose()
    near, caps = cKDTree(ends), []
    for i, p in enumerate(ends):
        for j in near.query_ball_point(p, 0.5):
            d = ends[j] - p
            n = math.hypot(*d)
            if j > i and n > 0.04 and abs(ways[i] @ ways[j]) > 0.97 and abs(ways[i] @ d) / n < 0.35:
                caps.append(sh.LineString([p, ends[j]]))
    return sh.union_all(np.array([net, *caps]), grid_size=GRID)


def join(shapes, by):
    return sh.union_all(sh.buffer(np.array(shapes), by, join_style='mitre')).buffer(-by, join_style='mitre')


def paired(lines, have, stairs, older):
    """Two lines of the drawing where the older file has a wall and the outline does not close."""
    runs = [(a, b) for q in lines for a, b in zip(q, q[1:]) if math.dist(a, b) > 0.12]
    tree = sh.STRtree([sh.LineString(r) for r in runs])
    around = have.buffer(0.09, join_style='mitre')
    found = []
    for piece in [p for q in older for p in sh.get_parts(sh.MultiPoint(q).convex_hull.difference(around))]:
        if piece.geom_type != 'Polygon' or piece.area < 0.01 or piece.intersection(stairs.buffer(0.1)).area / piece.area > 0.5:
            continue
        box = np.array(sh.oriented_envelope(piece).exterior.coords)
        sides = sorted([box[1] - box[0], box[2] - box[1]], key=lambda v: math.hypot(*v))
        short, long = (math.hypot(*v) for v in sides)
        if short > 0.55 or long < 0.12:
            continue
        u = sides[1] / long
        w, m = np.array([-u[1], u[0]]), np.array(piece.centroid.coords[0])
        near = []
        for i in tree.query(piece.buffer(0.14)):
            a, b = runs[i]
            if abs((b - a) @ u) / math.dist(a, b) < 0.995:
                continue
            lo, hi = sorted([(a - m) @ u, (b - m) @ u])
            lo, hi = max(lo, -long / 2 - 0.2), min(hi, long / 2 + 0.2)
            if hi - lo > 0.1:
                near.append((((a + b) / 2 - m) @ w, lo, hi))
        best = None
        for x, lo, hi in near:
            for y, low, high in near:
                start, end = max(lo, low), min(hi, high)
                if not 0.035 < y - x < 0.42 or end - start < 0.1:
                    continue
                score = abs(x + short / 2) + abs(y - short / 2) - 0.2 * (end - start) / long
                if best is None or score < best[0]:
                    best = score, x, y, start, end
        if best and best[0] < 0.25:
            _, x, y, lo, hi = best
            found.append(sh.Polygon([m + u * lo + w * x, m + u * hi + w * x, m + u * hi + w * y, m + u * lo + w * y]))
    return found


def bowed(arcs):
    """The long curved walls are two arcs round one centre."""
    long = [(c, r, q) for c, r, sweep, q in arcs if r > 100 and r * sweep > 1.5]
    found = []
    for c, r, q in long:
        for k, s, p in long:
            if math.dist(c, k) > 0.02 or not 0.05 < s - r < 0.35:
                continue
            angle = [np.unwrap(np.arctan2((v - c)[:, 1], (v - c)[:, 0])) for v in (q, p)]
            angle[1] = angle[1] + 2 * math.pi * round((angle[0].mean() - angle[1].mean()) / (2 * math.pi))
            lo, hi = max(a.min() for a in angle), min(a.max() for a in angle)
            if hi <= lo:
                continue
            t = np.linspace(lo, hi, max(2, math.ceil((hi - lo) * r / 1.5)))
            ring = [c + n * np.array([math.cos(a), math.sin(a)]) for n, way in ((r, t), (s, t[::-1])) for a in way]
            found.append(sh.Polygon(ring))
    return found


def parts_of(shape, least):
    return sh.MultiPolygon([p for p in sh.get_parts(shape) if p.geom_type == 'Polygon' and p.area > least])


def walls_of(level, lines, arcs, older):
    faces = np.array(sh.get_parts(sh.polygonize(sh.get_parts(network(lines, arcs)))))
    half = np.array([sh.maximum_inscribed_circle(f).length for f in faces])
    stairs = steps(level)
    counters = [min((f for f in faces if f.contains(sh.Point(p))), key=lambda f: f.area)
                for p in COUNTER_AT.get(level, [])]
    counters += COUNTER_SHAPES.get(level, [])
    on_steps = sh.area(sh.intersection(faces, stairs.buffer(0.06))) / sh.area(faces) > 0.75
    kept = faces[(half < THIN) & ~on_steps]
    shapes = join(kept, 0.006)
    shapes = join([shapes, *MORE.get(level, []), *(GLASS if level == '11-1' else []), *paired(lines, shapes, stairs, older), *bowed(arcs)], 0.006)
    thick = shapes.buffer(-LEAF, join_style='mitre').buffer(LEAF + 0.0005, join_style='mitre').intersection(shapes)
    # The glass and frames of the greenhouse are as thin as a leaf.
    frames = [shapes.intersection(sh.box(-15, -13.2, -4.4, 20.7))] if level == '11-1' else []
    solid = sh.union_all([thick, *frames, *counters]).difference(sh.union_all(NOTHING.get(level, [])))
    masks = sh.union_all(COUNTERS.get(level, []) + counters)
    low = parts_of(solid.intersection(masks).buffer(-0.02).buffer(0.02, join_style='mitre'), 0.02)
    walls = solid.difference(masks).difference(stairs.buffer(-0.03, join_style='mitre'))
    # Close what is left open at corners, but never a passage.
    walls = walls.buffer(0.1, join_style='mitre').buffer(-0.1, join_style='mitre').difference(low)
    walls = walls.buffer(-0.012, join_style='mitre').buffer(0.012, join_style='mitre').simplify(0.006)
    return parts_of(walls, 0.008), low


def door_lines(level, walls, arcs, known):
    """Each door from jamb to jamb, in the middle of its wall. First the known ones in their order, then others with a swing."""
    sh.prepare(walls)

    def fit(a, b, most):
        a, b = np.array(a, float), np.array(b, float)
        run = math.dist(a, b)
        u, m = (b - a) / run, (a + b) / 2
        w = np.array([-u[1], u[0]])
        best = None
        for t in np.arange(-0.3, 0.31, 0.02):
            ends = []
            if walls.intersects(sh.Point(m + w * t)):
                continue
            for way in (-1, 1):
                ray = sh.LineString([m + w * t, m + w * t + u * way * (run / 2 + most)]).intersection(walls)
                ends.append(None if ray.is_empty else sh.Point(m + w * t).distance(ray))
            if None not in ends and abs(sum(ends) - run) < most:
                best = (best or []) + [(t, *ends)]
        if not best:
            return None
        width = min(p + q for _, p, q in best)
        same = [r for r in best if r[1] + r[2] < width + 0.04]
        # The lines through the wall lie side by side. Take the run nearest the door and its middle.
        groups = [[same[0]]]
        for r in same[1:]:
            groups[-1].append(r) if r[0] - groups[-1][-1][0] < 0.03 else groups.append([r])
        run_of = min(groups, key=lambda g: abs(sum(r[0] for r in g) / len(g)))
        t, p, q = run_of[len(run_of) // 2]
        return m + w * t - u * p, m + w * t + u * q

    raw = [(np.array(a, float), np.array(b, float)) for a, b in known]
    count = len(raw)
    turns = swings(arcs)
    for i, (c, r, q) in enumerate(turns):
        sides = []
        for e in (q[0], q[-1]):
            u = (e - c) / r
            if walls.intersects(sh.LineString([c + u * 0.1, e - u * 0.05])):
                continue
            # The hinges of a pair are its jambs.
            other = [k for j, (k, s, _) in enumerate(turns) if j != i and abs(math.dist(c, k) - r - s) < 0.1
                     and (k - c) @ u > 0.99 * math.dist(c, k)]
            far = other[0] if other else e
            # In a doorway the wall goes on past at least one jamb. An open leaf points into the room.
            ends = [walls.intersection(sh.LineString([v, v + w * 0.2])).length for v, w in ((c, -u), (far, u))]
            sides.append((sum(ends) + bool(other), c, far))
        middles = [(a + b) / 2 for a, b in raw]
        if not sides or any(min(math.dist((a + b) / 2, m) for m in middles) < 0.6 for _, a, b in sides):
            continue
        best = max(sides, key=lambda v: v[0])
        if best[0] > 0.12:
            raw.append(best[1:])
    doors, missed = [fit(a, b, 0.6 if i < count else 0.35) for i, (a, b) in enumerate(raw)], []
    # Doors side by side with only a post between them share one opening.
    left = [i for i, d in enumerate(doors) if d is None]
    while left:
        group = [left.pop(0)]
        for i in group:
            a, b = raw[i]
            u = (b - a) / math.dist(a, b)
            for j in list(left):
                c, d = raw[j]
                gap = min(math.dist(v, w) for v in (a, b) for w in (c, d))
                off = max(abs((v - a) @ np.array([-u[1], u[0]])) for v in (c, d))
                if gap < 0.4 and off < 0.3:
                    left.remove(j)
                    group.append(j)
        a = raw[group[0]][0]
        u = (raw[group[0]][1] - a) / math.dist(*raw[group[0]])
        spans = sorted((*sorted([(v - a) @ u, (w - a) @ u]), i) for i in group for v, w in [raw[i]])
        whole = fit(a + u * spans[0][0], a + u * spans[-1][1], 0.9)
        if whole is None:
            for i in [i for i in group if i < count]:
                doors[i] = raw[i]
                missed.append(raw[i])
            continue
        start, end = whole
        cuts = [(start - a) @ u, *[(p[1] + q[0]) / 2 for p, q in zip(spans, spans[1:])], (end - a) @ u]
        way = (end - start) / math.dist(start, end)
        for (lo, hi), (_, _, i) in zip(zip(cuts, cuts[1:]), spans):
            doors[i] = start + way * (lo - cuts[0]), start + way * (hi - cuts[0])
    return [d for d in doors if d is not None], count, missed


def rings(shape):
    return [[np.round(np.array(r.coords[:-1]) * 1000).astype(int).ravel().tolist() for r in (p.exterior, *p.interiors)]
            for p in sh.get_parts(sh.orient_polygons(shape))]


def main(drawing):
    lines, arcs = linework(json.loads(Path(drawing).read_text())['entities'])
    plans = {p['id']: p for p in json.loads((PAGE / 'facility-floors.json').read_text())['floors']}
    result = {}
    for level in LEVELS:
        plan = plans[level]
        older = np.reshape(plan['walls'], (-1, 4, 2)) / 10
        walls, low = walls_of(level, lines[level], arcs[level], older)
        known = np.concatenate([np.reshape(plan['doors'], (-1, 2, 2)) / 10, np.reshape(DOORS.get(level, []), (-1, 2, 2))])
        if level == '11-1':
            # One is far outside. The two pairs into the greenhouse's middle bays are at the glass now.
            known = known[known[:, 0, 1] < 30]
            pairs = {4.4: (4.25, 3.495), 2.8: (2.74, 3.495), 1.0: (0.84, 1.6), 2.5: (2.36, 1.6)}
            for i in np.flatnonzero(np.abs(known[:, 0, 0] + 6.9) < 0.01):
                if known[i, 0, 1] in pairs:
                    known[i] = [(-6.92, z) for z in pairs[known[i, 0, 1]]]
        if level == '14-1':
            # The drawing has the wall whole at the door of this stair.
            (x, z), (_, end) = known[len(plan['doors']) // 4]
            walls = walls.difference(sh.box(x - 0.5, z, x + 0.5, end))
        doors, count, missed = door_lines(level, walls, arcs[level], known)
        print(level, len(walls.geoms), 'walls', len(low.geoms), 'counters', count, 'doors and', len(doors) - count, 'more; not fitted:',
              [np.round((a + b) / 2, 1).tolist() for a, b in missed])
        result[level] = dict(walls=rings(walls), counters=rings(low),
                             doors=[int(round(v * 1000)) for d in doors for p in d for v in p])
    (PAGE / 'facility-walls.json').write_text(json.dumps(result, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main(sys.argv[1])
