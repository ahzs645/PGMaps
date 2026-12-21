"""Floor 5 drawing review only. Run after fifth_plans.py and fifth_alignment.py.

The registered master has three flights from 10.4 to 13.4 m. Redraw the
measured runs and turning landings in the matching plan axes (x, z in
metres, rounded to cm). The other two stair rooms retain their plan marks.
"""
import gzip

import numpy as np
import shapely as sh

from building_plans import serialize
from fifth_alignment import campus_xz
from fifth_plans import packet as plans
from floor_tiles import PAGE


DISPLAY = PAGE / 'fifth-stairs.bin'
TREADS = (0xbcd7d0, 0x90b6ae)
RISER, FLOOR = 0x628d87, 0xdcebf2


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
    yield '08-S502', [
        *run(2.73, .30, 11, -23.30, -22.25, along_z=True),
        sh.Polygon([(-20.86, 7.19), (-20.86, 6.09), (-22.25, 6.09), (-22.25, 6.03),
                    (-23.30, 6.03), (-23.30, 7.19)]),
        *run(6.09, -.30, 7, -21.96, -20.86, along_z=True),
    ], sh.box(-22.25, 2.73, -21.96, 6.09)
    yield '10-S502', [
        *run(14.40, .30, 10, 5.07, 6.47),
        sh.box(17.40, 3.47, 18.96, 6.47),
        *run(17.40, -.30, 8, 3.47, 4.87),
    ], sh.box(14.40, 4.87, 17.40, 5.07)


def mesh(number, steps, centre, room):
    faces = []

    def vertex(point, y, colour):
        x, z = campus_xz(number[:2], *point)
        faces.extend((round(x, 3), y, round(z, 3), colour))

    def cap(shape, y, colour):
        for triangle in sh.constrained_delaunay_triangles(shape).geoms:
            for point in triangle.exterior.coords[:3]:
                vertex(point, y, colour)

    def side(a, b, low, high):
        for p, y in [(a, low), (b, low), (b, high), (a, low), (b, high), (a, high)]:
            vertex(p, y, RISER)

    opening = sh.union_all([*steps, centre])
    if not room.contains(opening) or opening.geom_type != 'Polygon':
        raise ValueError(f'Check the registered opening at {number}.')
    low = 10.4
    for i, step in enumerate(steps):
        top = round(10.4 + (i+1)*3 / (len(steps)+1), 3)
        cap(step, top, TREADS[i % 2])
        for a, b in zip(step.exterior.coords, step.exterior.coords[1:]):
            side(a, b, low, top)
        low = top
    cap(room.difference(opening), 13.4, FLOOR)
    for a, b in zip(opening.exterior.coords, opening.exterior.coords[1:]):
        side(a, b, low, 13.4)
    return dict(number=number, faces=faces)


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
