"""Rooms the visitor drawing numbers but leaves as bare floor, such as the Thirsty Moose Pub.

The drawing fills most rooms, and `floor_details.py` raises each filled outline. A walled space with
a number and no fill was left as white floor, with nothing to select or colour. `draw` fills the
reviewed ones below in the `posts` patch of `wall_posts.py`, which calls it. The outline is the bare
floor itself, up to its walls and doorways. Corridors and open halls keep their flat floor.
"""
import json

import numpy as np
import shapely as sh

import wall_posts as wp
from floor_tiles import PAGE

TOP = 600  # above the slab, as every other room
TINT = 25
DINING, SUITE, OTHER = 0xf7cea0, 0xdcd7ed, 0xf1f2f4
OFFICE, RESEARCH, STUDY = 0xc9b9ed, 0xbba9e6, 0xa1d9bf
DOORWAY = 1120  # a wider gap joins two spaces into one
# Numbers that share a space share its surface. The area in square metres guards the outline.
ROOMS = {
    '1': [(('07-228',), DINING, 33),  # Good Earth Coffeehouse
          (('07-406',), OTHER, 4),  # a wall in the floor plan parts these two
          (('07-407',), OTHER, 5),
          (('04-108',), RESEARCH, 10),
          (('04-108B',), RESEARCH, 46),
          (('04-110',), OTHER, 50),
          (('04-111',), OTHER, 5),
          (('04-112',), OTHER, 5),
          (('10-1026',), OTHER, 18)],
    '2': [(('06-254', '06-260'), DINING, 190),  # the pub, from its hall to its entrance
          (('06-262', '06-270', '06-274'), OTHER, 97),
          (('06-272',), OTHER, 14),
          (('06-280',), OTHER, 6),
          (('03-1050', '03-1051'), SUITE, 104),
          (('10-2036',), OFFICE, 10),
          (('05-219',), STUDY, 10),
          (('08-263',), OTHER, 6)],
    '3': [(('06-378',), OTHER, 11)],
    '4': [(('03-3030',), OTHER, 5)],
}
# Rooms that neither the visitor nor the model numbers. The campus floor plan does: x, height, z.
PLAN = {
    '04-108': (-25456, 2025, -22025), '04-110': (-18612, 2025, -17333), '04-111': (-29736, 2025, -20304),
    '04-112': (-31068, 2025, -21689), '10-1026': (-19676, 2025, -179668), '10-2036': (-19718, 25, -177327),
    '05-219': (38504, 25, -11391), '08-263': (-12339, 25, -111409), '03-3030': (59156, 25, 126714),
}


def outline(faces, slab, points, reach=30000):
    """The bare floor round the numbers, cut at the doorways."""
    x, z = np.mean(points, axis=0)
    centre = faces[:, :, [0, 2]].mean(axis=1)
    height, colour = faces[:, 0, 1], faces[:, 0, 3]
    near = (np.ptp(faces[:, :, 1], axis=1) == 0) & (np.abs(centre - (x, z)) < reach).all(axis=1)
    low = near & (height >= slab) & (height <= slab + 60)
    bare = low & (colour == wp.PLATE)
    # The bare plate also lies under the walkways, the stairs and the raised rooms.
    taken = near & (height >= slab) & (height <= slab + wp.CUT + 5) & ~np.isin(colour, (wp.PLATE, wp.SILL, wp.DOOR))
    free = wp.less(wp.sealed(wp.plan(faces[bare])), wp.plan(faces[taken]))
    cores = wp.parts(free.buffer(-DOORWAY / 2, join_style='mitre'), 1e4)
    marks = sh.points(points)
    core = min(cores, key=lambda p: p.distance(marks[0]))
    if max(sh.distance(core, marks)) > 1500:
        raise ValueError('These numbers are not in one space.')
    room = wp.both(core.buffer(DOORWAY / 2 + 2, join_style='mitre'), free)
    room = max(wp.parts(room), key=lambda p: p.area)
    # Drop slivers beside a wall, then keep whole millimetres.
    room = room.buffer(-15, join_style='mitre').buffer(15, join_style='mitre')
    room = sh.set_precision(max(wp.parts(room), key=lambda p: p.area).simplify(3), 1)
    return room, wp.plan(faces[near & (colour == wp.WALL) & (height == slab + wp.CUT)])


def draw(level, patch, hidden, faces):
    """Raise each room and return `{number: [height, rings]}` for selecting it."""
    if level not in ROOMS:
        return {}
    numbers = {n: (x, y, z) for floor, n, x, y, z, *_ in
               json.loads((PAGE / 'model-numbers.json').read_bytes())['numbers'] if floor == level}
    numbers.update((n, at) for n, at in PLAN.items() if n not in numbers)
    kept = np.ones(len(faces), bool)
    kept[list(hidden)] = False
    drawn = np.array(list(patch.points))[patch.indices].reshape(-1, 3, 4)
    now = np.concatenate([faces[kept], drawn])
    added = {}
    for names, tint, area in ROOMS[level]:
        heights = {numbers[n][1] for n in names}
        if len(heights) != 1:
            raise ValueError(f'{names} are on different slabs.')
        above = heights.pop() - TINT
        slab = wp.BASES[level] + above
        room, walls = outline(now, slab, [(numbers[n][0], numbers[n][2]) for n in names])
        if abs(room.area / 1e6 - area) > max(1, .03 * area):
            raise ValueError(f'Recheck the outline of {names}: {room.area / 1e6:.1f} m2, not {area}.')
        patch.cap(room, slab + TOP, tint)
        patch.side(sh.line_merge(sh.difference(room.boundary, walls.buffer(3))), slab, slab + TOP, wp.shade(tint))
        rings = [[round(v) for v in sh.get_coordinates(r)[:-1].ravel()] for r in sh.get_rings(room)]
        for name in names:
            added[name] = [above + TOP, rings]
    return added
