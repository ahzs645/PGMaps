"""Floor 5 drawing review only. Run after fifth_plans.py and fifth_alignment.py.

The registered master has three flights from 10.4 to 13.4 m. Reconstruct
the other two from the upper drawing marks and the corresponding lower
stairs. Coordinates are in the matching plan axes (x, z in metres).
"""
import gzip

import numpy as np
import shapely as sh
from shapely.affinity import affine_transform

from building_plans import serialize
from fifth_alignment import campus_xz
from fifth_plans import packet as plans
from floor_tiles import PAGE


DISPLAY = PAGE / 'fifth-stairs.bin'
TREADS = (0xbcd7d0, 0x90b6ae)
RISER, FLOOR = 0x628d87, 0xdcebf2
WALL, STRINGER, RAIL, POST = 0xa3a3a0, 0x789c94, 0x305465, 0x517485
INFERRED = {'08-S501', '10-S501'}

# Clear the lower door spans or, at the 04 inset, the passage from
# 04-S401's door into the well. The displayed head height is illustrative.
ENTRIES = {
    '04-S501': [(3.19, -1.94), (3.19, -.65)],
    '08-S501': [(25.72, -.53), (25.72, 1.30)],
    '08-S502': [(-23.28, .87), (-22.21, .87)],
    '10-S501': [(4.97, -5.14), (4.97, -4.07)],
    '10-S502': [(11.85, 5.17), (11.85, 6.24)],
}


def run(start, pitch, count, low, high, along_z=False):
    for i in range(count):
        a, b = sorted((round(start + i*pitch, 2), round(start + (i+1)*pitch, 2)))
        yield sh.box(low, a, high, b) if along_z else sh.box(a, low, b, high)


def profiles():
    # The return flights have different lengths from the departures.
    # Keep the open centre between the runs clear of the top landing.
    yield '04-S501', [
        *run(7.60, .25, 8, .15, 1.20),
        sh.Polygon([(9.88, -1.90), (9.88, .15), (9.60, .15), (9.60, 1.20),
                    (11.03, 1.20), (11.03, -1.90)]),
        *run(9.88, -.25, 18, -1.90, -.85),
    ], sh.box(7.60, -.85, 9.88, .15)
    # Teaching Lab. The Level 5 sheet angles this stair by 60 degrees.
    # Use the same 1.8 m lanes, short first tread and return depth as the
    # lower registered flights. The upper run has two more tread marks.
    yield '08-S501', [
        sh.box(.60, 2, .84, 3.80),
        *run(.84, .28, 11, 2, 3.80),
        sh.box(3.92, 0, 5.72, 3.80),
        *run(3.92, -.28, 14, 0, 1.80),
    ], sh.box(.60, 1.80, 3.92, 2)
    yield '08-S502', [
        *run(2.73, .30, 11, -23.30, -22.25, along_z=True),
        sh.Polygon([(-20.86, 7.19), (-20.86, 6.09), (-22.25, 6.09), (-22.25, 6.03),
                    (-23.30, 6.03), (-23.30, 7.19)]),
        *run(6.09, -.30, 7, -21.96, -20.86, along_z=True),
    ], sh.box(-22.25, 2.73, -21.96, 6.09)
    # West wing. The lower approach is in the lane next to the door.
    # The registered Floor 4 slab ends at 7.396. Repeating the upper
    # pitch through the plan break would leave 114 mm before the riser.
    # Keep the upper marks and the turning landing in their drawn places.
    yield '10-S501', [
        sh.box(7.396, -5.31, 7.69, -3.91),
        *run(7.69, .29, 10, -5.31, -3.91),
        sh.box(10.59, -5.31, 12.22, -2.31),
        *run(10.59, -.28, 11, -3.71, -2.31),
    ], sh.box(7.51, -3.91, 10.59, -3.71)
    yield '10-S502', [
        *run(14.40, .30, 10, 5.07, 6.47),
        sh.box(17.40, 3.47, 18.96, 6.47),
        *run(17.40, -.30, 8, 3.47, 4.87),
    ], sh.box(14.40, 4.87, 17.40, 5.07)


def segments(lines):
    for part in sh.get_parts(lines):
        if part.geom_type == 'LineString':
            yield from zip(part.coords, part.coords[1:])


def mesh(number, steps, centre, room):
    faces = []

    def position(point):
        return tuple(round(v, 3) for v in campus_xz(number[:2], *point))

    def vertex(point, y, colour):
        x, z = position(point)
        faces.extend((x, round(y, 3), z, colour))

    def place(shape):
        if number == '08-S501':
            s = np.sqrt(3) / 2
            return affine_transform(shape, [.5, s, -s, .5, 27.29, -.78])
        return shape

    def cap(shape, y, colour):
        for triangle in sh.constrained_delaunay_triangles(shape).geoms:
            for point in triangle.exterior.coords[:3]:
                vertex(point, y, colour)

    def side(a, b, low, high, colour):
        for p, y in [(a, low), (b, low), (b, high), (a, low), (b, high), (a, high)]:
            vertex(p, y, colour)

    def edges(lines, low, high, colour):
        for a, b in segments(lines):
            side(a, b, low, high, colour)

    opening = place(sh.union_all([*steps, centre]))
    if not room.contains(opening) or opening.geom_type != 'Polygon':
        raise ValueError(f'Check the registered opening at {number}.')
    entry = sh.LineString(ENTRIES[number])
    if not room.boundary.covers(entry):
        raise ValueError(f'Check the lower entrance at {number}.')
    edges(room.boundary.difference(entry), 10.4, 13.4, WALL)
    edges(entry, 12.5, 13.4, WALL)
    cap(room.difference(opening), 10.4, FLOOR)
    cap(place(centre), 10.4, FLOOR)
    cap(room.difference(opening), 13.4, FLOOR)

    # All levels meet at shared edges. Only the exposed sides run all
    # the way down to the lower floor. Between steps draw one riser.
    low = 10.4
    posts = []
    for i, step in enumerate(steps):
        top = round(10.4 + (i+1)*3 / (len(steps)+1), 3)
        cap(place(step), top, TREADS[i % 2])
        exposed = step.boundary
        if i:
            join = exposed.intersection(steps[i-1].boundary)
            if join.length < 1:
                raise ValueError(f'Gap before tread {i+1} in {number}.')
            edges(place(join), low, top, RISER)
            exposed = exposed.difference(join)
        if i + 1 < len(steps):
            exposed = exposed.difference(steps[i+1].boundary)
        edges(place(exposed), 10.4, top, STRINGER if i else RISER)
        gap = step.boundary.intersection(centre.boundary)
        if gap.length > .01:
            # At an L-shaped turn the centroid lies over the open well.
            foot = gap.interpolate(.5, normalized=True)
            posts.append((np.array(place(foot).coords[0]), top))
        low = top
    edges(opening.boundary, low, 13.4, RISER)

    # Inferred inner handrail along the open centre, clipped to the same
    # 600 mm wall cut as the rest of the Floor 5 drawing.
    prior = None
    for point, y in posts:
        x, z = point
        h = min(y + 1, 14)
        edges(sh.box(x-.013, z-.013, x+.013, z+.013).boundary, y, h-.04, POST)
        if prior is not None:
            prev, start = prior
            dx, dz = point - prev
            normal = np.array([-dz, dx]) * (.025 / np.hypot(dx, dz))
            band = [(prev-normal, start), (prev+normal, start), (point+normal, h), (point-normal, h)]
            for j in (0, 1, 2, 0, 2, 3):
                vertex(*band[j], RAIL)
            for (a, u), (b, v) in zip(band, band[1:]+band[:1]):
                for p, t in [(a, u), (b, v), (b, v-.05), (a, u), (b, v-.05), (a, u-.05)]:
                    vertex(p, t, RAIL)
        prior = point, h
    boundary = [v for p in room.exterior.coords[:-1] for v in position(p)]
    return dict(number=number, inferred=number in INFERRED, boundary=boundary, faces=faces)


def packet():
    rooms = {}
    for building in plans()['buildings']:
        floor, = building['floors']
        for region in floor['regions']:
            room = floor['rooms'][region['room']]
            if room['name'] == 'Stair':
                triangles = np.reshape(region['positions'], (-1, 3, 3))
                rooms[room['number']] = sh.union_all(sh.polygons(triangles[:, :, [0, 2]]))
    return dict(stairs=[mesh(name, steps, centre, rooms[name]) for name, steps, centre in profiles()])


if __name__ == '__main__':
    DISPLAY.write_bytes(gzip.compress(serialize(packet()), compresslevel=9, mtime=0))
