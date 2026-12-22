"""Room 07-239 on Floor 1, under the circular outdoor stairs.

The visitor tile puts the room 1 m below the hall and draws the stairs over it as one solid block,
so the room could not be seen. `draw` replaces both in the `posts` patch of `wall_posts.py`, which
calls it. The outlines of the room, its walls and its two ramps stay the visitor's own.

Measured on 22 December 2026 from 70 aligned photographs taken inside the building: the floor, the
ramp beside the stone pier, the stage, the bench and the smooth concrete under the stairs. The far
ramp was only seen from a distance and mirrors the near one. Heights are millimetres above the hall.
"""
import math

import numpy as np
import shapely as sh

import wall_posts as wp

NUMBER = '07-239'
CENTRE = (25978, 83460)  # of the stairs, and of the room's outer wall
ALONG = np.array([4700, 1250]) / math.hypot(4700, 1250)  # the line of both ramps, west to east
NORTH = np.array([ALONG[1], -ALONG[0]])
FLOOR = -300
TINT = 25  # floor paint above its slab
LEVEL_RUN, RAMP_FOOT = 1650, 4450  # from the hall: level, then an even fall to the room
SEAT, BENCH_FRONT, NOSING = 450, 2800, 90  # above the room's floor, and from the centre
BACK = 1300  # top of the carpeted back of the bench
STAGE_TOP = 150
STAGE_FRONT = ((27500, 85100), (27200, 84400), (26800, 84150), (26200, 83900), (25500, 83800))
# Underside of the stairs: level under the middle landing, then parallel to the steps.
CEILING, CEILING_FLAT, FALL = 2100, 2050, 4400 / 35 / 300
# The part of the stairs left standing over the room, in degrees clockwise from the room's north.
KEPT = (14, 62)
KEPT_FROM = 2110  # just outside the middle landing
COLUMN = (11500, 85700), 240

TREADS = (0xbdd5c9, 0xc8ded2)
STEPS = (*TREADS, 0xa8bbb1, 0x9fb3a9)
RISER, RAMP = 0xa8bbb1, 0xd5eef6
SMOOTH, SECTION = 0xe8e7e2, 0xc9cac5  # the concrete under the stairs, and where they are cut
CARPET, SEATING, SEAT_SIDE = 0x8b9294, 0xb3b9b7, 0x9aa19f
WOOD, WOOD_SIDE = 0xe0b87c, 0xb48a55


def soffit(radius):
    return CEILING - FALL * max(0, radius - CEILING_FLAT)


def sector(start, end, inner, outer, step=2):
    """Part of a ring round the centre. Angles turn from north towards the east ramp."""
    turns = np.radians(np.linspace(start, end, max(2, round((end - start) / step) + 1)))
    ways = np.outer(np.cos(turns), NORTH) + np.outer(np.sin(turns), ALONG)
    ring = np.concatenate([CENTRE + outer * ways, (CENTRE + inner * ways)[::-1]])
    return sh.Polygon(ring), ways


def half(side, reach=20000, shift=0):
    """Everything on the north side (1) or the hall side (-1) of the ramps' line."""
    middle = CENTRE + shift * NORTH
    a, b = middle - reach * ALONG, middle + reach * ALONG
    return sh.Polygon([a, b, b + side * reach * NORTH, a + side * reach * NORTH])


def lines(shape):
    found = sh.get_parts(sh.line_merge(shape) if shape.geom_type == 'MultiLineString' else shape)
    return sh.MultiLineString([l for l in found if l.geom_type == 'LineString' and l.length > 2])


def circle(points):
    p = np.array(points, float)
    q, *_ = np.linalg.lstsq(np.c_[2 * p, np.ones(len(p))], (p ** 2).sum(1), rcond=None)
    return q[:2], math.sqrt(q[2] + q[:2] @ q[:2])


def slope(patch, area, height, colour):
    """A plane or cone over an area already cut into pieces that each stay flat."""
    for face in sh.get_parts(sh.constrained_delaunay_triangles(area)):
        patch.add([(x, height(x, z), z) for x, z in face.exterior.coords[:-1]], colour)


def measure(faces):
    """The visitor's own outlines: the open floor, both ramps, the walls and the steps outside."""
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    height, colour = faces[:, 0, 1], faces[:, 0, 3]
    middle = faces[:, :, [0, 2]].mean(axis=1) - CENTRE
    near = np.hypot(*middle.T) < 9500
    at = lambda *levels: near & flat & np.isin(height, levels)
    low, high = (wp.sealed(wp.plan(faces[at(top) & (colour == wp.WALL)])) for top in (-390, 610))
    hall = wp.sealed(wp.plan(faces[at(25, 26) & (colour == wp.WALK)]))
    holes = [sh.Polygon(r) for p in wp.parts(hall) for r in p.interiors]
    zone = next((h for h in holes if h.contains(sh.Point(CENTRE))), None)
    ramps = [p for p in wp.parts(wp.sealed(wp.plan(faces[near & (colour == RAMP) & (faces[:, :, 1].min(1) < -30)])))
             if p.area > 2e6]
    floor = wp.sealed(wp.plan(faces[at(-975, -974, -995)]))
    if zone is None or len(ramps) != 2:
        raise ValueError(f'Recheck {NUMBER} against the visitor drawing.')
    # The outer wall is the one low wall beyond the bench.
    rim = sh.Point(CENTRE).buffer(3700, 64)
    outer = max(wp.parts(wp.both(wp.less(low, rim), half(1).buffer(-900))), key=lambda p: p.area)
    ring = np.array([p for p in sh.get_coordinates(outer) if (p - CENTRE) @ NORTH > 1200])
    radius = np.hypot(*(ring - CENTRE).T)
    radius = float(np.median(radius[radius < np.median(radius)]))
    if not 3700 < radius < 4100:
        raise ValueError(f'The outer wall of {NUMBER} is not round about the stairs.')
    return zone, ramps, floor, low, high, radius


def draw(patch, hidden, faces, meta):
    """Swap the drawing of the room and its stairs. `hidden` counts in `faces`, as in `simplify`."""
    zone, ramps, floor, low, high, radius = measure(faces)
    disc = sh.Point(CENTRE).buffer(radius, 64)
    north = half(1)
    # The outer wall follows one circle, so it is left out here and drawn on `disc` below.
    walls = wp.less(wp.union([wp.both(low, zone.buffer(260)), high]), wp.less(north, disc.buffer(-60)))
    walls = wp.whole(wp.union([walls, wp.both(high, north)]))
    walls = walls.buffer(130, join_style='mitre').buffer(-130, join_style='mitre')
    # Two drawings of each ramp's side wall end a little apart. Give the wall one square end.
    tip = sh.Point(CENTRE).buffer(2700, 64)
    walls = wp.union([walls, *(wp.both(p, tip).convex_hull for p in wp.parts(walls, 1e6) if p.intersects(tip))])
    inside = wp.less(wp.sealed(wp.union([wp.both(zone, half(-1)), wp.both(disc, north)])), walls)
    # The hall side ends at a wall the visitor leaves white, one wall thickness wide.
    white = wp.less(wp.both(inside, half(-1)), wp.union([*ramps, floor]).buffer(15, join_style='mitre'))
    white = wp.union([p for p in wp.parts(white, 5e4) if p.distance(sh.Point(CENTRE)) > 2000])
    inside = max(wp.parts(wp.less(inside, white)), key=lambda p: p.area)
    # The hall's floor leaves a narrow ledge along both side walls. The walls stand on the edge itself.
    sides = wp.union([p for p in wp.parts(walls, 1e6) if p.distance(inside) < 200])
    met = wp.union([sides, inside])
    ledge = wp.less(met.buffer(130, join_style='mitre').buffer(-130, join_style='mitre'), met)
    walls = wp.union([walls, *(p for p in wp.parts(ledge, 500) 
                         if p.distance(sides) < 5 and p.distance(white) > 50 and p.within(half(-1, shift=700)))])
    inside = wp.less(inside, walls)
    ways = [wp.both(r.buffer(60, join_style='mitre'), inside) for r in ramps]
    room = max(wp.parts(wp.less(inside, wp.union(ways))), key=lambda p: p.area)

    clear(patch, hidden, faces, inside.buffer(700))
    level = FLOOR + TINT
    bench = wp.less(wp.both(room, half(1)), sh.Point(CENTRE).buffer(BENCH_FRONT, 64))
    bench = max(wp.parts(bench), key=lambda p: p.area)
    centre, reach = circle(STAGE_FRONT)
    stage = max(wp.parts(wp.both(wp.both(room, half(-1).buffer(1200)), sh.Point(centre).buffer(reach, 64))),
                key=lambda p: p.area)
    # Field's flat map draws level floors only, so the floor also runs on under the furniture and ramps.
    patch.cap(room, level, wp.WALK)
    for ramp in ways:
        patch.cap(ramp, FLOOR, wp.WALK)
        slope_down(patch, ramp)

    trim(patch, hidden, faces, inside)
    # The hall and the ramps meet without a crack.
    seam = wp.less(inside.buffer(20, join_style='mitre'), wp.union([inside, walls, white]))
    patch.cap(wp.both(seam, wp.union([r.buffer(20, join_style='mitre') for r in ways])), TINT - 2, wp.WALK)

    # The edge of the sunken floor, up to the hall or to the foot of the walls that stand there.
    arc = lines(sh.intersection(inside.boundary, disc.boundary.buffer(6).intersection(north)))
    patch.side(lines(inside.boundary.difference(arc.buffer(6))), FLOOR, TINT, wp.SIDE)
    standing = drawn(patch, hidden, faces, zone.buffer(3000))
    risen = wp.whole(wp.less(wp.union([walls, white]), standing), 4)
    beside = half(-1, shift=700).union(tip)
    risen = wp.union([p for p in wp.parts(risen, 500) if p.distance(inside) < 400 and p.within(beside)])
    patch.cap(risen, wp.CUT, wp.WALL)
    patch.side(lines(risen.boundary.difference(standing.buffer(4))), 0, wp.CUT, wp.SIDE)

    # The outer wall stands to its full height: carpet behind the bench, then the stairs' concrete.
    patch.side(arc, FLOOR, BACK, CARPET)
    front = lines(bench.boundary.intersection(sh.Point(CENTRE).buffer(BENCH_FRONT, 64).boundary.buffer(4)))
    nosing = wp.both(bench, front.buffer(NOSING, cap_style='flat'))
    patch.cap(wp.less(bench, nosing), FLOOR + SEAT, SEATING)
    patch.cap(nosing, FLOOR + SEAT, WOOD)
    patch.side(front, FLOOR, FLOOR + SEAT - 60, SEAT_SIDE)
    patch.side(front, FLOOR + SEAT - 60, FLOOR + SEAT, WOOD_SIDE)
    patch.cap(stage, STAGE_TOP, WOOD)
    patch.side(stage.boundary, FLOOR, STAGE_TOP, WOOD_SIDE)

    stairs(patch, hidden, faces, disc, arc, radius)
    column = sh.Point(COLUMN[0]).buffer(COLUMN[1], 8)
    patch.cap(column, wp.CUT, wp.WALL)
    patch.side(column.boundary, 0, wp.CUT, wp.SIDE)

    outline = max(wp.parts(room.simplify(4)), key=lambda p: p.area)
    # Room heights are kept on the visitor's own zero, 1 m below the hall.
    meta['rooms'][NUMBER] = [level - wp.BASES['1'],
                             [[round(v) for v in sh.get_coordinates(r)[:-1].ravel()] for r in sh.get_rings(outline)]]
    return room, ways, bench, stage


def drawn(patch, hidden, faces, window):
    """The wall tops of the hall as they now stand, with the posts already simplified."""
    keep = np.ones(len(faces), bool)
    keep[list(hidden)] = False
    points = np.array([*patch.points])
    faces = np.concatenate([faces[keep], points[np.reshape(patch.indices, (-1, 3))]])
    tops = (faces[:, :, 1] == wp.CUT).all(axis=1) & (faces[:, 0, 3] == wp.WALL)
    return wp.both(wp.sealed(wp.plan(faces[tops])), window)


def clear(patch, hidden, faces, area):
    """Take the old floor, walls and ramps away, also where a post was already simplified."""
    sunk = faces[:, :, 1].min(axis=1) < -30
    inside = sh.contains_xy(area, *faces[:, :, [0, 2]].mean(axis=1).T)
    hidden.update(np.flatnonzero(sunk & inside).tolist())
    points = list(patch.points)
    kept = [t for t in np.reshape(patch.indices, (-1, 3)).tolist()
            if min(points[i][1] for i in t) >= -30
            or not area.contains(sh.Point(np.mean([(points[i][0], points[i][2]) for i in t], axis=0)))]
    patch.points, patch.indices = {}, []
    for triangle in kept:
        patch.add([points[i][:3] for i in triangle], points[triangle[0]][3])


def trim(patch, hidden, faces, area):
    """The hall's own floor reaches a little over the edge at the ends of the side walls."""
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    floor = np.flatnonzero(flat & np.isin(faces[:, 0, 1], (5, 25, 26)) & np.isin(faces[:, 0, 3], (wp.WALK, wp.PLATE)))
    over = sh.area(sh.intersection(sh.polygons(faces[floor][:, :, [0, 2]].astype(float)), area)) > 20
    found = [i for i in floor[over].tolist() if i not in hidden]
    hidden.update(found)
    for key in {(int(faces[i, 0, 1]), int(faces[i, 0, 3])) for i in found}:
        same = [i for i in found if (faces[i, 0, 1], faces[i, 0, 3]) == key]
        patch.cap(wp.less(wp.plan(faces[same]), area), *key)


def slope_down(patch, ramp):
    """Level beside the hall, then an even fall to the room."""
    run = (sh.get_coordinates(ramp) - CENTRE) @ ALONG
    west = run.mean() < 0
    start = run.min() if west else run.max()
    way = 1 if west else -1

    def height(x, z):
        gone = way * ((np.array([x, z]) - CENTRE) @ ALONG - start)
        share = min(max((gone - LEVEL_RUN) / (RAMP_FOOT - LEVEL_RUN), 0), 1)
        return round(TINT + share * FLOOR)

    for a, b, colour in ((-500, LEVEL_RUN, wp.WALK), (LEVEL_RUN, RAMP_FOOT, RAMP), (RAMP_FOOT, 9000, wp.WALK)):
        near, far = (CENTRE + (start + way * d) * ALONG for d in (a, b))
        band = sh.Polygon([near + 9000 * NORTH, far + 9000 * NORTH, far - 9000 * NORTH, near - 9000 * NORTH])
        for piece in wp.parts(wp.both(ramp, band), 500):
            slope(patch, piece, height, colour)


def stairs(patch, hidden, faces, disc, arc, radius):
    """Outside, the steps stay as they are. Over the room and the hall they are cut away."""
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    near = np.hypot(*(faces[:, :, [0, 2]].mean(axis=1) - CENTRE).T) < 9500
    steps = near & np.isin(faces[:, 0, 3], STEPS) & (faces[:, :, 1].max(axis=1) > 30)
    hidden.update(np.flatnonzero(steps).tolist())
    north = half(1, shift=250)  # the upper flight, over the hall, starts just past the middle line
    tops = {int(h): wp.both(wp.sealed(wp.plan(faces[steps & flat & (faces[:, 0, 1] == h)])), north)
            for h in np.unique(faces[steps & flat, 0, 1])}
    tops = {h: area for h, area in tops.items() if not area.is_empty}
    # Everything at or above a level, so each step shows once and has one riser.
    above, solid = {}, sh.Polygon()
    for h in sorted(tops, reverse=True):
        above[h] = solid = wp.union([solid, tops[h]])
    kept, turns = sector(*KEPT, KEPT_FROM, radius + 40)
    cut = wp.less(disc, kept)
    levels = sorted(above)
    left = {h: wp.less(above[h], cut) for h in levels}
    edge = cut.boundary.buffer(3)
    for below, h, higher in zip([0, *levels], levels, [*levels[1:], None]):
        if left[h].is_empty:
            break
        patch.cap(wp.less(left[h], left[higher]) if higher else left[h], h, TREADS[round(h / (4400 / 35)) % 2])
        patch.side(lines(left[h].boundary.difference(edge)), below, h, RISER)

    def top(point):
        spot = sh.Point(point)
        return max((h for h in levels if above[h].buffer(2).contains(spot)), default=0)

    # Where the stairs are cut along the room's wall, from the top of the carpet to each step.
    open_arc = lines(arc.difference(kept.buffer(2)))
    for line in sh.get_parts(open_arc):
        for a, b in zip(line.coords, line.coords[1:]):
            middle = (np.array(a) + b) / 2
            outward = CENTRE + (middle - CENTRE) * (1 + 60 / radius)
            patch.side(sh.LineString([a, b]), BACK, max(top(outward), BACK), SECTION)
    # The smooth underside of the part left standing, and its two cut ends.
    patch.side(lines(arc.intersection(kept.buffer(2))), BACK, round(soffit(radius)), SMOOTH)
    under = lambda p, r: (p[0], round(soffit(r)), p[1])
    for a, b in zip(turns, turns[1:]):
        inner = [CENTRE + KEPT_FROM * w for w in (a, b)]
        outer = [CENTRE + radius * w for w in (a, b)]
        patch.add([under(inner[0], KEPT_FROM), under(outer[0], radius), under(inner[1], KEPT_FROM)], SMOOTH)
        patch.add([under(inner[1], KEPT_FROM), under(outer[0], radius), under(outer[1], radius)], SMOOTH)
        step = top(CENTRE + (KEPT_FROM + 20) * (a + b) / 2)
        patch.side(sh.LineString(inner), round(soffit(KEPT_FROM)), step, SECTION)
    for way, turn in ((turns[0], 1), (turns[-1], -1)):
        # Look a little inside the part left standing for the height of each step.
        aside = np.array([-way[1], way[0]]) * 8 * turn
        radii = np.arange(KEPT_FROM, radius + 1, 10)
        heights = [top(CENTRE + (r + 5) * way + aside) or top(CENTRE + (r + 5) * way - aside) for r in radii]
        start = 0
        for i in range(1, len(radii) + 1):
            if i < len(radii) and heights[i] == heights[start]:
                continue
            r, s = radii[start], radii[i] if i < len(radii) else radius
            p, q = CENTRE + r * way, CENTRE + s * way
            patch.add([under(p, r), under(q, s), (p[0], heights[start], p[1])], SECTION)
            patch.add([(p[0], heights[start], p[1]), under(q, s), (q[0], heights[start], q[1])], SECTION)
            start = i
