"""Draw plain walls where the plan has posts, boxed columns and round piers.

Display only. The visitor tile and the detailed cutaway stay as they are. Each floor gets a
separate patch in its details packet (`posts`) that hides the triangles of a post and draws the
wall straight through it. A new wall never leaves the footprint of the post it replaces, so
nothing gets narrower than it was drawn and no route or doorway is affected.

A post is a compact stretch thicker than the walls that meet it. `wall-labels.json` overrides the
rule for a shape: keep it, remove it, fill it, or run the wall through it. On Floor 1 the patch
also holds room 07-239 under the outdoor stairs (`round_room.py`), and the outdoor stairs end where the
walls do (`outdoor_stairs.py`). Rooms that the visitor numbers but leaves as bare floor are filled here
too (`open_rooms.py`), and what the campus floor plan has and the visitor leaves out is drawn
(`plan_fixes.py`). Last, sides that stand buried inside a wall or a tread go (`buried_faces.py`). Run without the model: python3 scripts/indoor-maps/wall_posts.py
"""
import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import gzip
import json
import math

import numpy as np
import shapely as sh

from floor_tiles import HEADER, PAGE, decode, digest, public_tiles

WALL, SIDE, PLATE = 0xdeded9, 0xa3a3a0, 0xf7f7f5
WALK, RAIL = 0xdcebf2, 0x305465
SILL, DOOR = 0x9ecbf1, 0x83b9eb
BASES = {'B': -2200, '1': -1000, '2': 4400, '3': 7400, '4': 10400}
SHELL = 'exterior-walls.json'
LABELS = PAGE / 'wall-labels.json'
SHAPES = 'wall-posts.json'
WALL_BANDS = (0x758c9c, 0x7895a5, 0x8a9da9, 0x96abb4)  # the exterior's own wall colours
FRAME_FOOT = 10  # the map cuts the exterior 5 mm above Floor 1, and a frame that starts lower left a dotted line
ACTIONS = ('keep', 'wall', 'remove', 'solid', 'gap')
CUT = 610  # wall tops above their slab
# Half the thickness searched for, thickest first: a pier in a 350 mm wall, then a 380 mm column
# in a partition. A plain junction of two 190 mm walls fits a radius of 134 mm.
RADII = (300, 230, 205, 160, 138, 122)
LONGEST, WIDEST, LARGEST = 2800, 1700, 2.6e6
STEP = 80  # how far from the post its walls are measured
MIN_GAIN = 0.008e6
PROUD = 60  # how far a room's block may stand outside its wall
PIER = 260  # the widest one left out for standing alone over an opening
FLUSH = 80  # a shape that stands out less than this from its wall is part of the wall


def parts(area, least=1):
    found = sh.get_parts(sh.get_parts(area))
    return list(found[(sh.get_type_id(found) == 3) & (sh.area(found) > least)])


def union(shapes):
    """Areas only. Shapes that merely touch also give back lines and points."""
    return sh.union_all(parts(np.asarray(shapes, dtype=object), 0), grid_size=1)


def less(area, cut):
    return union([sh.difference(flat_only(area), flat_only(cut), grid_size=1)])


def both(area, mask):
    return union([sh.intersection(flat_only(area), flat_only(mask), grid_size=1)])


def flat_only(area):
    return area if area.geom_type in ('Polygon', 'MultiPolygon') else sh.MultiPolygon(parts(area, 0))


def plan(faces):
    return union(sh.polygons(faces[:, :, [0, 2]].astype(float)))


def sealed(area, gap=3):
    """The drawings are rounded to millimetres. Close the cracks that leaves."""
    return area.buffer(gap, join_style='mitre').buffer(-gap, join_style='mitre')


class Sheet:
    """A floor's outline in 8 m squares, so work beside one post never touches the whole floor."""

    def __init__(self, area, span=8000):
        cells = []

        def split(piece, box):
            if piece.is_empty:
                return
            a, b, c, d = box
            if c - a <= span and d - b <= span:
                cells.append(piece)
                return
            m, n = (a + c) / 2, (b + d) / 2
            halves = ((a, b, m, d), (m, b, c, d)) if c - a > d - b else ((a, b, c, n), (a, n, c, d))
            for half in halves:
                split(sh.MultiPolygon(parts(sh.intersection(piece, sh.box(*half)), 0)), half)

        if not area.is_empty:
            split(area, tuple(round(v) for v in area.bounds))
        self.tree = sh.STRtree(cells)

    def near(self, bounds, margin=0):
        window = sh.box(*np.add(bounds, (-margin, -margin, margin, margin)))
        found = self.tree.geometries[self.tree.query(window, predicate='intersects')]
        return union([sh.intersection(union(found), window, grid_size=1)]) if len(found) else sh.Polygon()


def whole(area, width=22):
    """Without the hairlines that two independently rounded outlines leave behind."""
    return union([p for p in parts(area) if not p.buffer(-width).is_empty])


def tidy(walls, gone):
    """The walls round a post that was cut away, without the thin strokes and crumbs it leaves."""
    beside_it = gone.buffer(170, join_style='mitre')
    near = both(walls, beside_it)
    solid = near.buffer(-32, join_style='mitre').buffer(33, join_style='mitre')
    rim = beside_it.boundary
    loose = [p for p in parts(less(near, solid), 0) if p.distance(gone) < 5 and not p.intersects(rim)]
    loose += [p for p in parts(near, 0) if p.area < 12000 and p.distance(gone) < 5 and not p.intersects(rim)]
    return less(walls, union(loose)) if loose else walls


def size(shape):
    corners = sh.get_coordinates(shape.minimum_rotated_rectangle)
    if len(corners) < 4:
        return 0, 0
    return sorted(np.linalg.norm(np.diff(corners, axis=0), axis=1)[:2])


def angle(a, b):
    return math.degrees(math.acos(max(-1, min(1, float(a @ b)))))


def crossings(post, network, away, least=45):
    """Each wall or opening that leaves the post, cut `away` millimetres from it."""
    ring = post.buffer(away, join_style='mitre', mitre_limit=1.5).exterior
    cut = ring.intersection(network)
    if cut.is_empty:
        return []
    lines = [l for l in sh.get_parts(cut) if l.geom_type == 'LineString']
    if len(lines) > 1:
        merged = sh.line_merge(sh.multilinestrings(lines))
        lines = [l for l in sh.get_parts(merged) if l.geom_type == 'LineString']
    return [l for l in lines if l.length >= least]


def stubs(post, network, least=45):
    """(end, end, middle, direction away from the post, width) of every wall that meets it."""
    far = [np.array(l.interpolate(.5, normalized=True).coords[0]) for l in crossings(post, network, STEP + 180)]
    found = []
    centre = np.array(post.centroid.coords[0])
    for line in crossings(post, network, STEP, least):
        a, b = np.array(line.coords[0]), np.array(line.coords[-1])
        width = np.linalg.norm(b - a)
        if width < least:
            continue
        middle = (a + b) / 2
        out = np.array([-(b - a)[1], (b - a)[0]]) / width
        if out @ (middle - centre) < 0:
            out = -out
        # A wall may meet the post at an angle. Follow it to the second cut.
        ahead = [p - middle for p in far if np.linalg.norm(p - middle) < 330]
        ahead = [v / np.linalg.norm(v) for v in ahead if np.linalg.norm(v) > 100]
        ahead = [v for v in ahead if v @ out > .7]
        if ahead:
            along = max(ahead, key=lambda v: v @ out)
            if angle(along, out) > 4:
                # The cut is slanted across the wall. Square it to the axis.
                across = np.array([-along[1], along[0]])
                width = abs((b - a) @ across)
                a, b = middle - across * width / 2, middle + across * width / 2
                out = along
        found.append((a, b, middle, out, width))
    return found


def jambs(post, walls, openings):
    """Door and window jambs too short to reach the first cut, as (their shape, a stub from their tip).

    The same small ends at the corners of a box, with no opening beside them, belong to the box. Their stub is None.
    """
    around = both(walls, post.buffer(STEP + 60, join_style='mitre', mitre_limit=1.5))
    ring = post.buffer(STEP, join_style='mitre', mitre_limit=1.5).exterior
    centre = np.array(post.centroid.coords[0])
    for piece in parts(less(around, post), 900):
        if piece.intersects(ring) or piece.distance(post) > 6:
            continue
        edge = sh.get_coordinates(piece.buffer(8).intersection(post.exterior))
        if len(edge) < 2:
            continue
        a, b = edge[0], max(edge, key=lambda p: np.linalg.norm(p - edge[0]))
        width = np.linalg.norm(b - a)
        if not 45 <= width <= 480:
            continue
        out = np.array([-(b - a)[1], (b - a)[0]]) / width
        if out @ (np.array(piece.centroid.coords[0]) - (a + b) / 2) < 0:
            out = -out
        if out @ ((a + b) / 2 - centre) < 0:
            continue
        tip = max((sh.get_coordinates(piece) - (a + b) / 2) @ out)
        a, b = a + out * tip, b + out * tip
        yield piece, (a, b, (a + b) / 2, out, width) if piece.distance(openings) < 60 else None


def beam(stub, length):
    a, b, _, out, _ = stub
    return sh.Polygon([a, b, b - out * length, a - out * length])


def far(post, stub):
    """The wall carried on to the other side of the post, where the post ended it."""
    return beam(stub, max((stub[2] - sh.get_coordinates(post)) @ stub[3]))


def elbow(first, second):
    """Two walls that meet at a shallow bend, mitred on both faces. None when they would not meet."""
    def meet(p, q):
        t, u = np.linalg.solve(np.column_stack([-first[3], second[3]]), q - p)
        return p - first[3] * t if t > 0 and u > 0 else None

    if angle(first[3], -second[3]) < 2:
        return None
    # The stub's ends lie on either side of its axis. Pair the ones on the same face.
    side = np.array([-first[3][1], first[3][0]])
    a, b = sorted(first[:2], key=lambda p: p @ side)
    c, d = sorted(second[:2], key=lambda p: p @ side)
    corners = meet(a, c), meet(b, d)
    if any(p is None for p in corners):
        return None
    shape = sh.Polygon([a, corners[0], c, d, corners[1], b])
    return shape if shape.is_valid else None


def lanes(post, network, way):
    """What of a wall runs straight past the post in one direction, with the faces it has on both sides."""
    centre = np.array(post.centroid.coords[0])
    turn = np.array([way, [-way[1], way[0]]])
    local = lambda shape: sh.transform(shape, lambda p: (p - centre) @ turn.T)
    box = local(post)
    x0, y0, x1, y1 = box.bounds
    near = sh.intersection(local(network), sh.box(x0 - 160, y0, x1 + 160, y1))
    if near.is_empty:
        return sh.Polygon()
    heights = np.unique(np.round(np.concatenate([sh.get_coordinates(near)[:, 1], [y0, y1]])))
    kept = []
    for low, high in zip(heights, heights[1:]):
        if high - low < 5:
            continue
        cut = box.intersection(sh.LineString([(x0 - 1, (low + high) / 2), (x1 + 1, (low + high) / 2)]))
        if cut.is_empty:
            continue
        a, _, b, _ = cut.bounds
        beyond = sh.points([(x, (low + high) / 2) for x in (a - 40, a - 120, b + 40, b + 120)])
        if sh.contains(near, beyond).all():
            kept.append(sh.box(a - 3, low, b + 3, high))
    lane = union(kept).buffer(6, join_style='mitre').buffer(-6, join_style='mitre') if kept else sh.Polygon()
    lane = union([p for p in parts(lane) if not p.buffer(-28).is_empty])
    return sh.transform(lane, lambda p: p @ turn + centre)


def through(post, ends, network):
    """The wall that would be here without the post, or None when the ends do not agree."""
    ways = []
    for end in ends:
        if not any(abs(end[3] @ way) > .998 for way in ways):
            ways.append(end[3])
    walls = [w for w in (lanes(post, network, way) for way in ways) if not w.is_empty]
    met = lambda end: walls and sh.LineString(end[:2]).buffer(STEP + 12).intersection(union(walls)).area > .4 * end[4] * STEP / 4
    rest = [e for e in ends if not met(e)]
    # The two halves of a wall that bends, or steps aside, at the post.
    for i, first in enumerate(rest):
        for second in rest[:i]:
            if walls or angle(first[3], -second[3]) > 35 or max(first[4], second[4]) > 1.5 * min(first[4], second[4]):
                continue
            aside = abs((second[2] - first[2]) @ np.array([-first[3][1], first[3][0]]))
            bend = elbow(first, second)
            if bend is None and aside <= 40:
                bend = sh.MultiPoint([*first[:2], *second[:2]]).convex_hull
            if bend is not None and bend.difference(post.buffer(STEP + 90)).area < 100:
                walls.append(bend)
                rest = [e for e in rest if e is not first and e is not second]
    if not walls and len(rest) == 2:
        first, second = rest
        link = second[2] - first[2]
        link = link / np.linalg.norm(link)
        turn = abs(first[3][0] * second[3][1] - first[3][1] * second[3][0])
        t, u = np.linalg.solve(np.column_stack([-first[3], second[3]]), second[2] - first[2]) if turn > .3 else (-1, -1)
        outside = t < 0 or u < 0 or post.distance(sh.Point(first[2] - first[3] * t)) > 60
        if turn <= .3 and abs(link @ np.array([-first[3][1], first[3][0]])) > .1:
            # Two parallel walls, one beside the other. Join them with a square step.
            narrow, wide = sorted(rest, key=lambda e: e[4])
            side = np.array([-wide[3][1], wide[3][0]])
            reach = [(q - wide[2]) @ side for q in (*narrow[:2], *wide[:2])]
            face = wide[2] - wide[3] * STEP
            step = sh.Polygon([face + side * r - wide[3] * d for r, d in (
                (min(reach), 0), (max(reach), 0), (max(reach), narrow[4]), (min(reach), narrow[4]))])
            return [far(post, narrow), step, beam(wide, STEP + narrow[4])]
        if outside and max(first[4], second[4]) < 1.6 * min(first[4], second[4]) and max(angle(-first[3], link), angle(second[3], link)) < 55:
            # A long pier across a wall that steps aside there. Join the two ends directly.
            return [sh.MultiPoint([*first[:2], *second[:2]]).convex_hull]
    if walls:
        for stub in rest:
            _, _, middle, out, _ = stub
            hit = sh.LineString([middle, middle - out * post.length]).intersection(union(walls))
            walls.append(far(post, stub) if hit.is_empty else beam(stub, sh.Point(middle).distance(hit) + 30))
    else:
        for stub in rest:
            reach = 0
            for other in rest:
                if other is stub:
                    continue
                turn = abs(stub[3][0] * other[3][1] - stub[3][1] * other[3][0])
                if turn < .3:
                    continue
                t, u = np.linalg.solve(np.column_stack([-stub[3], other[3]]), other[2] - stub[2])
                if t < 0 or u < 0:
                    continue
                reach = max(reach, t + other[4] / 2 / turn)
            walls.append(beam(stub, reach) if reach else far(post, stub))
    return walls


def voids(walls, rooms):
    """Hollow outlines too small to be a room. The visitor draws a pier as three or four thin strokes."""
    closed = sealed(walls, 15)
    found = []
    # Some boxes are open towards a room. Others are filled with the colour of the room they stand in.
    for area, largest in ((union([closed, rooms.buffer(20, join_style='mitre')]), 1.7e6), (closed, .4e6)):
        for piece in parts(area):
            for ring in piece.interiors:
                hole = sh.Polygon(ring)
                if not 15000 < hole.area < largest or any(hole.intersects(h) for h in found):
                    continue
                across, along = size(hole)
                if (along < 2300 and hole.area > .62 * across * along
                        and hole.exterior.intersection(closed.buffer(8)).length > .55 * hole.exterior.length):
                    found.append(hole)
    return found


def label_at(labels, shape):
    for label in labels:
        if shape.buffer(60).contains(sh.Point(label['at'])):
            return label['action']


def straight(post, ends, hollow, running):
    """A pier stands across its wall. A long thick stretch between two ends is wall already."""
    short, long = size(post)
    if post.area < .62 * short * long:
        return False  # a wedge between two walls
    if running:
        return long <= (4.6 if short > 420 else 2.6) * short or hollow
    along, across = 0, 0
    corners = sh.get_coordinates(post)
    for i, first in enumerate(ends):
        for second in ends[:i]:
            if angle(first[3], -second[3]) > 30:
                continue
            way = first[3]
            along = np.ptp(corners @ way)
            across = np.ptp(corners @ np.array([-way[1], way[0]]))
            if across < 1.35 * max(first[4], second[4]):
                return False
            return along <= (2.3 if hollow or along < 950 else 1.4) * across
    if len(ends) == 1 and hollow:
        return long <= 4 * short  # a rounded box at the free end of a wall
    return long <= (2.4 if hollow or short > 380 and long < 1500 else 1.7) * short


def joined(wall, ends):
    """One piece of wall that touches each wall it joins."""
    if len(parts(wall)) != 1:
        return False
    for a, b, _, out, width in ends:
        # Where the axis enters the post there must be new wall across most of the width.
        entry = sh.LineString([a, b]).buffer(1).union(sh.Polygon([a, b, b - out * 700, a - out * 700]))
        if wall.intersection(entry).area < .4 * width * 40:
            return False
    return True


class Paint:
    """The floors and rooms on one slab, by height, colour and connected piece."""

    def __init__(self, faces, chosen, slab):
        self.slab, self.faces = slab, faces
        self.index = np.flatnonzero(chosen)
        self.tree = sh.STRtree(sh.polygons(faces[self.index][:, :, [0, 2]].astype(float)))
        bare = faces[self.index]
        white = bare[:, 0, 3] == PLATE
        self.white, self.floors = plan(bare[white]), plan(bare[~white])
        # The bare slab runs on under the walkway, and the walkway under the rooms. Only what shows counts.
        over = bare[bare[:, 0, 1] > slab + 60]
        self.above = {PLATE: Sheet(self.floors), WALK: Sheet(plan(over[~np.isin(over[:, 0, 3], (PLATE, WALK))]))}

    def near(self, post, reach=420):
        window = post.buffer(reach, join_style='mitre')
        groups = {}
        for i in self.index[self.tree.query(window, predicate='intersects')]:
            groups.setdefault((int(self.faces[i, 0, 1]), int(self.faces[i, 0, 3])), []).append(i)
        found = []
        for key, members in groups.items():
            area = less(both(plan(self.faces[members]), window), post)
            if key[1] in self.above and key[0] <= self.slab + 60:
                area = less(area, self.above[key[1]].near(window.bounds))
            # A post's own slab reaches a little past it. That rim is no floor to carry on.
            found += [(key, p) for p in parts(whole(area, 75) if key[1] in (PLATE, WALK) else area, 900)]
        return found


def share(post, wall, regions, slab):
    """Give the space a post leaves to the rooms and floors beside it.

    Returns (shape, (height, colour) or None) and the length along which two of them now meet
    with no wall between, which the post used to close.
    """
    given, after = [], wall
    way = axis(post)
    turn = np.array([way, [-way[1], way[0]]])
    for piece in parts(less(post, wall), 400):
        edge = sh.difference(piece.boundary, after.buffer(3))
        # The outer corner of a building faces open air. No room reaches out there. A walkway can:
        # it runs on along a stairwell, whose opening looks the same from here.
        walk = [area.buffer(130) for key, area in regions if key[1] == WALK]
        if open_air(edge, regions) > .6 * edge.length and (
                not walk or edge.intersection(union(walk)).length < .15 * edge.length):
            given.append((piece, None, -1))
            continue
        touching = []
        for n, (key, area) in enumerate(regions):
            contact = edge.intersection(beside(area, 120 if key[0] > slab + 60 else 30, after)).length
            if contact > max(25, .06 * edge.length):
                touching.append((contact * (1.5 if key[0] > slab + 60 else 1), n))
        touching.sort(reverse=True)
        painted = [t for t in touching if regions[t[1]][0][1] != PLATE]
        bare = max(((c, regions[n][0]) for c, n in touching if regions[n][0][1] == PLATE), default=(0, None))
        # A window recess or a shaft stays white, however a room touches its corner.
        if not painted or painted[0][0] < .15 * edge.length or bare[0] > max(.5 * edge.length, 1.3 * painted[0][0]):
            given.append((piece, None if bare[0] < .4 * edge.length else bare[1], -1))
            continue
        rest = piece
        rooms = [n for _, n in painted if regions[n][0][1] != WALK]
        if len(painted) > 1:
            for n in rooms:
                # Square the room off to its own edges, and leave the rest of the space to the floor.
                close = sh.transform(sh.intersection(regions[n][1], piece.buffer(260)), lambda p: p @ turn.T)
                if close.is_empty:
                    continue
                square = sh.box(*close.bounds)
                if close.area < .6 * square.area:
                    square = close.convex_hull  # a room with a slanted side
                square = sh.transform(square.buffer(2), lambda p: p @ turn)
                mine = both(rest, square)
                rest = less(rest, square)
                given += [(p, regions[n][0], n) for p in parts(mine, 100)]
        last = next((n for _, n in painted if regions[n][0][1] == WALK), painted[0][1])
        given += [(p, regions[last][0], last) for p in parts(rest, 100)]
    opened = 0
    for i, (p, key, n) in enumerate(given):
        if key is None or n < 0:
            continue
        rim = sh.difference(p.boundary, after.buffer(4))
        for q, _, m in given[:i]:
            if m >= 0 and m != n:
                opened += rim.intersection(q.buffer(3)).length
        for m, (other, area) in enumerate(regions):
            if m != n and other[1] != PLATE and key[1] != other[1]:
                opened += rim.intersection(area.buffer(130 if other[0] > slab + 60 else 15)).length
    return [(p, key) for p, key, _ in given], opened


def open_air(edge, regions):
    """The length of an edge with no room, floor or white slab beside it."""
    return sh.difference(edge, sh.union_all([a.buffer(130) for _, a in regions])).length if regions else edge.length


def axis(post):
    corners = sh.get_coordinates(post.minimum_rotated_rectangle)
    way = corners[1] - corners[0]
    return way / np.linalg.norm(way)


def reach_out(post, walls):
    """Take the shoulders and crumbs beside a post with it, so its walls start clean."""
    window = post.buffer(700)
    for piece in parts(less(both(walls, window), post), 900):
        # The cap of an outside pier: it ends within a step of the post and joins nothing else.
        if (piece.distance(post) < 6 and not piece.intersects(window.exterior) and piece.area < .4e6
                and not piece.difference(post.buffer(330)).area > 100
                and size(piece)[1] > .7 * size(post)[0]):
            post = sh.Polygon(max(parts(union([post, piece.buffer(9, join_style='mitre')])), key=lambda p: p.area).exterior)
    best = clean = None
    for grow in (0, 70, 140, 230, 330):
        shape = post
        if grow:
            ring = both(walls, post.buffer(grow, join_style='mitre', mitre_limit=1.5))
            shape = sh.Polygon(max(parts(union([post, ring])), key=lambda p: p.area).exterior)
        beside_it = less(walls, shape)
        close, near, away, beyond = ([l.length for l in crossings(shape, beside_it, d)]
                                     for d in (14, STEP, STEP + 130, STEP + 330))
        # A shoulder is wider at the post than further along its wall.
        ragged = abs(len(near) - len(away)) * 200 + max(0, sum(near) - sum(away)) + grow * .5
        # The thick half of a pier can run on past the first two cuts, down to a thin partition.
        if len(near) == len(beyond) and sum(near) - sum(beyond) > 120:
            ragged = max(ragged, sum(near) - sum(beyond) + grow * .5)
        # Or stop before the first cut, as a rim of the pier round its walls. A little growth takes that in.
        rim = sum(close) - sum(near) > 120
        if rim and len(close) == len(near):
            ragged = max(ragged, sum(close) - sum(near) + grow * .5)
        if clean is None and grow <= 140 and not rim and close and len(close) == len(near) == len(away) and ragged < 120:
            clean = shape
        if best is None or ragged < best[0] - 40:
            best = ragged, shape
    return best[1] if clean is None else clean


def lining(end, ends):
    """A thin wall close beside a thick one that leaves the post the same way. It can stop at the post."""
    side = np.array([-end[3][1], end[3][0]])
    if any(angle(end[3], -e[3]) < 6 and abs((e[2] - end[2]) @ side) < 60 for e in ends):
        return False
    return any(e is not end and angle(end[3], e[3]) < 6 and e[4] > 2 * end[4]
               and abs((e[2] - end[2]) @ side) - (e[4] + end[4]) / 2 < 150 for e in ends)


def replace(post, walls, openings, regions, slab):
    """(footprint, its walls, the new wall or None, length left open) for one post."""
    shape = reach_out(post, walls)
    loose = list(jambs(shape, walls, openings))
    if loose:
        shape = sh.Polygon(max(parts(union([shape, *(p.buffer(9) for p, _ in loose)])), key=lambda p: p.area).exterior)
    network = sealed(union([less(walls, shape), openings]))
    ends = stubs(shape, network) + [s for _, s in loose if s is not None]
    ends = [e for e in ends if not lining(e, ends)]
    if not ends:
        return shape, ends, sh.Polygon(), 0
    base = through(shape, ends, network)
    clip = shape.buffer(2, join_style='mitre')
    tries = [base] + [[*base, far(shape, e)] for e in ends]
    tries += [[*base, far(shape, e), far(shape, f)] for i, e in enumerate(ends) for f in ends[:i]]
    best = None
    for walls_here in tries[:11]:
        wall = sealed(both(union(walls_here), clip), 12)
        if not joined(wall, ends):
            continue
        opened = share(shape, wall, regions, slab)[1]
        # Close what the post closed. Among equals, the least wall.
        score = max(0, opened - 60) * 400 + wall.area
        if best is None or score < best[0]:
            best = score, wall, opened
        if opened <= 60:
            break  # nothing stands open, and what follows only adds wall
    return (shape, ends, *best[1:]) if best else (shape, ends, None, 0)


def pits(paint, discs, walls, openings, labels):
    """Places of columns the visitor leaves out: a round floor under nothing, or a bare white hole."""
    for disc in parts(discs, 25000):
        across, along = size(disc)
        if along > 1000 or disc.area < .72 * across * along or len(sh.get_coordinates(disc.exterior)) < 11:
            continue
        # A balcony's edge can cut the floor under a column. The column was still round.
        yield sh.minimum_bounding_circle(disc).buffer(90) if across < .9 * along else disc
    hole = less(paint.white, union([walls, openings, paint.floors]))
    # Take window strips and hairlines off it, then look for what is as wide as a column.
    for piece in parts(hole.buffer(-110, join_style='mitre').buffer(110, join_style='mitre')):
        across, along = size(piece)
        if along < 1100 and along < 2 * across and piece.area > .6 * across * along:
            yield piece
    for label in labels:
        if label['action'] == 'gap':
            half = label['size'] / 2
            if 'turn' in label:
                yield sh.transform(sh.box(-half, -half, half, half), lambda p: p @ np.array([
                    [math.cos(math.radians(label['turn'])), math.sin(math.radians(label['turn']))],
                    [-math.sin(math.radians(label['turn'])), math.cos(math.radians(label['turn']))]]) + label['at'])
            else:
                yield sh.Point(label['at']).buffer(half)


def detect(walls, openings, labels, blocked, discs, paint):
    """Posts in one wall network: (footprint, kind, new wall, action)."""
    rooms = plan(paint.faces[paint.index[~np.isin(paint.faces[paint.index][:, 0, 3], (WALK, PLATE))]])
    hollow = list(voids(walls, rooms))
    boxes = sh.STRtree(hollow)
    doors = Sheet(openings)
    left = union([walls, *hollow])
    result, taken = [], []
    sheet = Sheet(left)
    for pit in pits(paint, discs, walls, openings, labels):
        near = sheet.near(pit.bounds, 700)
        named = label_at(labels, pit)
        if named == 'keep' or named != 'gap' and pit.intersection(near).area > .15 * pit.area:
            continue
        # Reach a little into the wall ends, so no seam is left where the new wall meets them.
        pit = pit.buffer(32)
        shape, ends, wall, opened = replace(pit, less(near, pit), doors.near(pit.bounds, 700), paint.near(pit), paint.slab)
        if ends and (len(ends) > 1 or opened < 250) and wall is not None and (named == 'gap' or shape.area < 1.6 * pit.area + 1.5e5):
            taken.append(shape)
            result.append((shape, 'gap', wall, 'wall'))
    if result:
        left = union([less(left, union([r[0] for r in result])), *(r[2] for r in result)])
    for radius in RADII:
        sheet, changes = Sheet(left), []
        seeds = [(seed, seed.buffer(radius + 12, join_style='mitre', mitre_limit=1.5))
                 for seed in parts(left.buffer(-radius, join_style='mitre'))]
        if radius == RADII[-1]:
            # A box on the face of a thick wall never stands apart from it. Start from its hollow.
            seeds += [(hole, hole.buffer(170, join_style='mitre')) for hole in hollow if size(hole)[0] > 90]
        for seed, grown in seeds:
            if size(seed)[1] > LONGEST:
                continue
            around = sheet.near(grown.bounds, 900)
            pieces = parts(sh.intersection(grown, around, grid_size=1))
            if not pieces:
                continue
            post = sh.Polygon(max(pieces, key=lambda p: p.area).exterior)
            across, along = size(post)
            if along > LONGEST or across > WIDEST or post.area > LARGEST:
                continue
            if any(post.intersection(p).area > .25 * min(post.area, p.area) for p in taken if p.intersects(post)):
                continue
            holes = [hollow[i] for i in boxes.query(post) if post.intersection(hollow[i]).area > .5 * hollow[i].area]
            action = label_at(labels, post)
            if action == 'keep':
                taken.append(post)
                result.append((post, 'kept', None, 'keep'))
                continue
            regions = paint.near(post)
            shape, ends, wall, opened = replace(post, around, doors.near(grown.bounds, 900), regions, paint.slab)
            if any(shape.intersection(p).area > 2000 for p in taken if p.intersects(shape)):
                shape = post
                network = sealed(union([less(around, post), doors.near(grown.bounds, 900)]))
                ends = stubs(post, network)
                wall = both(union(through(post, ends, network)), post.buffer(2)) if ends else sh.Polygon()
                wall = wall if not ends or joined(wall, ends) else None
                opened = share(post, wall, regions, paint.slab)[1] if wall is not None else 0
            kind = 'unsure' if wall is None else 'wall' if len(ends) > 1 else 'end' if ends else 'free'
            running = wall is not None and any(
                angle(e[3], -f[3]) < 6 for i, e in enumerate(ends) for f in ends[:i])
            gain = shape.area - (wall.area if wall is not None else shape.area)
            if action is None:
                if kind == 'unsure' or gain < max(MIN_GAIN, .06 * shape.area) or not straight(post, ends, bool(holes), running):
                    continue
                if ends and less(shape, wall.buffer(FLUSH, join_style='mitre')).is_empty:
                    continue
                if kind == 'end' and across < 1.35 * ends[0][4]:
                    continue
                # A shaft wide enough to stand in is a room of its own, unless it stands outside the building.
                if any(size(h)[0] > 700 for h in holes):
                    outdoors = sum(p.area for p, key in share(shape, wall, regions, paint.slab)[0] if key is None)
                    if outdoors < .5 * (shape.area - wall.area):
                        continue
                if opened > max(420, 1.25 * across if len(ends) > 1 else 0):
                    continue
                if blocked is not None and post.intersection(blocked).area > .02 * post.area:
                    continue
            taken.append(shape)
            if action == 'solid':
                wall = shape = post
            elif action == 'remove' or wall is None:
                wall = sh.Polygon()
            result.append((shape, kind, wall, action or ('remove' if wall.is_empty else 'wall')))
            changes.append((shape, wall))
        # Posts of one size stand apart, so one cut serves them all before the next size.
        if changes:
            left = union([less(left, union([p for p, _ in changes])), *(w for _, w in changes)])
    # A window pier in front of an open hall stands on nothing here, and its glass is not drawn.
    for piece in parts(left):
        if size(piece)[1] < PIER and label_at(labels, piece) != 'keep':
            if open_air(piece.exterior, paint.near(piece)) > .95 * piece.exterior.length:
                result.append((piece, 'free', sh.Polygon(), 'remove'))
    now = union([less(walls, union([r[0] for r in result if r[2] is not None])), *(r[2] for r in result if r[2] is not None)])
    for piece in breaks(now, openings, rooms, paint):
        if not any(piece.intersection(r[0]).area > .3 * piece.area for r in result if r[2] is None or r[0].intersects(piece)):
            result.append((piece, 'break', piece, 'wall'))
    return result


def breaks(walls, openings, rooms, paint):
    """Short breaks in a wall that are no opening: thin cuts, and partitions that stop short in white."""
    shut = openings.buffer(5)
    cuts = less(walls.buffer(45, join_style='mitre').buffer(-45, join_style='mitre'), union([walls, shut]))
    for piece in parts(cuts, 2500):
        across, along = size(piece)
        if across < 95 and along < 520 and piece.boundary.intersection(walls.buffer(3)).length > .6 * piece.length:
            yield piece.buffer(14, join_style='mitre')
    left = less(paint.white, union([walls, shut, paint.floors]))
    touching = walls.buffer(12)
    beside_it = rooms.buffer(12)
    for piece in parts(left.buffer(-25, join_style='mitre').buffer(25, join_style='mitre'), 3000):
        across, along = size(piece)
        if not (55 < across < 260 and along < 520 and piece.area > .6 * across * along):
            continue
        held = piece.boundary.intersection(touching).length
        roomy = piece.boundary.intersection(beside_it).length
        if held > .6 * across and roomy > 1.1 * along:
            yield piece.buffer(14, join_style='mitre')


class Patch:
    """Hidden triangles and their replacements, sharing one vertex table."""

    def __init__(self):
        self.points, self.indices = {}, []

    def add(self, triangle, colour):
        for x, y, z in triangle:
            self.indices.append(self.points.setdefault((round(x), int(y), round(z), int(colour)), len(self.points)))

    def cap(self, shape, y, colour):
        for piece in parts(shape):
            for face in sh.get_parts(sh.constrained_delaunay_triangles(piece)):
                self.add([(x, y, z) for x, z in face.exterior.coords[:-1]], colour)

    def side(self, line, low, high, colour):
        for piece in sh.get_parts(line):
            if piece.geom_type != 'LineString':
                continue
            for (x, z), (u, v) in zip(piece.coords, piece.coords[1:]):
                if math.hypot(u - x, v - z) < 1:
                    continue
                self.add([(x, low, z), (u, low, v), (x, high, z)], colour)
                self.add([(x, high, z), (u, low, v), (u, high, v)], colour)


def read(level, tile, folder=PAGE):
    """The floor as the map draws it by default, in absolute millimetres, with each triangle's origin."""
    raw = gzip.decompress((folder / f'floor-details-{level}.bin').read_bytes())
    split = 4 + int.from_bytes(raw[:4], 'little')
    mesh, meta = raw[4:split], json.loads(raw[split:])
    if meta['tile'] != digest(tile):
        raise ValueError('Regenerate the display from the current visitor release.')
    meta.pop('posts', None)
    depth, common = meta.get('depth', 0) // 3, HEADER.unpack_from(mesh)[3] // 3
    details = decode(mesh)[0]
    source = decode(gzip.decompress(tile))[0]
    # Floor 1 repeats a third of its walls in the two sections that draw its theatres flat or
    # stepped. Read the flat one, as the map does, and note where the stepped one says the same.
    shared, flat = (n // 3 for n in HEADER.unpack_from(gzip.decompress(tile))[3:5])
    named = lambda face: tuple(sorted(map(tuple, face.astype(int).tolist())))
    stepped = {}
    for i in range(flat, len(source)):
        stepped.setdefault(named(source[i]), []).append(i)
    twins = {i: found for i in range(shared, flat) if (found := stepped.get(named(source[i])))}
    source = source[:flat].copy()
    source[:, :, 1] += BASES[level]
    hidden = np.array([*meta['overhead'], *meta['roomDoors'], *meta['passageDoors']['offsets']], dtype=int) // 3
    keep = np.ones(len(source), bool)
    keep[hidden[hidden < len(source)]] = False
    first = np.flatnonzero(keep)
    faces = np.concatenate([source[first], details[depth:common]])
    # Visitor triangles count from zero. Cutaway triangles are stored below zero.
    origin = np.concatenate([first * 3, -1 - np.arange(depth, common) * 3])
    points = np.frombuffer(mesh, '<i4', HEADER.unpack_from(mesh)[1] * 4, HEADER.size).reshape(4, -1).T
    panels = points[meta['passageDoors']['indices']].reshape(-1, 3, 4)
    return raw[:split], meta, faces, origin, panels, twins


def one_theatre(tile, origin, twins):
    """The triangles that Floors 1 and 2 show with one drawing of their theatres only, flat or stepped."""
    shared = HEADER.unpack_from(gzip.decompress(tile))[3] // 3
    return np.array([o // 3 >= shared and o // 3 not in twins for o in origin.tolist()], dtype=bool)


def beside(area, reach, walls):
    """The area and what lies within reach of it, on its own side of the walls."""
    return union([p for p in parts(less(area.buffer(reach), walls)) if p.intersects(area)])


def steps(values):
    """Differences from one number to the next, which compress far better than the numbers."""
    return np.diff(np.array(values, dtype=int), prepend=0).tolist()


def shade(colour):
    return sum(round((colour >> s & 255) * .85) << s for s in (16, 8, 0))


def shades(colour):
    """The colours the visitor may have rounded a room's sides to."""
    near = [[round((colour >> s & 255) * .85) + d for d in (-1, 0, 1)] for s in (16, 8, 0)]
    return [r << 16 | g << 8 | b for r in near[0] for g in near[1] for b in near[2]]


def simplify(level, tile, labels, folder=PAGE):
    head, meta, faces, origin, panels, twins = read(level, tile, folder)
    base = BASES[level]
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    height, colour = faces[:, 0, 1], faces[:, 0, 3]
    footprints = sh.polygons(faces[:, :, [0, 2]].astype(float))
    tree = sh.STRtree(footprints)
    stairs = np.isin(colour, [0xbdd5c9, 0xc8ded2, 0xa8bbb1, 0x9fb3a9, 0xbcd7d0, 0x90b6ae, 0x628d87])
    patch, hidden, shapes = Patch(), set(), []
    rooms, cells = {}, {}
    openings_all = np.concatenate([faces, panels])
    openings_all = openings_all[(np.ptp(openings_all[:, :, 1], axis=1) == 0)
                                & np.isin(openings_all[:, 0, 3], (SILL, DOOR))]
    for top in sorted(set(height[flat & (colour == WALL)])):
        slab = top - CUT
        if (slab - base) % 100 or (flat & (colour == WALL) & (height == top)).sum() < 40:
            continue
        caps = flat & (colour == WALL) & (height == top)
        walls = sealed(plan(faces[caps]))
        y = openings_all[:, 0, 1]
        openings = plan(openings_all[(y >= slab - 10) & (y <= top + 30)])
        treads = faces[stairs & (faces[:, :, 1].max(1) > slab + 30) & (faces[:, :, 1].min(1) < top)]
        discs = plan(faces[flat & (origin < 0) & (height == slab + 26)])
        paint = flat & (((height >= slab) & (height <= slab + 60)) | ((height >= top - 40) & (height < top)))
        paint &= ~np.isin(colour, (WALL, SILL, DOOR, SIDE, RAIL))
        floors = Paint(faces, paint, slab)
        posts = detect(walls, openings, labels, plan(treads) if len(treads) else None, discs, floors)
        changed = [p for p in posts if p[3] != 'keep']
        for post, kind, wall, action in posts:
            x, z = post.representative_point().coords[0]
            shapes.append(dict(floor=level, at=[round(x), round(z)], action=action,
                               ring=[round(v) for v in sh.get_coordinates(post.exterior.simplify(4))[:-1].ravel()]))
        tints = np.unique(colour[paint & (height >= top - 40) & (colour != PLATE)])
        lit = np.flatnonzero(~flat & (faces[:, :, 1].min(1) >= slab) & (faces[:, :, 1].max(1) < top)
                             & (faces[:, :, 1].max(1) >= top - 40) & np.isin(colour, [n for t in tints for n in shades(int(t))]))
        now = union([less(walls, union([p[0] for p in changed])), *(p[2] for p in changed)]) if changed else walls
        outer_faces(patch, hidden, faces, lit, now, openings, union([floors.white, floors.floors]), slab, top)
        if not changed:
            continue
        sheet = Sheet(walls)
        everything = union([p[0] for p in changed])
        retired = {int(i) for i in tree.query(everything, predicate='intersects')
                   if caps[i] and footprints[i].area}
        retired = [i for i in retired if footprints[i].intersection(everything).area > 1]
        # One surface, so no seam shows where the new wall meets the old one.
        patch.cap(union([tidy(less(plan(faces[retired]), everything), everything), *(p[2] for p in changed)]), top, WALL)
        hidden.update(retired)
        quads, cuts, outside = {}, {}, []
        for gone in parts(everything):
            filled = union([w for p, _, w, _ in changed if p.intersects(gone)])
            after = union([tidy(less(sheet.near(gone.bounds, 400), gone), gone), filled])
            near = gone.buffer(4, join_style='mitre')
            within = gone.buffer(30, join_style='mitre')
            for i in tree.query(near, predicate='intersects'):
                f = faces[i]
                # The base of the post, and what stood inside it: lips, linings and its own faces.
                if ((flat[i] and colour[i] == WALL and height[i] == slab)
                        or (colour[i] == SIDE and not flat[i] and slab <= f[:, 1].min() and f[:, 1].max() <= top)):
                    if within.contains(sh.multipoints(f[:, [0, 2]].astype(float))):
                        hidden.add(int(i))
                        continue
                if colour[i] != SIDE or flat[i] or f[:, 1].max() != top:
                    continue
                ends = sorted({(int(x), int(z)) for x, _, z, _ in f})
                if len(ends) < 2 or sh.LineString([ends[0], ends[-1]]).intersection(near).length < 2:
                    continue
                hidden.add(int(i))
                quads.setdefault((ends[0], ends[-1], int(f[:, 1].min())), []).append(near)
            patch.side(sh.line_merge(sh.intersection(after.boundary, near)), slab, top, SIDE)
            # Carry the floor or the room beside it over the space a post leaves.
            regions = floors.near(gone)
            for piece, key in share(gone, both(after, gone.buffer(3)), regions, slab)[0]:
                window = piece.buffer(200)
                groups = {}
                for i in tree.query(window, predicate='intersects'):
                    if paint[i]:
                        groups.setdefault((int(height[i]), int(colour[i])), []).append(i)
                if key is None:
                    # Outside the building. Take the slab under the post away with it.
                    outside.append(piece)
                    for (level_y, tint), found in groups.items():
                        if level_y <= slab + 60:
                            for i in found:
                                if footprints[i].intersection(piece).area > 1:
                                    cuts.setdefault((level_y, tint), {}).setdefault(int(i), []).append(piece)
                    continue
                if key[1] == PLATE:
                    # A white shaft. Take the disc of walkway from under the column, if it has one.
                    for (h, other), found in groups.items():
                        if other != PLATE and h <= slab + 60:
                            for i in found:
                                if footprints[i].intersection(piece).area > 1:
                                    cuts.setdefault((h, other), {}).setdefault(int(i), []).append(piece)
                    patch.cap(less(piece, union([a for (h, c), a in areas_of(groups, faces, window) if c == PLATE])), *key)
                    continue
                areas = {k: union([sh.intersection(plan(faces[v]), window)]) for k, v in groups.items()}
                areas.setdefault(key, sh.Polygon())
                level_y, tint = key
                if level_y > slab + 60:
                    # The outline of a room stops a little short of a pier. Close that gap too.
                    grown = union([areas[key], piece]).buffer(65, join_style='mitre').buffer(-65, join_style='mitre')
                    others = union([a for (h, c), a in areas.items() if (h, c) != key and c not in (PLATE, WALK)])
                    piece = less(less(union([piece, both(sh.make_valid(grown), piece.buffer(130))]), after), others)
                    piece = max(parts(piece), key=lambda p: p.area, default=None)
                    if piece is None:
                        continue
                else:
                    # A box has its own bare finish, level with the floor round it. A round column
                    # has a disc of walkway under it, also where it stood in a room.
                    for (h, other), found in groups.items():
                        if other == PLATE and h > slab + 10 or other != tint and level_y <= h <= slab + 60:
                            for i in found:
                                if footprints[i].intersection(piece).area > 1:
                                    cuts.setdefault((h, other), {}).setdefault(int(i), []).append(piece)
                fill = less(piece, union([a for (h, c), a in areas.items() if h == level_y and c != PLATE]))
                patch.cap(fill, level_y, tint)
                if level_y < top - 40:
                    continue
                exposed = sh.difference(piece.boundary, union([after, areas[key]]).buffer(3))
                patch.side(exposed, slab, level_y, shade(tint))
                extend_ring(meta, rooms, cells, level_y - base, piece)
        for post, _, _, _ in changed:
            around = [i for i in tree.query(post.buffer(400), predicate='intersects') if colour[i] == RAIL]
            bars = [i for i in around if flat[i] and slab + 1000 < height[i] < slab + 1160]
            if not bars:
                continue
            hidden.update(int(i) for i in around if post.buffer(2).contains(footprints[i]) and slab <= faces[i][:, 1].min())
            # A guard rail stopped at the post. Carry it on.
            rail = less(plan(faces[bars]), post)
            ends = stubs(post, rail, 25)
            if len(ends) == 2:
                level_y = int(max(height[i] for i in bars))
                bar = both(union(through(post, ends, rail)), post.buffer(2))
                patch.cap(bar, level_y, RAIL)
                patch.side(bar.boundary, level_y - 50, level_y, RAIL)
        for (a, b, foot), masks in quads.items():
            rest = sh.LineString([a, b]).difference(sh.union_all(masks))
            patch.side(sh.MultiLineString([l for l in sh.get_parts(rest) if l.length > 20]), foot, top, SIDE)
        for (level_y, tint), found in cuts.items():
            hidden.update(found)
            rest = less(plan(faces[list(found)]), union([p for v in found.values() for p in v]))
            # A post's slab is a little larger than the post. Leave no rim of it standing outside.
            patch.cap(union([p for p in parts(rest) if not p.buffer(-40).is_empty
                             or not any(p.distance(o) < 60 for o in outside)]), level_y, tint)
    if level == '1':
        import round_room
        round_room.draw(patch, hidden, faces, meta)
    import outdoor_stairs
    outdoor_stairs.draw(level, patch, hidden, faces)
    import plan_fixes
    plan_fixes.draw(level, patch, hidden, faces)
    import split_level
    split_level.draw(level, patch, faces, folder)
    import inner_windows
    inner_windows.draw(level, patch, hidden, faces)
    import open_rooms
    added = open_rooms.draw(level, patch, hidden, faces)
    import buried_faces
    buried_faces.drop(patch, hidden, faces, one_theatre(tile, origin, twins))
    meta['posts'] = dict(
        omit=steps(sorted({t for i in hidden if origin[i] >= 0
                           for t in (int(origin[i]) // 3, *twins.get(int(origin[i]) // 3, ()))})),
        hide=steps(sorted(int(-1 - origin[i]) // 3 for i in hidden if origin[i] < 0)),
        points=[steps(column) for column in zip(*patch.points)], indices=steps(patch.indices),
        rooms=rooms, cells=cells, **({'added': added} if added else {}))
    packet = head + json.dumps(meta, separators=(',', ':')).encode()
    return level, gzip.compress(packet, mtime=0), shapes


def outer_faces(patch, hidden, faces, chosen, walls, openings, inside, slab, top):
    """Draw the outside of an outer wall as wall, where the visitor fills the wall with its room's colour.

    `chosen` counts the upright faces in a room's colour. Those in doorways and towards a hall stay.
    Some rooms stand a little outside their wall. The wall takes that strip in.
    """
    quads = {}
    for i in chosen:
        ends = sorted({(int(x), int(z)) for x, _, z, _ in faces[i]})
        if len(ends) == 2:
            quads.setdefault((*ends, int(faces[i, :, 1].min()), int(faces[i, :, 1].max()), int(faces[i, 0, 3])), []).append(int(i))
    capped, shut, covered = Sheet(walls.buffer(PROUD, join_style='mitre')), Sheet(openings.buffer(30)), Sheet(union([walls, openings, inside]))
    walls_at, found = Sheet(walls), 0
    for (a, b, low, high, tint), members in quads.items():
        line = sh.LineString([a, b])
        if line.length < 60:
            continue
        way = np.subtract(b, a) / line.length
        out = np.array([-way[1], way[0]]) * 80
        near = covered.near(line.bounds, 200)
        bare = []
        for side in (out, -out):
            free = sh.difference(sh.transform(line, lambda p: p + side), near)
            bare += [sh.transform(l, lambda p: p - side) for l in sh.get_parts(free) if l.length > 60]
        if not bare:
            continue
        bare = sh.union_all(bare).buffer(1, cap_style='flat')
        bare = sh.intersection(line, bare).intersection(capped.near(line.bounds, 50)).difference(shut.near(line.bounds, 50))
        bare = [l for l in sh.get_parts(bare) if l.geom_type == 'LineString' and l.length > 60]
        if not bare:
            continue
        bare = sh.multilinestrings(bare)
        hidden.update(members)
        patch.side(bare, slab, top, SIDE)
        strip = less(both(bare.buffer(PROUD + 5, cap_style='flat'), covered.near(line.bounds, 200)), walls_at.near(line.bounds, 200))
        patch.cap(union([p for p in parts(strip) if p.distance(bare) < 2 and not p.buffer(-3).is_empty]), top, WALL)
        patch.side(line.difference(bare.buffer(1, cap_style='flat')), low, high, tint)
        found += 1
    return found


def areas_of(groups, faces, window):
    return [(k, both(plan(faces[v]), window)) for k, v in groups.items()]


def polygon(rings):
    area = sh.Polygon()
    for ring in rings:
        area = area.symmetric_difference(sh.Polygon(np.reshape(ring, (-1, 2))).buffer(0))
    return area


def extend_ring(meta, rooms, cells, y, piece):
    """The outline that lights up under the pointer follows the same edge."""
    best, found = 200, None
    for store, source in ((rooms, {k: v[:2] for k, v in meta['rooms'].items()}),
                          (cells, {str(i): (c[1], c[4]) for i, c in enumerate(meta['cells'])})):
        for key, (height, rings) in source.items():
            if height != y:
                continue
            rings = store.get(key, rings)
            xs, zs = rings[0][::2], rings[0][1::2]
            a, b, c, d = piece.bounds
            if a > max(xs) + 60 or c < min(xs) - 60 or b > max(zs) + 60 or d < min(zs) - 60:
                continue
            length = polygon(rings).buffer(40).intersection(piece.boundary).length
            if length > best:
                best, found = length, (store, key, rings)
    if not found:
        return
    store, key, rings = found
    whole = union([polygon(rings), piece]).buffer(20, join_style='mitre').buffer(-20, join_style='mitre')
    largest = max(parts(whole), key=lambda p: p.area)
    if len(parts(whole)) > 1 and largest.area < .98 * whole.area:
        return
    outline = [[round(v) for v in sh.get_coordinates(r)[:-1].ravel()] for r in sh.get_rings(largest)]
    store[key] = outline
    if store is rooms:
        # Several numbers can stand for one surface, such as the Printing Office.
        for other, (height, same, *_) in meta['rooms'].items():
            if height == y and rooms.get(other, same) == rings:
                rooms[other] = outline


def shell_walls(shell, shapes):
    """The exterior keeps each pier's sides. Run its wall straight past the piers the floors no longer show."""
    slabs = {'B': [-2200], '1': [0, 1000], '2': [4400], '3': [7400], '4': [10400]}
    faces = decode(shell)[0].astype(int)
    upright = np.flatnonzero((np.ptp(faces[:, :, 1], axis=1) > 0) & np.isin(faces[:, 0, 3], WALL_BANDS))
    levels = {}
    for i in upright:
        ends = sorted({(int(x), int(z)) for x, _, z, _ in faces[i]})
        if len(ends) == 2:
            band = int(faces[i, :, 1].min()), int(faces[i, :, 1].max())
            levels.setdefault(band, {}).setdefault((*ends,), []).append(int(i))
    omit, walls = set(), []
    for (low, high), quads in levels.items():
        near = [s for s in shapes if s['action'] == 'wall' and any(low <= y <= high for y in slabs[s['floor']])]
        lines = {q: sh.LineString(q) for q in quads}
        tree, keys = sh.STRtree(list(lines.values())), list(lines)
        rest = dict(lines)
        # The sides of a box are often narrower than its two ends. Fill those notches before reaching out 90 mm.
        grown = union([sh.Polygon(np.reshape(s['ring'], (-1, 2))).buffer(350, join_style='mitre') for s in near])
        for area in parts(grown.buffer(-260, join_style='mitre')):
            hit = [keys[i] for i in tree.query(area, predicate='intersects')]
            loose = []
            for q in hit:
                for piece in sh.get_parts(rest[q].difference(area)):
                    for end, other in (piece.coords, piece.coords[::-1]) if len(piece.coords) == 2 else ():
                        if area.distance(sh.Point(end)) < 1:
                            loose.append((np.array(end), np.array(other), q))
            if len(loose) != 2:
                continue
            (a, before, q), (b, after, _) = loose
            span = np.linalg.norm(b - a)
            if not 100 < span < 3000 or np.linalg.norm(before - a) < 60 or np.linalg.norm(after - b) < 60:
                continue
            way = (b - a) / span
            first = (a - before) / np.linalg.norm(a - before)
            second = (after - b) / np.linalg.norm(after - b)
            corners = [a, b]
            if angle(first, way) > 25 or angle(way, second) > 25:
                turn = first[0] * second[1] - first[1] * second[0]
                if abs(turn) > .3:
                    # A corner. Both walls run on until they meet.
                    t, u = np.linalg.solve(np.column_stack([first, second]), b - a)
                    if t < 0 or u < 0:
                        continue
                    corners = [a, a + first * t, b]
                elif first @ second > 0 and (b - a) @ first > 0:
                    # The wall steps aside.
                    corners = [a, a + first * ((b - a) @ first), b]
                else:
                    continue
                if area.buffer(30).distance(sh.Point(corners[1])) > 0:
                    continue
            for h in hit:
                rest[h] = rest[h].difference(area)
            for c, d in zip(corners, corners[1:]):
                if np.linalg.norm(d - c) > 1:
                    walls.append([*map(round, (*c, *d)), low, high, int(faces[quads[q][0], 0, 3])])
        for q, line in rest.items():
            if line.equals(lines[q]):
                continue
            omit.update(quads[q])
            for piece in sh.get_parts(line):
                if piece.length > 1:
                    (a, b) = piece.coords
                    walls.append([*map(round, (*a, *b)), low, high, int(faces[quads[q][0], 0, 3])])
    frames = door_frames(faces)
    omit.update(i for members in frames.values() for i in members)
    walls += [[*ends, FRAME_FOOT, top, RAIL] for *ends, top in frames]
    return dict(shell=digest(shell), omit=steps(sorted(omit)), walls=walls)


def door_frames(faces):
    """The outside doors on Floor 1 whose frame starts under the cut, as {(x, z, x, z, top): triangles}."""
    foot, top = faces[:, :, 1].min(axis=1), faces[:, :, 1].max(axis=1)
    quads = {}
    for i in np.flatnonzero((foot > 0) & (foot < FRAME_FOOT) & (top > foot) & (faces[:, 0, 3] == RAIL)):
        ends = np.unique(faces[i][:, [0, 2]], axis=0)
        if len(ends) == 2:
            quads.setdefault((*map(int, ends.ravel()), int(top[i])), []).append(int(i))
    return {k: found for k, found in quads.items() if len(found) == 2}


def build(folder=PAGE, write=True):
    """Redraw the walls of the cutaways and exterior in `folder`."""
    tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
    labels = json.loads(LABELS.read_text()) if LABELS.exists() else []
    for label in labels:
        if label['action'] not in ACTIONS or label['floor'] not in BASES:
            raise ValueError(f'Unknown wall label: {label}')
    shapes = []
    with ProcessPoolExecutor(len(BASES)) as pool:
        jobs = [pool.submit(simplify, f, tiles[f], [l for l in labels if l['floor'] == f], folder) for f in BASES]
        for job in jobs:
            level, packet, found = job.result()
            print(level, dict(Counter(s['action'] for s in found)), len(packet), 'bytes')
            shapes.extend(found)
            for label in labels:
                if label['floor'] == level and not any(
                        sh.Polygon(np.reshape(s['ring'], (-1, 2))).buffer(60).contains(sh.Point(label['at'])) for s in found):
                    print('  no shape to change at', label['at'])
            if write:
                (folder / f'floor-details-{level}.bin').write_bytes(packet)
    if write:
        (folder / SHAPES).write_text(json.dumps(shapes, separators=(',', ':')) + '\n')
        shell = shell_walls(gzip.decompress((folder / 'campus-exterior.bin').read_bytes()), shapes)
        (folder / SHELL).write_text(json.dumps(shell, separators=(',', ':')) + '\n')
        print('exterior', len(shell['omit']), 'triangles out,', len(shell['walls']), 'walls in')
    return shapes


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--check', action='store_true', help='Report without writing')
    build(write=not parser.parse_args().check)
