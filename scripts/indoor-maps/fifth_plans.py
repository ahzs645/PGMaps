"""Build the separate Floor 5 drawing review. Run with Python and Shapely 2.1+.

Redrawn from the three Level 5 layouts of the Basic plan pinned by
building_plans.SOURCE. Each drawing uses its own local metres, north up.
Only the reviewed wall axes, openings, labels and runs survive here. There
is no scale bar, equipment, source registration or inferred stair connection.
"""
import gzip
from math import cos, radians, sin

import shapely as sh

from building_plans import edges, serialize, surface, wall_mesh
from floor_tiles import PAGE

DISPLAY = PAGE / 'fifth-plans.bin'


def flight(x, y, width, pitch, count, angle=0):
    """Run from +X through angle degrees. Positive width extends left of the run."""
    u, v = cos(radians(angle)), sin(radians(angle))
    return [[(x + i*pitch*u - w*v, y + i*pitch*v + w*u) for w in (0, width)] for i in range(count)]


def drawing(code, spaces, spans, flights, roof=(), returns=()):
    rooms, regions, openings = [], [], []
    outlines = []
    for suffix, (x, y), points in spaces:
        area = sh.Polygon(points)
        if not area.is_valid or not area.contains(sh.Point(x, y)):
            raise ValueError(f'Check the drawing outline at {code}-{suffix}.')
        outlines.append(area.boundary)
        name = 'Stair' if suffix.startswith('S') else ''
        if (code, suffix) == ('04', '501'):
            name = 'Vestibule'
        regions.append(dict(room=len(rooms), shared=False, positions=surface(area, 0)))
        rooms.append(dict(number=f'{code}-{suffix}', name=name, at=[x, -y], boundary='single'))

    # A single illustrative wall straddles each shared axis. Cut the very
    # same spans used by the viewer for plan sills and upright door panels.
    axes = outlines + [sh.LineString(line) for line in returns]
    walls = sh.union_all([line.buffer(.08, join_style='mitre', cap_style='square') for line in axes])
    for x, y, a, b in spans:
        span = sh.LineString([(x, y), (a, b)])
        adjoining = sum(line.covers(span) for line in outlines)
        if adjoining not in (1, 2):
            raise ValueError(f'Check the jambs in {code}.')
        openings.append(dict(span=[x, -y, a, -b], betweenRooms=adjoining == 2))
        walls = walls.difference(span.buffer(.12, cap_style='flat'))

    parts = sh.get_parts(sh.set_precision(walls, .01))
    strokes = [r.coords[:] for p in parts for r in sh.get_rings(p)] + list(roof)
    stairs = [sh.Polygon([*run[0], *reversed(run[-1])]) for run in flights]

    def grid(values):
        return [round(v, 2) for v in values]

    return dict(id=f'{code}-5', name='Floor 5', rooms=rooms, regions=regions, traces=[], doors=[],
                openings=openings, walls=grid(wall_mesh(parts)),
                strokes=grid(v for line in strokes for v in edges(line, .04)),
                stairs=grid(v for area in stairs for v in surface(area, .02)),
                treads=grid(v for run in flights for line in run for v in edges(line, .05)))


def research():
    # 04 Res Lab LVL 5. The bay south of 501 is open to 503.
    return drawing('04', [
        ('501', (2.23, 1.79), [(1.28, .44), (3.19, .44), (3.19, 2.15), (1.28, 2.15)]),
        ('502', (4.20, .11), [(3.19, -1.45), (5.28, -1.45), (5.28, .44), (3.19, .44)]),
        ('503', (-13.48, -2.59), [(-29.44, -6.73), (4.56, -6.73), (4.56, -1.45),
                                  (3.19, -1.45), (3.19, .44), (1.28, .44), (1.28, 1.72), (-29.44, 1.72)]),
        ('S501', (7.06, .68), [(3.19, .44), (5.28, .44), (5.28, -1.45), (11.28, -1.45),
                              (11.28, 2.15), (3.19, 2.15)]),
    ], [
        (-29.44, -3.45, -29.44, -2.55), (4.56, -3.45, 4.56, -2.55),
        (1.78, .44, 2.68, .44), (3.19, -.33, 3.19, .27), (3.19, .95, 3.19, 1.85),
    ], [flight(5.38, .85, 1.10, .25, 19), flight(7.60, -1.25, 1.10, .25, 10)],
        returns=[[(1.28, .44), (1.28, -1.35), (1.48, -1.35)]])


def teaching():
    # 08 Tea Lab LVL 5. S501 stands apart on a 30 degree return.
    # Show the roof perimeter between the two enclosures as linework.
    return drawing('08', [
        ('500', (-6.18, 2.51), [(-24.71, 7.61), (10.37, 7.61), (10.37, -4.42),
                                (-20.71, -4.42), (-20.71, -.87), (-24.71, -.87)]),
        ('S501', (28.22, -.77), [(25.72, -3.14), (29.86, -3.14), (33.96, 3.96),
                                 (30.30, 6.19), (25.72, 6.19)]),
        ('S502', (-22.03, -1.73), [(-23.45, -.87), (-20.71, -.87), (-20.71, -7.34), (-23.45, -7.34)]),
    ], [
        (-20.08, 7.61, -19.17, 7.61), (10.37, -.63, 10.37, .29),
        (25.72, -2.03, 25.72, -1.11), (25.72, 4.86, 25.72, 5.76), (-23.22, -.87, -22.31, -.87),
    ], [
        flight(-23.30, -6.09, -1.10, .28, 13, 90), flight(-21.96, -6.09, -1.10, .28, 13, 90),
        flight(27.29, .78, -1.80, .28, 15, 60), flight(29.32, .29, -1.80, .28, 13, 60),
    ], roof=[
        [(-23.45, -5.37), (-24.71, -5.37), (-24.71, -.87)],
        [(-24.71, -3.30), (-44.80, -3.30), (-44.80, 1.35), (-42.86, 1.35),
         (-42.86, 3.10), (-29.90, 3.10), (-29.90, 5.43), (-25.78, 5.43), (-25.78, 1.42)],
        [(-24.71, 1.42), (-28.79, 1.42), (-28.79, 13.82), (9.48, 13.82),
         (9.48, 14.76), (29.65, 14.76), (29.65, 6.19)],
        [(-21.43, -7.34), (-21.43, -10.57), (9.48, -10.57), (9.48, -11.52),
         (29.65, -11.52), (29.65, -3.14)],
    ])


def learning():
    # 10 TandL 5000. The two wings do not meet. The drawing break on
    # each return flight is retained, without extrapolating more treads.
    return drawing('10', [
        ('5000', (-13.73, 9.58), [(-31.33, 5.16), (-31.33, 16.12), (-31.72, 16.12), (-31.72, 19.20),
                                  (-26.92, 19.20), (-26.92, 13.23), (5.21, 13.23), (5.21, 5.51),
                                  (4.97, 5.51), (4.97, 2.11), (5.66, 2.11), (5.66, -.83), (.85, -.83), (.85, 5.16)]),
        ('5500', (-7.28, -10.07), [(-24.41, -6.31), (7.77, -6.31), (7.77, -.33), (12.56, -.33),
                                   (12.56, -3.27), (11.85, -3.27), (11.85, -6.67), (12.16, -6.67),
                                   (12.16, -14.39), (-20, -14.39), (-20, -20.36), (-24.81, -20.36),
                                   (-24.81, -17.28), (-24.41, -17.28)]),
        ('S501', (7.44, 4.71), [(4.97, 2.11), (12.42, 2.11), (12.42, 5.51), (4.97, 5.51)]),
        ('S502', (13.59, -4.21), [(11.85, -6.67), (19.31, -6.67), (19.31, -3.27), (11.85, -3.27)]),
    ], [
        (-26.57, 13.23, -25.67, 13.23), (-.39, 5.16, .51, 5.16), (-19.65, -14.39, -18.75, -14.39),
        (4.97, 4.11, 4.97, 5.01), (11.85, -6.17, 11.85, -5.27),
    ], [
        flight(7.51, 2.31, 1.40, .28, 12), flight(9.47, 3.91, 1.40, .28, 5),
        flight(14.40, -4.87, 1.40, .28, 12), flight(16.36, -6.47, 1.40, .28, 5),
    ])


def packet():
    buildings = [dict(code=floor['id'][:2], floors=[floor]) for floor in (research(), teaching(), learning())]
    return dict(format='reviter-drawing-preview', version=1, routingEligible=False, buildings=buildings)


if __name__ == '__main__':
    DISPLAY.write_bytes(gzip.compress(serialize(packet()), compresslevel=9, mtime=0))
