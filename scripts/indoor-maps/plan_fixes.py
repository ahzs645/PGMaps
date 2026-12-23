"""Walls, doorway floors and railings that the visitor drawing leaves out, from the campus floor plan.

`plan-fixes.json` lists them. Each was found by laying the drawing "UNBC floor plan Basic" over every
floor and looking at what stayed empty between the walls:

- `wall`: a wall that is missing, stops short of the one it meets, or is drawn as two thin faces
  with a gap between them. This includes the narrow gaps between a room and its window wall.
- `floor`: a doorway between two rooms with nothing drawn in it.
- `rail`: a guard rail that stopped at a column which `wall_posts.py` no longer draws.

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


def draw(level, patch, faces):
    fixes = [f for f in json.loads(FIXES.read_text()) if f['floor'] == level]
    base = wp.BASES[level]
    faces = np.concatenate([faces, np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)])
    top = faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == wp.WALL)]
    standing = {}
    for fix in fixes:
        low, high = base + fix['low'], base + fix['top']
        if fix['kind'] == 'rail':
            rail(patch, fix['rings'][0], low)
        elif fix['kind'] == 'floor':
            patch.cap(shape(fix), low + THRESHOLD, wp.WALK)
        else:
            if high not in standing:
                standing[high] = wp.Sheet(wp.sealed(wp.plan(top[top[:, 0, 1] == high])))
            wall = shape(fix)
            patch.cap(wall, high, wp.WALL)
            beside = standing[high].near(wall.bounds, 50).buffer(4)
            patch.side(sh.line_merge(sh.difference(wall.boundary, beside)), low, high, wp.SIDE)
    return len(fixes)
