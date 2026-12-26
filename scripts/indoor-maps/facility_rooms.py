"""Room surfaces and missing display strokes on the visitor CAD grid.

The reviewed floor atlas shows partitions which the solid-wall export misses
(single lines, glass, and short returns). End the display walls at each jamb.
Door thresholds close a polygon for picking only. No graph edges are inferred.
"""
import json
from hashlib import sha256

import numpy as np
import shapely as sh
from sport_markings import sport_markings
from sport_stairs import EXTERIOR_DOORS, STAIR_WALLS
from facility_stairs import stair_details, stair_walls


# Local decimetres, measured on the combined EFL sheet and its Level 2 inset.
# Rectangles use opposite corners. Door lines use the two ends of the opening.
OFFICE = [
    (-44, -168, -43, -166), (-10, -145, -9, -138), (-10, -139, -3, -138), (-3, -110, -2, -108),
    (-3, -107, -2, -106), (13, -103, 15, -99),
]
OFFICE_DOORS = [(-2, -119, -2, -110), (-2, -106, -2, -97), (15, -112, 15, -103), (15, -99, 15, -89)]
# The hall posts leave matching 500 mm breaks in the wall strokes and
# floor paint. Only continue these reviewed runs, never bridge a door.
FIELD_POSTS = (-671, -589, -507, -425, -344, -262, -180)
GYM_POSTS = (182, 264, 346, 428)
WALLS = {
    '14-1': STAIR_WALLS + [
        # Gym end wall, including the narrow returns between door pairs.
        *[(442, z, 445, z + 5) for z in (-162, -86, 67, 143, 219, 295)],
        (445, -49, 447, -48), (445, -31, 447, -29), (442, -12, 447, -2),
        (445, 15, 447, 17), (442, 34, 447, 42), (442, 42, 445, 43),
        (442, 53, 445, 54), (445, 54, 446, 69),
        # Field house end, on either side of the stair bay.
        *[(-693, lo, -691, hi) for lo, hi in [
            (-110, -109), (-92, -91), (-10, -5), (17, 18), (35, 43),
            (53, 54), (67, 72), (97, 103), (121, 122), (138, 148),
            (163, 204), (229, 230), (247, 248), (295, 300),
        ]],
        *[(x, 370, x + 5, 373) for x in FIELD_POSTS + GYM_POSTS],
        *[(x, -235, x + 5, -233) for x in FIELD_POSTS + GYM_POSTS],
        (433, 370, 445, 373), (433, -235, 445, -233), (-98, 371, -93, 373),
    ],
    '14-3': [
        *[(x, 371, x + 5, 373) for x in (-671, -589, 346, 428)],
        (3, 422, 5, 423),  # continuous outer return behind the lobby stair
    ],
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
    '14-1': EXTERIOR_DOORS,
    # Each side of the entrance vestibule has two pairs of leaves.
    # Add the pair on the check-in path beside the one already exported.
    '14-2': [(-154, 644, -149, 627), (-121, 653, -116, 636)],
    '11-2': OFFICE_DOORS[:2],
    '11-1': OFFICE_DOORS + [(1, -167, 10, -167), (-8, -154, -8, -145), (3, -50, 19, -50)],
}

# Partial cutouts in the CAD floor mesh at the same posts. Continue the
# room finish up to the wall's inside edge before cutting out solids, door
# thresholds and steps. Retain the remaining perimeter and all open aisles.
POST_FILLS = {
    '14-1': [
        *[(x, 364, x + 5, 370) for x in FIELD_POSTS + GYM_POSTS],
        *[(x, -233, x + 5, -223) for x in FIELD_POSTS + GYM_POSTS],
        *[(433, z, 442, z + 5) for z in (-162, -86, -10, 67, 143, 219, 295)],
        *[(-691, z, -681, z + 5) for z in (-10, 67, 143, 295)],
        (-98, 364, -93, 371),
    ],
    '14-3': [(x, 361, x + 5, 371) for x in (-671, -589, 346, 428)],
    '11-1': [(-43, z, -39, z + 3) for z in (8, 81)] + [(94, z, 96, z + 3) for z in (8, 81)],
}

# The exported floor faces stop short at some open thresholds and aisle
# joins. These masks in plan decimetres limit the repair to checked gaps.
# They never participate in room polygonization or authorize a connection.
PASSAGES = {
    '14-1': [
        (16, 371, 35, 378), (14, 338, 31, 340),  # lift lobby and cross aisle
        (-90, 371, -74, 374),  # west stair
        (-42, 352, -41, 369), (94, 189, 96, 206),  # field house and gym
        (-90, 143, -64, 145), (-90, -7, -64, -5), (-90, -226, -75, -224),
    ],
    '14-2': [
        (34, 480, 79, 499), (187, 512, 192, 528),  # reception fork and office doors
        (-122, 636, -115, 653),  # entrance vestibule to lobby
        (-96, 311, -50, 313), (60, 311, 100, 313),  # both sides of the weight room
        (72, -5, 75, 8),  # viewing aisle
        (-60, -198, -50, -178), (60, -198, 70, -178), (-55, -256, -45, -236),
    ],
    '14-3': [(28, 364, 47, 373)],  # double doors from lift lobby to track
    '11-1': [(-42, 91, -41, 100), (1, 91, 2, 100)],  # opposite doors of 11-112
    '11-2': [
        (3, -148, 12, -145),  # stair landing to office corridor
        (13, -112, 15, -103), (13, -99, 15, -89), (3, -88, 12, -87),  # offices and washroom
    ],
}


def passage_fills(plan, walls):
    masks = PASSAGES.get(plan['id'])
    if not masks:
        return []
    covered = [sh.polygons(np.reshape(values, (-1, stride, 2)) * 100)
               for values, stride in [(plan['fill'], 3), (plan['walls'] + walls, 4), (plan['stairs'], 3)]]
    existing = sh.union_all(np.concatenate(covered))
    patches = sh.union_all([sh.box(*(v * 100 for v in mask)) for mask in masks])
    gaps = sh.difference(patches, existing, grid_size=1)
    triangles = sh.constrained_delaunay_triangles(gaps)
    return [int(v) for t in sh.get_parts(triangles) for p in t.exterior.coords[:-1] for v in p]


def free_space(plan):
    level = plan['id']
    walls = [v for a, b, c, d in WALLS.get(level, ()) for v in (a, b, c, b, c, d, a, d)]
    doors = [v for line in DOORS.get(level, ()) for v in line]
    solids = sh.polygons(np.reshape(plan['walls'] + walls, (-1, 4, 2)) * 100)
    gaps = sh.linestrings(np.reshape(plan['doors'] + doors, (-1, 2, 2)) * 100)
    fills = [sh.box(*(v * 100 for v in rect)) for rect in POST_FILLS.get(level, ())]
    plate = sh.union_all([*sh.polygons(np.reshape(plan['fill'], (-1, 3, 2)) * 100), *fills])
    steps = sh.polygons(np.reshape(plan['stairs'], (-1, 3, 2)) * 100)
    # Open shared thresholds on the plan split picking only, with no
    # invented wall or door across the aisle or the loading area.
    # End 11-118 at the 10 245 mm storage line, past the two opposite
    # doors. The 75 mm close and 65 mm expansion leave 10 mm clearance.
    cuts = [sh.box(-4100, 10234, 100, 10235), sh.box(-1700, 15950, 100, 15951),
            sh.box(100, -5000, 2100, -4999)] if level == '11-1' else []
    barriers = sh.union_all([*solids, *steps, *sh.buffer(gaps, 95), *cuts])
    # Close small grid seams during polygonization. Keep all real openings
    # and treads out of the tops when expanding back up to the wall.
    free = plate.difference(barriers.buffer(75, join_style='mitre'))
    parts = [p.buffer(65, join_style='mitre').intersection(plate) for p in sh.get_parts(free)
             if p.area > 500000]
    return walls, doors, parts


def room_doors(plan, doors, cells, passages):
    """Identify room sills on the CAD grid. Protect exits, stairs and passages."""
    spans = np.reshape(plan['doors'] + doors, (-1, 2, 2)) * 100
    plate = sh.union_all([*sh.polygons(np.reshape(plan['fill'], (-1, 3, 2)) * 100),
                          *sh.polygons(np.reshape(passages, (-1, 3, 2)))])
    steps = sh.union_all(sh.polygons(np.reshape(plan['stairs'], (-1, 3, 2)) * 100))
    rooms = sh.union_all([area for area, cell in cells if cell['use'] != 'walkway'])
    sh.prepare(plate)
    sh.prepare(rooms)
    indices = []
    for i, (a, b) in enumerate(spans):
        # Probe beyond the 105 mm reveal on both sides. A corner alone
        # cannot mark a door. Keep exterior openings even beside a room.
        delta = b - a
        normal = np.array([-delta[1], delta[0]]) * (180 / np.linalg.norm(delta))
        centre = (a + b) / 2
        if not all(plate.covers(sh.Point(centre + n)) for n in [normal, -normal]):
            continue
        # The jamb of 11-202 is 361 mm from the stair corner. Its
        # opening faces the corridor, perpendicular to the landing door.
        office = plan['id'] == '11-2' and tuple(centre) == (1500, -14050)
        if steps.distance(sh.LineString([a, b])) < 400 and not office:
            continue
        if any(rooms.covers(sh.LineString([centre + n - delta*.2, centre + n + delta*.2]))
               for n in [normal, -normal]):
            indices.append(i)
    return indices


def room_cells(plan):
    level = plan['id']
    omitted = stair_walls(plan)
    if omitted:
        kept = np.delete(np.reshape(plan['walls'], (-1, 8)), omitted, axis=0)
        plan = dict(plan, walls=kept.ravel().tolist())
    walls, doors, parts = free_space(plan)
    cells = []
    used = []

    def add(x, z, use='other', number=None, clip=None):
        point = sh.Point(x * 1000, z * 1000)
        # Each interior witness on the checked plan must belong to exactly
        # one bounded piece. Stops on the public graph stay at the doors.
        area, = [piece for part in parts for piece in sh.get_parts(part) if piece.contains(point)]
        if clip is not None:
            mask = sh.box(*(v * 1000 for v in clip)) if isinstance(clip, tuple) else clip
            area, = [p for p in sh.get_parts(area.intersection(mask)) if p.contains(point)]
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
        if markings := sport_markings(level, use):
            cell['markings'] = markings
        if yellow := sport_markings(level, use, yellow=True):
            cell['yellowMarkings'] = yellow
        cells.append(cell)

    if level == '11-1':
        # Do not name private rooms. The foyer, open recess beside it,
        # greenhouse aisle, lobby, stairs and access passages stay open.
        for z in (-9, -1, 6.5, 15.5):
            add(-10.7, z, 'lab')
        for p in [(3.5, -15), (3.5, -11.7), (3.5, -8.5), (-2, -9), (-2, -12.6),
                  (-2, -3.7), (1.1, -4.6), (1.1, -3.3), (6.6, -3.7), (6.5, -.3),
                  (-2, 12), (-2, 15), (-2, 18), (1.5, 18), (3.8, 18)]:
            add(*p)
        # Keep the opposite return of 11-112 clear of the loading area.
        add(6, 13, clip=(.22, 9.027, 10, 20.2))
        add(-.5, 3, 'lab')
        add(6.5, 5, 'lab')
        add(4.5, -3.7, 'washroom', '11-110')
    elif level == '11-2':
        for number, x, z in [('11-202', 3.5, -15), ('11-203', 3.5, -11.7), ('11-204', 3.5, -8.5),
                             ('11-206', -2.6, -9), ('11-207', -2.3, -12.6)]:
            add(x, z, 'office', number)
        add(0, -7.8, 'washroom', '11-205')
    # Northern Sport Centre, July 2024 facilities brochure, Floor Plans.
    # Ground on the brochure is Main here. Use the CAD jambs for geometry
    # and the brochure for functions. Named keys are not CAD room numbers.
    elif level == '14-1':
        add(26, 7, 'gym', '14-102', (10.3, -24, 45, 37.2))
        add(-39, 7, 'field', '14-104', (-70, -24, -6, 37.2))
        add(5.5, 38.8, 'walkway', '14-142')
        # Open entries to the changing bays share the public corridor.
        # Keep both cross aisles and the route to the lift free.
        for x, start, end in [(-3, -5.8, .8), (6.5, 3.6, 10.2)]:
            for z, lo, hi in [(27.6, 21.2, 34.8), (16, 14.3, 18.4), (9, 4.6, 14.1),
                              (-.3, -5, 4.5), (-12.9, -17.3, -7.8), (-20, -23.3, -17.5)]:
                add(x, z, 'change', clip=(start, lo, end, hi))
    elif level == '14-2':
        # The ticket counter wraps around the offices. Clip the staff
        # side at its open end, leaving the lobby and queue uncoloured.
        # The public check-in stop stays on the outside of the counter.
        add(1.5, 47.8, 'desk', '14-206',
            sh.Polygon([(1500, 43600), (3000, 43600), (3000, 50900),
                        (500, 54800), (-3400, 53800), (-3400, 53000),
                        (-400, 52600)]))
        # Cut the angled studio at the glass entry. The clinic shares a
        # threshold with the passage between the two office rows.
        add(9.6, 59.5, 'fitness', '14-STUDIO',
            sh.Polygon([(2100, 66400), (6500, 50100), (17100, 53000), (12700, 69200)]))
        add(19, 44, 'fitness', '14-CIRCUIT')
        add(33, 65, 'clinic', '14-PHYSIO',
            sh.Polygon([(23100, 75000), (29000, 50100), (43000, 51000), (43000, 77000)]))
        # Stop at the door return where the two CAD floor faces overlap.
        add(25.6, 70, 'clinic', clip=(23, 68.6, 28, 73))
        for p in [(28.4, 62.7), (34.1, 56.1), (38.7, 57.6)]:
            add(*p, 'clinic')
        for p in [(14.8, 69.8), (15.6, 66.8), (16.4, 63.9), (17.2, 61), (18, 58.1),
                  (21.3, 71.4), (22, 68.9), (22.8, 65.8), (23.5, 63.1), (24.3, 60.2)]:
            add(*p, 'office')
        add(18.6, 55.9, 'washroom')
        add(19, 54.3, 'washroom')
        add(25.1, 57, 'washroom')
        add(.4, 26, 'fitness', '14-WEIGHTS')
        add(.4, 16, 'fitness')
        # The courts share a viewing aisle. Do not close it with a wall.
        add(-2.7, 6, 'court', '14-268', (-6.1, 1.5, .3, 11.4))
        add(3.8, 6, 'court', '14-270', (.5, 1.5, 6.9, 11.4))
        add(-4.8, -12.5, 'washroom', '14-WC-WEST')
        add(5.5, -12.5, 'washroom', '14-WC-EAST')
        add(.4, -13, 'washroom')
        add(.4, -7.8, 'washroom')
        # Separate office surfaces behind reception, with no public stops.
        for p in [(-1.4, 47.3), (-2.4, 50.3), (-.7, 43.2)]:
            add(*p, 'office')
    elif level == '14-3':
        # Follow the actual opening over the two halls. The three-lane
        # loop and wider straightaway meet without a seam. Widths and
        # corner extents are schematic, clipped to the actual floor.
        deck = max((p for part in parts for p in sh.get_parts(part)), key=lambda p: p.area)
        opening = max(map(sh.Polygon, deck.interiors), key=lambda p: p.area)
        track = opening.buffer(3700).union(sh.box(-52500, -22200, 27500, -15700))
        add(-1.8, 34, 'track', '14-304', track)
        corners = track.buffer(40)
        for x, z, number in [(-60, 33, '14-306'), (38.7, 33, '14-308'),
                             (40, -12.5, '14-310'), (-65, -12.4, '14-312')]:
            lo, hi = (-69500, -53000) if x < 0 else (28000, 44500)
            start, end = (22200, 37100) if z > 0 else (-22200, -5700)
            add(x, z, 'fitness' if z > 0 else 'gym', number, sh.box(lo, start, hi, end).difference(corners))
        add(5, 39.7, 'walkway', '14-302')
    passages = passage_fills(plan, walls)
    optional = room_doors(plan, doors, list(zip(used, cells, strict=True)), passages)
    return dict(walls=walls, doors=doors, cells=cells, roomDoors=optional,
                passages=passages, omitWalls=omitted, steps=stair_details(plan))


def facility_outlines(page):
    source = (page / 'facility-floors.json').read_bytes()
    if sha256(source).hexdigest() != json.loads((page / 'floor-placement.json').read_text())['facilityFloors']:
        raise ValueError('Recheck the facility rooms against the revised plans.')
    return {plan['id']: room_cells(plan) for plan in json.loads(source)['floors']}


if __name__ == '__main__':
    from floor_tiles import PAGE
    (PAGE / 'facility-cells.json').write_text(json.dumps(facility_outlines(PAGE), separators=(',', ':')) + '\n')
