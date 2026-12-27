"""The outdoor stairs on Floor 1 end where its walls do.

The visitor draws each of them whole, up to Floor 2, as one solid block. On an open floor the walls, the
exterior and everything outside stop at one height, and the blocks stood over the rooms behind them.
`cut` keeps the steps under that height as they are and ends the rest in one level face. Nothing of it
stays over a room or a hall. `round_room.py` does the same for the round stairs over 07-239. The stairs
themselves are whole on Floor 2 and outside. `wall_posts.py` calls `draw` for its `posts` patch.
"""
import numpy as np
import shapely as sh

import wall_posts as wp

TREADS = (0xbdd5c9, 0xc8ded2)
STEPS = (*TREADS, 0xa8bbb1, 0x9fb3a9)
RISER, SECTION = 0xa8bbb1, 0xc9cac5  # the front of a step, and where the stairs are cut

# Round each stair, clear of the ones inside, in metres.
AREAS = (
    # From the Agora court up beside the Cashier.
    ((7.9, 44.8), (13.3, 43.2), (15, 48.7), (9.5, 50.3)),
    # Up to the Library.
    ((48.4, 26.2), (50.65, 25.9), (50.9, 24.4), (55.9, 25.8), (57.8, 26.3), (58.7, 23), (65.5, 24.9), (63.3, 32.8),
     (50.6, 29.2), (48.9, 29.7), (48.1, 28.3)),
)


def lines(shape):
    found = sh.get_parts(sh.line_merge(shape) if shape.geom_type == 'MultiLineString' else shape)
    return sh.MultiLineString([l for l in found if l.geom_type == 'LineString' and l.length > 2])


def cut(patch, hidden, faces, near, area, open_to, walls):
    """Swap the steps that are `near`, a row of yes and no for the faces, and draw what is in `area`.

    They stop at `open_to`, and the level face also at the `walls`, which are as high.
    """
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    steps = near & np.isin(faces[:, 0, 3], STEPS) & (faces[:, :, 1].max(axis=1) > 30)
    hidden.update(np.flatnonzero(steps).tolist())
    tops = {int(h): wp.both(wp.sealed(wp.plan(faces[steps & flat & (faces[:, 0, 1] == h)])), area)
            for h in np.unique(faces[steps & flat, 0, 1])}
    levels = [h for h in sorted(tops) if h < wp.CUT and not tops[h].is_empty]
    # Everything at or above a level, so each step shows once and has one riser.
    solid = wp.union([top for h, top in tops.items() if h >= wp.CUT])
    above = {wp.CUT: solid}
    for h in reversed(levels):
        above[h] = solid = wp.union([solid, tops[h]])
    levels.append(wp.CUT)
    left = {h: wp.less(above[h], open_to) for h in levels}
    edge = open_to.boundary.buffer(3)
    shades = {h: TREADS[i % 2] for i, h in enumerate(levels)}
    for below, h, higher in zip([0, *levels], levels, [*levels[1:], None]):
        if higher:
            patch.cap(wp.less(left[h], left[higher]), h, shades[h])
        else:
            patch.cap(wp.whole(wp.less(left[h], walls)), h, SECTION)
        patch.side(lines(left[h].boundary.difference(edge)), below, h, RISER)


def draw(level, patch, hidden, faces):
    if level != '1':
        return
    flat = np.ptp(faces[:, :, 1], axis=1) == 0
    height, colour = faces[:, 0, 1], faces[:, 0, 3]
    middle = faces[:, :, [0, 2]].mean(axis=1).T
    for ring in AREAS:
        area = sh.Polygon(np.multiply(ring, 1000))
        beside = flat & sh.contains_xy(area.buffer(3000), *middle)
        inside = beside & ~np.isin(colour, (*STEPS, wp.PLATE, wp.WALL)) & (height > 0) & (height <= wp.CUT)
        walls = wp.sealed(wp.plan(faces[beside & (colour == wp.WALL) & (height == wp.CUT)]))
        cut(patch, hidden, faces, sh.contains_xy(area, *middle), area, wp.sealed(wp.plan(faces[inside])), walls)
