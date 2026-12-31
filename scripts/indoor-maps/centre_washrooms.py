"""Building 10 internal cubicles in the registered native spaces, in visitor mm.

The model splits these bays from the numbered space at the cubicle door.
Keep the measured partitions and the one public washroom selection. Internal
doors are evidence for the finish only and never become routing connections.
"""
from collections import defaultdict

import numpy as np
import shapely as sh

from room_master import projector
from teaching_lab import HEIGHTS
from vestibules import polygon


# Number of internal openings checked on each west and east sheet.
BANKS = {
    '1': {'10-1005': 4, '10-1006': 1, '10-1588': 1, '10-1602': 4},
    '2': {'10-2094': 4, '10-2092': 1, '10-2602': 4, '10-2604': 1},
    '3': {'10-3076': 4, '10-3078': 1, '10-3606': 4, '10-3608': 1},
    '4': {'10-4078': 4, '10-4076': 1, '10-4594': 4, '10-4596': 1},
}


def washroom_bays(master, level, rooms, drawing_xy):
    lid, _ = HEIGHTS[level]
    native, = [n for n in master['nativeExploreMapping']['levels'] if n['levelId'] == lid]
    align = master['alignment']
    project = projector(align)

    def plan(rings):
        shape = project({'ringsFeet': rings})
        return sh.transform(shape, lambda xy: drawing_xy(xy, align)).buffer(0)

    parents = {r['key']: r['number'] for r in master['records']
               if r['levelId'] == lid and r['name'] == 'Washroom' and r['number'] in BANKS[level]}
    doors = {}
    for d in master['doors']:
        if d['levelId'] != lid or d['state'] != 'unmatched' or len(d['roomKeys']) != 1:
            continue
        name = parents.get(d['roomKeys'][0])
        if name and d.get('footprintFeet'):
            doors[d['nativeElementId']] = name, plan([d['footprintFeet']])

    bays = defaultdict(dict)
    for region in native['regions']:
        if region['roomKeys'] or region['exposedFloorEdgeFeet']:
            continue
        matches = doors.keys() & set(region['nativeDoorIds'])
        if not matches:
            continue
        polygons = sh.get_parts(plan(region['ringsFeet']))
        for key in sorted(matches):
            name, door = doors[key]
            # One native region can also include an isolated pipe chase.
            # Require a full jamb opening against the actual polygon on
            # both sides. A point contact with a neighbouring stall fails.
            for part in polygons:
                if part.buffer(1).intersection(door).area < 300:
                    continue
                if key in bays[name] or polygon(rooms[name][1]).distance(door) > 2:
                    raise ValueError(f'Recheck the cubicle door at {name}.')
                bays[name][key] = part, door
    for name, expected in BANKS[level].items():
        if len(bays[name]) != expected:
            raise ValueError(f'Recheck the internal openings at {name}.')
        room = polygon(rooms[name][1])
        parts = [p for pair in bays[name].values() for p in pair]
        joined = sh.union_all([room, *parts], grid_size=1)
        # The two sides of a jamb are projected independently to integer mm.
        joined = joined.buffer(2, join_style='mitre').buffer(-2, join_style='mitre')
        joined = sh.set_precision(joined, 1).simplify(1)
        if joined.geom_type != 'Polygon' or not 18e6 < joined.area < 23e6:
            raise ValueError(f'Recheck the washroom enclosure at {name}.')
        yield name, joined, sh.difference(joined, room, grid_size=1)
