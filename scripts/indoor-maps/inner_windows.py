"""The windows between rooms, on the floor's cut walls.

The visitor drawing has a plain wall where a window between two rooms is. `room-windows.json` lists them
for the walk through the rooms. `draw` puts a strip of glass on top of the wall for each, between its
posts, in the colour and at the height that the glazed fronts already have. The web map and PGMaps Field
both draw it. The walk leaves that colour out and builds the whole window instead.

`wall_posts.py` calls `draw` for its `posts` patch.
"""
import json

import numpy as np
import shapely as sh

import wall_posts as wp
from floor_tiles import PAGE

WINDOWS = PAGE / 'room-windows.json'
GLASS = 0x557e8c  # the top of a glazed front, 12 mm over the cut, as in `floor_details.py`
OVER = 12
WIDE, POST = 80, 60
ASIDE = 150  # how far a window can stand from the middle of its wall
CUT = 0.6  # metres: a window that starts higher is over the cut


def shown(level):
    """Both ends in millimetres, and how far along its posts stand, of each window that the cut goes through."""
    data = json.loads(WINDOWS.read_text())
    for x0, z0, x1, z1, style, *posts in data['floors'].get(level, []):
        look = data['styles'][style]
        if look['low'] < CUT and ('frame' in look or look.get('glazed')):
            yield np.array([x0, z0]) * 1000, np.array([x1, z1]) * 1000, [p * 1000 for p in posts]


def panes(a, b, posts):
    """The strips of glass between the posts of a window, and between its ends."""
    run = np.linalg.norm(b - a)
    way = (b - a) / run
    ends = [0, *sorted(posts), run]
    return [sh.LineString([a + way * (s + POST / 2), a + way * (t - POST / 2)]).buffer(WIDE / 2, cap_style='flat')
            for s, t in zip(ends, ends[1:]) if t - s > 2 * POST]


def onto(walls, strips, across):
    """The strips on the wall under them. The plan has some along a face of it, or a hand's breadth beside it."""
    best = sh.Polygon()
    for step in sorted(range(-ASIDE, ASIDE + 1, 10), key=abs):
        moved = sh.transform(strips, lambda p, step=step: p + across * step)
        part = wp.both(moved, walls)
        if part.area > best.area + .01 * strips.area:
            best = part
    return best


def draw(level, patch, hidden, faces):
    """Returns the windows that found no wall to stand on."""
    drawn = np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)
    every = np.concatenate([np.delete(faces, list(hidden), axis=0), drawn])
    top = every[(np.ptp(every[:, :, 1], axis=1) == 0) & (every[:, 0, 3] == wp.WALL)]
    walls = {int(y): wp.Sheet(wp.sealed(wp.plan(top[top[:, 0, 1] == y]))) for y in np.unique(top[:, 0, 1])}
    bare = []
    for a, b, posts in shown(level):
        strips = sh.MultiPolygon(panes(a, b, posts))
        way = (b - a) / np.linalg.norm(b - a)
        found = {y: onto(sheet.near(strips.bounds, 2 * ASIDE), strips, np.array([-way[1], way[0]]))
                 for y, sheet in walls.items()}
        # The undersides of the walls have the colour of their tops.
        most = max(part.area for part in found.values())
        y = max(y for y, part in found.items() if part.area >= .9 * most)
        glass = wp.whole(found[y])
        if glass.area < .3 * strips.area:
            bare.append((a.tolist(), b.tolist()))
            continue
        patch.cap(glass, y + OVER, GLASS)
    return bare
