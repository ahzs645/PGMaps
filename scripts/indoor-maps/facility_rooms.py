"""Web-only room surfaces and missing display strokes on the visitor CAD grid.

The reviewed floor atlas shows partitions which the solid-wall export misses
(single lines, glass, and short returns). End the display walls at each jamb.
Door thresholds close a polygon for picking only. No graph edges are inferred.
"""
import json
from hashlib import sha256

import numpy as np
import shapely as sh


# Local decimetres, measured on the combined EFL sheet and its Level 2 inset.
# Rectangles use opposite corners. Door lines use the two ends of the opening.
OFFICE = [
    (-44, -168, -43, -166), (-10, -145, -9, -138), (-10, -139, -3, -138), (-3, -110, -2, -108),
    (-3, -107, -2, -106), (13, -103, 15, -99),
]
OFFICE_DOORS = [(-2, -119, -2, -110), (-2, -106, -2, -97), (15, -112, 15, -103), (15, -99, 15, -89)]
WALLS = {
    '11-2': OFFICE + [
        (13, -136, 15, -133),
        (13, -89, 15, -69), (-11, -88, 3, -87), (-3, -97, -2, -88), (12, -88, 15, -87),
        (4, -76, 5, -69), (4, -76, 13, -75), (5, -69, 13, -68),
        (-3, -149, 3, -148), (-3, -148, -2, -138), (12, -149, 13, -148),
    ],
    '11-1': OFFICE + [
        # Lobby and office door returns
        (-8, -168, 1, -166), (10, -168, 15, -166), (-10, -145, 1, -144),
        (10, -145, 13, -144), (-8, -166, -7, -155), (13, -134, 15, -133),
        # Greenhouse perimeter, four bays and the service aisle
        (-145, -131, -144, 206), (-144, -131, -45, -130),
        (-144, 205, -63, 206), (-54, 205, -43, 206),
        *[(-144, z, -69, z + 1) for z in (-52, 26, 104)],
        *[(-70, a, -69, b) for a, b in [(-130, 10), (25, 28), (44, 128), (143, 205)]],
        (-45, -49, -43, 28), (-45, 43, -43, 89),
        (-45, -69, -43, -61), (-45, 89, -41, 91), (-45, 100, -43, 169),
        (-45, 178, -43, 205),
        # Foyer, service rooms and the two rooms off the loading bay
        (-1, -51, 1, -49), (1, -51, 2, -42), (1, -44, 21, -43),
        (21, -51, 22, -40), (20, -31, 21, -25), (21, -25, 25, -24), (34, -25, 36, -24),
        (35, -51, 37, -49), (46, -51, 57, -49), (78, -51, 79, -49),
        (1, 89, 13, 90), (28, 89, 38, 90), (35, 89, 36, 90),
        (0, 159, 1, 160),
        (1, 159, 2, 161), (1, 170, 2, 172), (27, 171, 38, 172), (47, 171, 49, 172),
    ],
}
DOORS = {
    '11-2': OFFICE_DOORS[:2],
    '11-1': OFFICE_DOORS + [(1, -167, 10, -167), (-8, -154, -8, -145), (3, -50, 19, -50)],
}


def free_space(plan):
    level = plan['id']
    walls = [v for a, b, c, d in WALLS.get(level, ()) for v in (a, b, c, b, c, d, a, d)]
    doors = [v for line in DOORS.get(level, ()) for v in line]
    solids = sh.polygons(np.reshape(plan['walls'] + walls, (-1, 4, 2)) * 100)
    gaps = sh.linestrings(np.reshape(plan['doors'] + doors, (-1, 2, 2)) * 100)
    plate = sh.union_all(sh.polygons(np.reshape(plan['fill'], (-1, 3, 2)) * 100))
    steps = sh.polygons(np.reshape(plan['stairs'], (-1, 3, 2)) * 100)
    # Open shared thresholds on the plan split picking only, with no
    # invented wall or door across the aisle or the loading area.
    cuts = [sh.box(-4100, 10100, 100, 10101), sh.box(-1700, 15950, 100, 15951),
            sh.box(100, -5000, 2100, -4999)] if level == '11-1' else []
    barriers = sh.union_all([*solids, *steps, *sh.buffer(gaps, 95), *cuts])
    # Close small grid seams during polygonization. Keep all real openings
    # and treads out of the tops when expanding back up to the wall.
    free = plate.difference(barriers.buffer(75, join_style='mitre'))
    parts = [p.buffer(65, join_style='mitre').intersection(plate) for p in sh.get_parts(free)
             if p.area > 500000]
    return walls, doors, parts


def room_cells(plan):
    level = plan['id']
    walls, doors, parts = free_space(plan)
    cells = []
    used = []

    def add(x, z, use='other', number=None, clip=None):
        point = sh.Point(x * 1000, z * 1000)
        # Each interior witness on the checked plan must belong to exactly
        # one bounded piece. Stops on the public graph stay at the doors.
        area, = [piece for part in parts for piece in sh.get_parts(part) if piece.contains(point)]
        if clip:
            box = sh.box(*(v * 1000 for v in clip))
            area, = [p for p in sh.get_parts(area.intersection(box)) if p.contains(point)]
        area = sh.set_precision(area.simplify(12), 1)
        if (not area.is_valid or area.geom_type != 'Polygon' or not area.contains(point)
                or any(area.intersection(previous).area > 0 for previous in used)):
            raise ValueError(f'{level}: recheck room at {x}, {z}')
        used.append(area)
        rings = [np.asarray(r.coords[:-1], dtype=int) for r in sh.get_rings(area)]
        index = {tuple(p): i for i, p in enumerate(np.concatenate(rings))}
        triangles = sh.get_parts(sh.constrained_delaunay_triangles(area))
        if abs(sh.area(triangles).sum() - area.area) > 1:
            raise ValueError(f'{level}: incomplete room surface')
        faces = [index[p] for t in triangles for p in t.exterior.coords[:-1]]
        cell = dict(at=[x, z], use=use, rings=[r.ravel().tolist() for r in rings], faces=faces)
        if number:
            cell['number'] = number
        cells.append(cell)

    if level == '11-1':
        # Do not name private rooms. The foyer, open recess beside it,
        # greenhouse aisle, lobby, stairs and access passages stay open.
        for z in (-9, -1, 6.5, 15.5):
            add(-10.7, z, 'lab')
        for p in [(3.5, -15), (3.5, -11.7), (3.5, -8.5), (-2, -9), (-2, -12.6),
                  (-2, -3.7), (1.1, -4.6), (1.1, -3.3), (6.6, -3.7), (6.5, -.3),
                  (-2, 12), (-2, 15), (-2, 18), (1.5, 18), (3.8, 18), (6, 13)]:
            add(*p)
        add(-.5, 3, 'lab')
        add(6.5, 5, 'lab')
        add(4.5, -3.7, 'washroom', '11-110')
    elif level == '11-2':
        for number, x, z in [('11-202', 3.5, -15), ('11-203', 3.5, -11.7), ('11-204', 3.5, -8.5),
                             ('11-206', -2.6, -9), ('11-207', -2.3, -12.6)]:
            add(x, z, 'office', number)
        add(0, -7.8, 'washroom', '11-205')
    elif level == '14-1':
        # The CAD includes open connections to the centre spine. Stop
        # at the hall jambs, leaving the through corridor at floor height.
        add(26, 7, 'other', '14-102', (10.3, -24, 45, 37.2))
        add(-39, 7, 'other', '14-104', (-70, -24, -6, 37.2))
        add(5.5, 38.8, 'walkway', '14-142')
    elif level == '14-2':
        # The courts share a viewing aisle. Do not close it with a wall.
        add(-2.7, 6, 'other', '14-268', (-6.1, 1.5, .3, 11.4))
        add(3.8, 6, 'other', '14-270', (.5, 1.5, 6.9, 11.4))
    elif level == '14-3':
        # The track is continuous, with multiple public points on it.
        add(5, 39.7, 'walkway', '14-302')
    return dict(walls=walls, doors=doors, cells=cells)


def facility_outlines(page):
    source = (page / 'facility-floors.json').read_bytes()
    if sha256(source).hexdigest() != json.loads((page / 'floor-placement.json').read_text())['facilityFloors']:
        raise ValueError('Recheck the facility rooms against the revised plans.')
    return {plan['id']: room_cells(plan) for plan in json.loads(source)['floors']}


if __name__ == '__main__':
    from floor_tiles import PAGE
    (PAGE / 'facility-cells.json').write_text(json.dumps(facility_outlines(PAGE), separators=(',', ':')) + '\n')
