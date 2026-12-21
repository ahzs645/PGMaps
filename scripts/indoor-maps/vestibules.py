"""Alternate vestibule surfaces for the display. The visitor graph stays intact."""
import re

import numpy as np
import shapely as sh

from corridor_finishes import facing_strips, threshold_faces


# A neighbouring door by itself is insufficient (e.g. the projection booth
# off 09-235-2). Only group an entrance with its identified destination.
DESTINATIONS = {
    '09-235-1': '09-235', '09-235-2': '09-235',
    '09-200-1': '09-200', '09-200-2': '09-200',
    # Both openings lead from Student Commons to the same lab. The 290
    # prefix is a drawing tag, not an independent 09-290 destination.
    '09-290-1': '09-292', '09-292-1': '09-292', '07-237': '07-238', '07-211': '07-212',
}


# The destination at the far side of each measured threshold is itself
# at walking height. Keep stair approaches and the lobby flat when grouped.
PASSAGES = {'04-102': '04-113', '04-245': '04-244', '06-201': '06-202'}


def polygon(rings):
    outer, *holes = [np.reshape(r, (-1, 2)) for r in rings]
    return sh.Polygon(outer, holes)


def entrances(master, rooms):
    names = {r['number'] for r in master['records'] if re.search(r'vest?ibule', r.get('name') or '', re.I)}
    return {name: (y, polygon(rings)) for name, (y, rings, *_) in rooms.items()
            if name in names and y % 100 == 25}


def shared_door(faces, doors, rooms, name, parent, y, shape, rise):
    h, rings = rooms[parent][:2]
    other = polygon(rings)
    plates = faces[doors[faces[doors[:, 2], 0, 1] == y, 2:4]][:, :, :, [0, 2]]
    boxes = sh.convex_hull(sh.multipoints(plates.reshape(-1, 6, 2)))
    shared = boxes[sh.dwithin(boxes, shape, 5) & sh.dwithin(boxes, other, 5)]
    if h != y + rise or len(shared) != 1:
        raise ValueError(f'Recheck the door between {name} and {parent}.')
    return other, shared[0]


def verify_connections(master, entries):
    keys = {r['key']: r['number'] for r in master['records']}
    pairs = {frozenset(keys[k] for k in door['roomKeys']) for door in master['doors']
             if door['state'] == 'connected'}
    for name, parent in {**PASSAGES, **DESTINATIONS}.items():
        if name in entries and frozenset((name, parent)) not in pairs:
            raise ValueError(f'Recheck the native connection from {name} to {parent}.')


def joined_shape(faces, doors, rooms, name, y, shape):
    parent = DESTINATIONS[name]
    other, threshold = shared_door(faces, doors, rooms, name, parent, y, shape, 575)
    # The 07 lecture theatres have 300 mm partitions with 25 mm reveals. Extend the whole
    # common edge, including both jambs, to avoid leaving an internal seam.
    bridge = sh.union_all(facing_strips(shape, other, 355), grid_size=1)
    joined = sh.difference(sh.union(shape, bridge, grid_size=1), other, grid_size=1)
    if (joined.geom_type != 'Polygon' or not joined.is_valid or joined.distance(other) > 2
            or not joined.buffer(4).covers(threshold) or not 0 < joined.area - shape.area < 1000000):
        raise ValueError(f'Recheck the shared divider between {name} and {parent}.')
    # The mm overlay can leave a hairline triangle at a jamb. Preserve
    # pre-existing holes and reject anything larger than rounding noise.
    if not shape.interiors and joined.interiors:
        if any(sh.Polygon(ring).area > 100 for ring in joined.interiors):
            raise ValueError(f'Unexpected opening between {name} and {parent}.')
        joined = sh.Polygon(joined.exterior)
    return joined
