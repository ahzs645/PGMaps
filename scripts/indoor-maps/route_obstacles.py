"""What stands on the open floor that directions are drawn across: `route-obstacles.json`.

`campus-stats.bin` holds the open floor of each storey, read from the floor's paint alone. Stairs are painted as
floor there, and a wall, a rail, a thin column, a row of lockers or a rack that stands on the paint leaves no gap in it.
This finds them in the floors as the map draws them: the visitor's tile, our cutaway with its plain walls, and
`locker-banks.json`, with the rows that the halls have (`indoor-halls.json`). Only what stands inside the open floor is written. A flight that a person can walk under, or
that lies under a floor, is left out from there on.

Closed rings by storey, whole centimetres of x and z in the drawing's own plan. The first corner is not repeated.
A ring inside another is a hole in it. Run it after the floor details or `campus-stats.bin` change, without the model:
python3 scripts/indoor-maps/route_obstacles.py
"""
import gzip
import json

import numpy as np
import shapely as sh

import plan_fixes
import wall_posts as wp
from floor_tiles import PAGE, public_tiles

OUT = PAGE / 'route-obstacles.json'
RAILS = (wp.RAIL, 0x517485)
FLIGHTS = (0xbdd5c9, 0xc8ded2, 0xbcd7d0, 0x90b6ae)  # treads up to the next floor, and down from this one
FLOOR = 25  # how far paint lies above its slab
LOW, HEAD = 100, 2200  # lower than this is no obstacle, and higher can be walked under
DEEP = 120  # less far inside the open floor, a shape is the edge of it, drawn a little differently
THIN = 60  # half the width of the narrowest column among the gaps in the paint
LARGEST = 0.6e6  # wider gaps in the paint are holes in the open floor already
LEAST = 0.02e6
LOCKER = 150  # half the depth the map draws a row of lockers with
STANDS = {'lockers': ('banks', 0.305), 'racks': ('racks', 0.61)}  # usual depths in metres: lockers.ts, shelving.ts


def shape(rings):
    """Even-odd, in millimetres."""
    area = sh.Polygon()
    for ring in rings:
        area = area.symmetric_difference(sh.Polygon(ring).buffer(0))
    return area


def drawn(level, tile):
    """Every triangle of a floor as the map draws it, with the plain walls in place of posts."""
    _, _, faces, origin, panels, _ = wp.read(level, tile)
    raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
    posts = json.loads(raw[4 + int.from_bytes(raw[:4], 'little'):])['posts']
    omit, hide = (np.cumsum(posts[k]) for k in ('omit', 'hide'))
    gone = np.where(origin >= 0, np.isin(origin // 3, omit), np.isin((-1 - origin) // 3, hide))
    points = np.stack([np.cumsum(column) for column in posts['points']], axis=1)
    return np.concatenate([faces[~gone], panels, points[np.cumsum(posts['indices'])].reshape(-1, 3, 4)])


def obstacles(faces, floor, lockers):
    faces = faces[np.isin(faces[:, 0, 3], (wp.WALK, wp.SILL, wp.PLATE, wp.WALL, *RAILS, *FLIGHTS))].astype(int)
    colour, heights = faces[:, 0, 3], faces[:, :, 1]
    top, level = heights.max(axis=1), np.ptp(heights, axis=1) < 5
    plans = sh.polygons(faces[:, :, [0, 2]].astype(float))
    sh.prepare(floor)
    near = sh.intersects(plans, floor)

    def union(chosen):
        return sh.union_all(plans[chosen & near & (sh.area(plans) > 1)])

    paint = level & np.isin(colour, (wp.WALK, wp.SILL))
    painted = {y: union(paint & (top == y)) for y in np.unique(top[paint & near]).tolist()}
    # The bare slab under it is floor too, as beneath a flight.
    bare = level & (colour == wp.PLATE)
    slabs = {y: s.union(union(bare & np.isin(top, (y, y - FLOOR)))) for y, s in painted.items() if s.area > 1e6}
    sills = union(level & (colour == wp.SILL))

    def standing(chosen, outline):
        """Shapes by their height, without what is too low or too high to be in the way on the floor painted there."""
        groups = {}
        for y in np.unique(top[chosen & near]).tolist():
            clear = tuple(at for at in slabs if not LOW <= y - at + FLOOR <= HEAD)
            groups.setdefault(clear, []).append(y)
        found = []
        for clear, ys in groups.items():
            area = outline(chosen & near & np.isin(top, ys))
            block = sh.union_all([s for at, s in slabs.items() if at not in clear])
            found.append(area.difference(sh.union_all([slabs[at] for at in clear]).difference(block)))
        return sh.union_all(found)

    def upright(chosen):
        """Seen from above, an upright face is a line."""
        ends = faces[chosen][:, :, [0, 2]].astype(float)
        sides = np.stack([ends, np.roll(ends, -1, axis=1)], axis=2)
        longest = np.linalg.norm(sides[:, :, 1] - sides[:, :, 0], axis=2).argmax(axis=1)
        return sh.union_all(sh.buffer(sh.linestrings(sides[np.arange(len(sides)), longest]), 25, cap_style='square'))

    walls = standing(level & (colour == wp.WALL), union)
    rails = standing(~level & np.isin(colour, RAILS), upright)
    flights = standing(level & np.isin(colour, FLIGHTS), union)
    ground = sh.union_all([*painted.values(), union(level & np.isin(colour, FLIGHTS))])
    # A gap beside a doorway is a sill that nobody painted.
    gaps = [sh.Polygon(hole) for part in wp.parts(ground) for hole in part.interiors]
    columns = [g for g in gaps if LEAST < g.area < LARGEST and not g.buffer(-THIN).is_empty and g.distance(sills) > FLOOR]

    inner = floor.buffer(-DEEP)
    found = [lockers]
    for area in (walls, rails, flights, sh.union_all(columns)):
        found.append(area.intersection(inner).buffer(DEEP + 30, join_style='mitre').intersection(area))
    # Close the hairlines between treads and round rails, then keep to the open floor.
    whole = sh.union_all(found).buffer(30, join_style='mitre').buffer(-30, join_style='mitre')
    return [p for p in wp.parts(whole.intersection(floor).difference(sills)) if p.area > LEAST]


def hall_stands(level):
    """The rows of lockers and the racks in the halls, in millimetres of the drawing, each with its back on its line."""
    for hall in json.loads((PAGE / 'indoor-halls.json').read_text())['halls']:
        axes = np.array([hall['along'], hall['across']])
        for part in hall['parts']:
            kind, deep = STANDS.get(part['shape'], (None, 0))
            if not kind or level not in part.get('floors', hall['floors']):
                continue
            for bank in part[kind]:
                (a, b), front = np.array(bank['line']), np.array(bank['toward'])
                out = np.array([a[1] - b[1], b[0] - a[0]]) / np.hypot(*(b - a))
                out *= np.sign(out @ (front - a)) * bank.get('depth', deep)
                yield sh.Polygon((np.array([a, b, b + out, a + out]) @ axes + hall['origin']) * 1000)


def openings(level):
    """Where the stair under it is open to this floor. The open floor of the statistics still has it."""
    return [plan_fixes.shape(fix) for fix in json.loads(plan_fixes.FIXES.read_text())
            if fix['kind'] == 'open' and fix['floor'] == level]


def rings_of(parts):
    # On whole centimetres before the rings are taken, so that rounding cannot cross one over itself.
    for part in wp.parts([sh.set_precision(p.simplify(50), 10) for p in parts]):
        for ring in sh.get_rings(part):
            if sh.Polygon(ring).area > LEAST:
                yield np.rint(sh.get_coordinates(ring)[:-1] / 10).astype(int).ravel().tolist()


def main():
    stats = json.loads(gzip.decompress((PAGE / 'campus-stats.bin').read_bytes()))
    banks = json.loads((PAGE / 'locker-banks.json').read_text())
    tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_text()))
    result = {}
    for level in wp.BASES:
        # Centimetres, each corner as the difference from the one before.
        floor = shape(np.reshape(ring, (-1, 2)).cumsum(axis=0) * 10.
                      for ring in stats['open'][stats['storeys'].index(level)])
        lockers = sh.union_all([sh.LineString(np.array([b['a'], b['b']]) * 1000).buffer(LOCKER, cap_style='flat')
                                for b in banks if b['floor'] == level] + list(hall_stands(level)) + openings(level))
        parts = obstacles(drawn(level, tiles[level]), floor, lockers)
        result[level] = sorted(rings_of(parts))
        print(level, len(result[level]), 'rings', sum(map(len, result[level])) // 2, 'corners',
              round(sum(p.area for p in parts) / 1e6), 'm2')
    OUT.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    print(OUT.name, OUT.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
