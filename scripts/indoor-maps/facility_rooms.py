"""The five plans of the Sport Centre and the Forestry Laboratory as the map draws them: `facility-cells.json`.

The walls, counters and doors are those of `facility_walls.py`, and the floors and stairs are from the older plans
in `facility-floors.json`. The floor goes under the walls, and every room fills what they leave free. Door
thresholds close a room for picking only. No graph edges are inferred.
"""
import json
from hashlib import sha256

import numpy as np
import shapely as sh
from sport_markings import sport_markings
from facility_stairs import WELL_FILLS, stair_details


# Floor that the older plans leave out, by opposite corners in metres: under the reception desk and the ticket counter, the
# shaft between the washrooms and the squash courts, and along the columns behind the track.
UNDER = {
    '14-2': [(-5, 43, 4.2, 56), (-11.5, 49.8, -7.2, 57), (-6.5, -4.6, 7.2, -0.9)],
    '14-3': [(-69.3, -23.3, -9.8, -22), (10.3, -23.3, 44.8, -22)],
}


def polygon(rings):
    outer, *holes = [np.reshape(r, (-1, 2)) for r in rings]
    return sh.Polygon(outer, holes)


def flat(shape):
    """A polygon in whole millimetres: its rings, and its triangles by the places of their corners in them."""
    rings = [np.asarray(r.coords[:-1], dtype=int) for r in sh.get_rings(shape)]
    index = {tuple(p): i for i, p in enumerate(np.concatenate(rings))}
    triangles = sh.get_parts(sh.constrained_delaunay_triangles(shape))
    if abs(sh.area(triangles).sum() - shape.area) > 1:
        raise ValueError('incomplete surface')
    faces = [index[p] for t in triangles for p in t.exterior.coords[:-1]]
    return dict(rings=[r.ravel().tolist() for r in rings], faces=faces)


def pieces(shape, least=0):
    return [p for p in sh.get_parts(sh.set_precision(shape, 1)) if p.geom_type == 'Polygon' and p.area > least]


def floor_plate(plan, walls, doors, steps):
    """The floor up to the walls and through the doorways. The older plans have it on a grid of 10 cm, short of
    the walls in places and past them in others. Openings to the floor below and stair wells stay open."""
    slab = sh.union_all(sh.polygons(np.reshape(plan['fill'], (-1, 3, 2)) * 100))
    wells = sh.union_all([sh.Polygon(np.reshape(q, (4, 2))) for h, *q in steps['tops'] if h <= 0])
    landings = [*[sh.box(*np.multiply(rect, 100)) for rect in WELL_FILLS.get(plan['id'], [])],
                *[sh.box(*np.multiply(rect, 1000)) for rect in UNDER.get(plan['id'], [])]]
    # From one jamb to the other.
    jambs = [walls.intersection(sh.MultiPoint([a, b]).buffer(120)) for a, b in doors]
    sills = [sh.convex_hull(jamb.union(sh.LineString(door).buffer(60, cap_style='flat')))
             for jamb, door in zip(jambs, doors)]
    whole = sh.union_all([slab, walls, *landings, *sills]).buffer(350, join_style='mitre').buffer(-350, join_style='mitre')
    # A strip that is left outside of a wall is the grid's.
    open_floor = whole.difference(walls).buffer(-110, join_style='mitre').buffer(112, join_style='mitre')
    kept = sh.union_all([open_floor.intersection(whole), walls, *sills])
    # Shafts of ducts, and strips of floor along windows. The lifts' shafts are larger.
    small = [sh.Polygon(ring) for p in sh.get_parts(kept) for ring in p.interiors if sh.Polygon(ring).area < 3500000]
    kept = sh.union_all([kept, *small]).difference(wells)
    return sh.set_precision(kept.simplify(3), 1)


def free_space(level, plate, solids, doors, steps):
    # Open shared thresholds on the plan split picking only, with no
    # invented wall or door across the aisle or the loading area.
    # End 11-118 at the 10 245 mm storage line, past the two opposite doors.
    cuts = [sh.box(-4100, 10235, 100, 10245), sh.box(-1700, 15950, 100, 15951),
            sh.box(100, -5000, 2100, -4999)] if level == '11-1' else []
    treads = [sh.Polygon(np.reshape(q, (4, 2))) for _, *q in steps['tops']]
    lines = []
    for a, b in doors:
        along = (b - a) / np.linalg.norm(b - a)
        lines.append(sh.LineString([a - along * 30, b + along * 30]).buffer(20, cap_style='flat'))
    free = plate.difference(sh.union_all([*solids, *treads, *lines, *cuts]))
    # Leave out slits, for example between a frame and a wall.
    free = free.buffer(-75, join_style='mitre').buffer(75, join_style='mitre').intersection(free)
    return [p for p in sh.get_parts(free) if p.area > 500000]


def room_doors(level, spans, cells, plate, steps):
    """Identify room sills. Protect exits, stairs and passages."""
    treads = sh.union_all([sh.Polygon(np.reshape(q, (4, 2))) for _, *q in steps['tops']])
    rooms = sh.union_all([area for area, cell in cells if cell['use'] != 'walkway'])
    sh.prepare(plate)
    sh.prepare(rooms)
    indices = []
    for i, (a, b) in enumerate(spans):
        # Probe beyond the wall on both sides. A corner alone
        # cannot mark a door. Keep exterior openings even beside a room.
        delta = b - a
        normal = np.array([-delta[1], delta[0]]) * (300 / np.linalg.norm(delta))
        centre = (a + b) / 2
        if not all(plate.covers(sh.Point(centre + n)) for n in [normal, -normal]):
            continue
        # The jamb of 11-202 is 361 mm from the stair corner. Its
        # opening faces the corridor, perpendicular to the landing door.
        office = level == '11-2' and np.hypot(*(centre - [1370, -14150])) < 300
        if treads.distance(sh.LineString([a, b])) < 400 and not office:
            continue
        if any(rooms.covers(sh.LineString([centre + n - delta*.2, centre + n + delta*.2]))
               for n in [normal, -normal]):
            indices.append(i)
    return indices


def room_cells(plan, drawn):
    level = plan['id']
    solid = sh.union_all([polygon(rings) for rings in drawn['walls']])
    counters = [polygon(rings) for rings in drawn['counters']]
    doors = np.reshape(drawn['doors'], (-1, 2, 2))
    steps = stair_details(level)
    plate = floor_plate(plan, solid, doors, steps)
    parts = free_space(level, plate, [solid, *counters], doors, steps)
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
        area = sh.set_precision(area.simplify(4), 1)
        if area.geom_type != 'Polygon':
            area = max(sh.get_parts(area), key=lambda p: p.area)
        if (not area.is_valid or area.geom_type != 'Polygon' or not area.contains(point)
                or any(area.intersection(previous).area > 0 for previous in used)):
            raise ValueError(f'{level}: recheck room at {x}, {z}')
        used.append(area)
        cell = dict(at=[x, z], use=use, **flat(area))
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
        add(-2.7, 6, 'court', '14-268', (-6.21, 1.5, .3, 11.4))
        add(3.8, 6, 'court', '14-270', (.5, 1.5, 6.93, 11.4))
        add(-4.8, -12.5, 'washroom', '14-WC-WEST')
        add(5.5, -12.5, 'washroom', '14-WC-EAST')
        # Its two ways in go round a wall and have no door.
        add(.4, -13, 'washroom', clip=(-3.9, -17.7, 4.3, -10.3))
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
    return dict(floor=[flat(p) for p in pieces(plate, 10000)], walls=[flat(p) for p in pieces(solid)],
                counters=[flat(p) for p in pieces(sh.union_all(counters))], doors=drawn['doors'], cells=cells,
                roomDoors=room_doors(level, doors, list(zip(used, cells, strict=True)), plate, steps), steps=steps)


def facility_outlines(page):
    source = (page / 'facility-floors.json').read_bytes()
    if sha256(source).hexdigest() != json.loads((page / 'floor-placement.json').read_text())['facilityFloors']:
        raise ValueError('Recheck the facility rooms against the revised plans.')
    walls = json.loads((page / 'facility-walls.json').read_text())
    return {plan['id']: room_cells(plan, walls[plan['id']]) for plan in json.loads(source)['floors']}


if __name__ == '__main__':
    from floor_tiles import PAGE
    (PAGE / 'facility-cells.json').write_text(json.dumps(facility_outlines(PAGE), separators=(',', ':')) + '\n')
