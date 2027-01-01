"""Walls, doorway floors and railings that the visitor drawing leaves out, from the campus floor plan.

`plan-fixes.json` lists them. Each was found by laying the drawing "UNBC floor plan Basic" over every
floor and looking at what stayed empty between the walls:

- `wall`: a wall that is missing, stops short of the one it meets, or is drawn as two thin faces
  with a gap between them. This includes the narrow gaps between a room and its window wall.
- `floor`: a doorway between two rooms with nothing drawn in it.
  `tint` gives it another colour than a walkway, for a room nobody walks through.
- `door`: a doorway that has no mark. `rings` is the strip between its jambs.
- `face`: the upright side under a floor or wall that lies above the next one, drawn along the line in
  `rings`. Without it the map showed through between the two levels.
- `rail`: a guard rail that stopped at a column which `wall_posts.py` no longer draws.
- `gone`: a wall the plan doesn't have, most often one drawn across a doorway. `tint` is the colour of
  the room on both sides, if it is one room; otherwise the floor is drawn there.
- `screen`: a glazed screen that the drawing has as a solid wall or a guard rail. `rings` is the strip
  it stands on, which loses that wall and rail. `glass` and `posts` are the panes and what holds them.
- `open`: a floor that the drawing has over a stair which is open to it. The floor in `rings` goes, and the walk then
  shows the storey under it. What the map shows there is a part of that stair's hall in `indoor-halls.json`.

Millimetres, heights above the floor's own zero. `wall_posts.py` calls `draw` for its `posts` patch.
"""
import json

import numpy as np
import shapely as sh

import wall_posts as wp
from floor_tiles import HERE

FIXES = HERE / 'plan-fixes.json'
THRESHOLD = 27  # just above the white slab, level with the walkways round it
BAR, POST = 0x305465, 0x517485
SPACING = 250
JAMB = 0x84abcb  # the side of a passage's door mark, as in `door_display.py`
GLASS = 0x83b9eb  # as between the mullions of the Building 10 bridge (`facade_details.py`)


def shape(fix):
    outer, *holes = [np.reshape(ring, (-1, 2)) for ring in fix['rings']]
    return sh.Polygon(outer, holes)


def rail(patch, ends, slab):
    """A 50 mm bar on thin posts, as the visitor draws the guard on either side of the break."""
    a, b = np.array(ends[:2], float), np.array(ends[2:], float)
    bar = sh.set_precision(sh.LineString([a, b]).buffer(25, cap_style='flat'), 1)
    patch.cap(bar, slab + 1100, BAR)
    patch.side(bar.boundary, slab + 1050, slab + 1100, BAR)
    count = max(2, round(np.linalg.norm(b - a) / SPACING) + 1)
    for x, z in np.rint(np.linspace(a, b, count)):
        patch.side(sh.box(x - 12, z - 12, x + 12, z + 12).boundary, slab, slab + 1050, POST)


def unrail(patch, hidden, faces, strip, slab):
    """Take away the guard rail over a strip of floor: a screen to the ceiling stands there."""
    strip = strip.buffer(60, join_style='mitre')

    def inside(some):
        return (np.isin(some[:, 0, 3], (BAR, POST)) & (some[:, :, 1].min(axis=1) >= slab)
                & (some[:, :, 1].max(axis=1) <= slab + 1100)
                & sh.contains_properly(strip, sh.multipoints(some[:, :, [0, 2]].astype(float))))

    hidden.update(np.flatnonzero(inside(faces)).tolist())
    drawn = np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)
    patch.indices = np.reshape(patch.indices, (-1, 3))[~inside(drawn)].ravel().tolist()


def clear(level, patch, hidden, faces, fixes):
    """Take away the walls inside the `gone` shapes, close the ends they leave and draw what is there instead."""
    base = wp.BASES[level]
    for fix in fixes:
        low, high = base + fix['low'], base + fix['top']
        gone = shape(fix)
        drawn = np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)
        every = np.concatenate([faces, drawn])
        kept = np.ones(len(every), bool)
        kept[list(hidden)] = False
        colours = (wp.WALL, wp.SIDE, *(wp.shades(fix['tint']) if 'tint' in fix else ()))  # the room's own sides too
        near = np.flatnonzero(kept & np.isin(every[:, 0, 3], colours) & (every[:, :, 1].min(axis=1) >= low)
                              & (every[:, :, 1].max(axis=1) <= high))
        lines = sh.linestrings(every[near][:, :, [0, 2]].astype(float))
        near = near[sh.intersects(lines, gone.buffer(20))]
        flat = np.ptp(every[near][:, :, 1], axis=1) == 0
        tops = near[flat]
        tops = tops[sh.area(sh.intersection(sh.polygons(every[tops][:, :, [0, 2]].astype(float)), gone)) > 1]
        out = set(tops.tolist())
        rest = wp.less(wp.plan(every[tops]), gone)
        # Leave no slivers of it beside the rooms.
        rest = [p for p in wp.parts(rest) if not p.buffer(-15).is_empty]
        sides = [(p.boundary.intersection(gone.buffer(3)), low, high, wp.SIDE) for p in rest]
        for i in near[~flat]:
            face = every[i].astype(float)
            ends = np.unique(face[:, [0, 2]], axis=0)
            if len(ends) != 2:
                continue
            line = sh.LineString(ends)
            if line.intersection(gone.buffer(12)).length < min(30, line.length * .5):
                continue
            out.add(int(i))
            left = line.difference(gone.buffer(3))
            # Each upright is two triangles. Redraw what stays once, with the half that has two low corners.
            if (face[:, 1] == face[:, 1].min()).sum() == 2:
                sides.append((left, int(face[:, 1].min()), int(face[:, 1].max()), wp.SIDE if face[0, 3] == wp.WALL else int(face[0, 3])))
        hidden.update(i for i in out if i < len(faces))
        dropped = {i - len(faces) for i in out if i >= len(faces)}
        patch.indices = [v for i in range(len(patch.indices) // 3) if i not in dropped for v in patch.indices[3 * i:3 * i + 3]]
        patch.cap(wp.union(rest), high, wp.WALL)
        for line, foot, head, colour in sides:
            patch.side(sh.line_merge(line) if line.geom_type == 'MultiLineString' else line, foot, head, colour)
        if 'tint' in fix:
            patch.cap(gone, low + fix['raised'], fix['tint'])
        else:
            patch.cap(gone, low + THRESHOLD, wp.WALK)


def opened(patch, hidden, faces, hole, slab):
    """Take away the floor within an opening: the slab and its thin tops, but not the walls' undersides."""
    drawn = np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)
    every = np.concatenate([faces, drawn])
    kept = np.ones(len(every), bool)
    kept[list(hidden)] = False
    height = every[:, 0, 1]
    flat = np.flatnonzero(kept & (np.ptp(every[:, :, 1], axis=1) == 0) & (height >= slab) & (height <= slab + THRESHOLD)
                          & (every[:, 0, 3] != wp.WALL))
    met = flat[sh.area(sh.intersection(sh.polygons(every[flat][:, :, [0, 2]].astype(float)), hole)) > 1]
    hidden.update(int(i) for i in met if i < len(faces))
    dropped = {int(i) - len(faces) for i in met if i >= len(faces)}
    patch.indices = [v for i in range(len(patch.indices) // 3) if i not in dropped for v in patch.indices[3 * i:3 * i + 3]]
    for y, colour in {(int(f[0, 1]), int(f[0, 3])) for f in every[met]}:
        same = met[(height[met] == y) & (every[met][:, 0, 3] == colour)]
        patch.cap(wp.less(wp.plan(every[same]), hole), y, colour)


def draw(level, patch, hidden, faces):
    fixes = [f for f in json.loads(FIXES.read_text()) if f['floor'] == level]
    base = wp.BASES[level]
    screens = [f for f in fixes if f['kind'] == 'screen']
    for fix in screens:
        unrail(patch, hidden, faces, shape(fix), base + fix['low'])
    clear(level, patch, hidden, faces, [f for f in fixes if f['kind'] in ('gone', 'screen')])
    for fix in screens:
        for part, top, side in (('glass', GLASS, GLASS), ('posts', wp.WALL, wp.SIDE)):
            for ring in fix[part]:
                stand = sh.Polygon(np.reshape(ring, (-1, 2)))
                patch.cap(stand, base + fix['top'], top)
                patch.side(stand.boundary, base + fix['low'], base + fix['top'], side)
    for fix in fixes:
        if fix['kind'] == 'open':
            opened(patch, hidden, faces, shape(fix), base + fix['low'])
    fixes = [f for f in fixes if f['kind'] not in ('gone', 'screen', 'open')]
    faces = np.concatenate([np.delete(faces, list(hidden), axis=0), np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)])
    top = faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == wp.WALL)]
    standing = {}
    for fix in fixes:
        low, high = base + fix['low'], base + fix['top']
        if fix['kind'] == 'rail':
            rail(patch, fix['rings'][0], low)
        elif fix['kind'] == 'floor':
            patch.cap(shape(fix), low + THRESHOLD, fix.get('tint', wp.WALK))
        elif fix['kind'] == 'door':
            patch.cap(shape(fix), high, wp.SILL)
            patch.side(shape(fix).boundary, low, high, JAMB)
        elif fix['kind'] == 'face':
            patch.side(sh.LineString(np.reshape(fix['rings'][0], (-1, 2))), low, high, fix.get('tint', wp.SIDE))
        else:
            if high not in standing:
                standing[high] = wp.Sheet(wp.sealed(wp.plan(top[top[:, 0, 1] == high])))
            wall = shape(fix)
            patch.cap(wall, high, wp.WALL)
            beside = standing[high].near(wall.bounds, 50).buffer(4)
            patch.side(sh.line_merge(sh.difference(wall.boundary, beside)), low, high, wp.SIDE)
    return len(fixes)
