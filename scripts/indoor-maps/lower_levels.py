"""Lower cutaways absent from the campus visitor. Local metres, Y up the plan.

The two local grids are tied to the storey above by coincident shafts and
stair walls. Coordinates describe the interpreted faces, not sheet origins.
Only the campus mesh, selection rings and display numbers go to the map.
"""
from dataclasses import dataclass, field

import numpy as np
import shapely as sh


@dataclass
class Plan:
    code: str
    origin: tuple
    axis: tuple
    outline: object
    landings: list = field(default_factory=list)
    rooms: dict = field(default_factory=dict)
    gaps: list = field(default_factory=list)
    lifts: list = field(default_factory=list)
    stairs: list = field(default_factory=list)
    posts: list = field(default_factory=list)

    def room(self, number, *coords):
        shape = sh.box(*coords) if len(coords) == 4 else polygon(*coords)
        if not shape.is_valid or number in self.rooms:
            raise ValueError(f'Invalid lower room {self.code}-{number}')
        self.rooms[number] = shape

    def door(self, x, y, width, vertical=False, passage=False, depth=.32):
        # One opening across the full swing pair. A leaf isn't a wall.
        width, depth = width / 2, depth / 2
        a, b = (depth, width) if vertical else (width, depth)
        self.gaps.append((sh.box(x-a, y-b, x+a, y+b), passage))

    def millimetres(self, xy):
        a, b = self.axis
        return np.rint((xy @ np.array([[a, b], [b, -a]]) + self.origin) * 1000)

    def project(self, shape):
        return sh.set_precision(sh.transform(shape, self.millimetres), 1)


def polygon(*coords):
    return sh.Polygon(np.array(coords).reshape(-1, 2))


def library():
    # The service tunnel leaves the footprint to the south-east. End the
    # drawing at the last return. It is not an entrance to another building.
    p = Plan('05', (56.756, 25.775), (.271790, -.962357), polygon(
        -3.65,7.36, -2.95,7.36, -1.45,5.86, 6.01,5.86, 6.01,1.98, 8.70,1.98,
        8.70,.09, 11.70,.09, 11.70,6.09, 14.40,6.09, 14.40,7.19, 46.36,7.19,
        49.56,3.99, 63.25,3.99, 63.25,6.92, 64.01,9.76, 54.60,9.76, 54.60,16.19,
        58.43,16.19, 58.43,18.51, 65.1,18.51, 66.60,20.01, 66.60,20.91,
        65.10,22.41, 63.37,22.41, 63.37,27.01, 65.25,27.01, 65.55,28.13,
        72.70,28.13, 72.70,34.96, 54.89,34.96, 47.32,27.39, -.95,27.39,
        -.95,27.09, -.38,27.09, -.38,9.76, -1.45,9.76, -2.95,8.26, -3.65,8.26))
    room = p.room
    room('S001', -2.65,7.49, -1.33,6.16, 6.12,6.16, 6.12,9.46, -1.33,9.46, -2.65,8.13)
    room('S003', 58.43,18.81, 64.97,18.81, 66.30,20.14, 66.30,20.78, 64.97,22.11, 58.43,22.11)
    room('001', -.08,15.34, 6.91,18.84)
    room('002', 7.10,9.76, 8.90,18.64)
    room('003', 6.31,7.46, 9.04,7.46, 9.04,4.66, 9.04,2.28,
         9.30,2.28, 9.30,.39, 11.40,.39, 11.40,6.39, 14.10,6.39, 14.10,9.39,
         8.30,9.39, 8.30,9.46, 6.31,9.46)
    room('004', 6.31,2.28, 8.85,4.66)
    # Two mechanical bays open into the same passage, with no drawn
    # partitions across its ends. Separate the pick polygons only.
    room('005', 9.09,9.69, 25.20,18.64)
    room('006', 25.39,12.18, 28.20,18.64)
    room('007', 28.39,12.18, 37.81,18.64)
    room('008', 25.20,9.69, 38,11.99)
    room('009', 38,9.69, 48.28,9.69, 51.58,6.39, 56.66,6.39, 56.66,9.46,
         54.30,9.46, 54.30,18.64, 38,18.64)
    room('010', 52.20,18.84, 55.40,18.84, 55.40,20.42, 58.13,20.42, 58.13,22.11, 52.20,22.11)
    room('011', 54.60,16.49, 58.13,18.01)
    room('012', -.19,23.09, 5.15,23.09, 5.15,20.39, -.19,20.39, -.19,18.84, 52.01,18.84, 52.01,22.30, 54.30,22.30, 54.30,27.69,
         57.27,30.66, 65.51,30.66, 65.51,28.43, 72.40,28.43, 72.40,34.66,
         55.01,34.66, 47.44,27.09, -.19,27.09)
    room('013', 54.49,22.30, 63.07,22.30, 63.07,27.31, 65.02,27.31,
         65.32,28.43, 65.32,30.47, 57.35,30.47, 54.49,27.61)
    room('014', -.08,9.76, 6.91,15.15)
    room('015', 14.40,7.39, 46.44,7.39, 49.64,4.19, 63.05,4.19, 63.05,6.94,
         63.75,9.56, 56.96,9.56, 56.96,6.09, 51.46,6.09, 48.16,9.39, 14.40,9.39)
    # The loading recess opens to the exterior between the two returns.
    p.landings = [sh.box(-.19,20.51,4.85,22.96)]
    p.posts.extend(sh.box(x, y, x+.4, y+.4) for x in (3.05, 5.55) for y in (12.44, 14.94))
    p.lifts = [sh.box(6.31,4.85,8.85,7.27), sh.box(55.59,18.31,58.13,20.23)]
    for x in (9,18,45,54):
        for y in (9.39,18.39):
            p.posts.append(sh.box(x-.45,y-.45,x+.45,y+.45))
    p.posts.extend(sh.box(x-.30,18.09,x+.30,18.84) for x in (27,36))
    for x,y,width in [(6.21,8.76,.9), (58.28,21.41,.9), (52.10,21.41,.9),
                      (7,14.05,1.9), (54.45,17.24,1.1), (8.85,3.28,1.1), (-.28,21.74,1.8)]:
        p.door(x,y,width,True, x in (6.21,58.28), .44)
    for x,y,width in [(7.85,9.61,.9), (7.85,18.74,.9), (10,9.54,1), (27.10,12.08,1.74),
                      (36.7,12.08,1.74), (34.45,18.74,1.74), (52.95,18.74,.9),
                      (55.69,22.21,1.90), (7.58,7.36,1.07), (56.86,20.33,1.07)]:
        p.door(x,y,width,passage=y in (9.61,7.36,20.33),depth=.44)
    # Both diagonal breaks are plan symbols. Keep the full returning
    # flight and the common landing beyond the last pair of treads.
    p.stairs = [('S001', 3.34, -.95, 6.26, 9.36, 15), ('S003', 61.12, 64.40, 18.91, 22.01, 13)]
    return p


def medical():
    # Drawing Level 2 is campus Floor 1. The offset wing and the lobby
    # across the stair door belong to this drawing, not the one above.
    p = Plan('09', (31.682, -62.076), (.960151, -.279482), polygon(
        2.48,-3.69, 5.33,-3.69, 7.66,-1.36, 7.66,-.22, 8.91,-.22, 8.91,1.25,
        60.17,1.25, 60.17,10.39, 58.11,10.39, 58.11,12.46, 58.64,12.46,
        58.64,13.67, 58.11,13.67, 58.11,15.56, 58.64,15.56, 58.64,16.77,
        57.43,16.77, 57.43,16.24, 50.62,16.24, 50.62,16.84, 49.17,16.84,
        48.71,22.04, 54.58,22.55, 54.31,23.52, 56.88,23.74, 56.22,31.31,
        53.68,31.09, 53.75,32.09, 33.45,30.31, 33.45,20.97, 32.68,20.97,
        32.68,16.85, 2.48,16.85))
    room = p.room
    room('S101', 6.15,.14, 8.55,5.01)
    room('S102', 49.04,14.25, 57.70,15.72)
    room('100', 33.80,27.32, 38.82,27.32, 38.82,17.12, 41.65,17.12, 41.65,15.92,
         48.59,15.92, 48.59,16.45, 48.07,22.47, 54.06,22.99, 53.31,31.56, 33.80,29.85)
    p.landings = [sh.box(38.82,15.92,41.65,17.01), sh.box(54.15,10.22,57.70,12.62)]
    room('101', 33.80,16.67, 35,16.67, 35,20.80, 38.62,20.80, 38.62,27.12, 33.80,27.12)
    room('102', 35.17,16, 38.54,20.62)
    room('104', 27.97,13.47, 33.06,13.47, 33.06,14.25, 47.38,14.25, 47.50,12.75,
         49.45,12.75, 49.45,14, 48.90,14, 48.90,15.72, 35,15.72, 35,16.49, 27.97,16.49)
    room('105', 47.72,10.22, 49.36,10.22, 49.36,10.68, 49.48,10.68, 49.48,10.22,
         53.95,10.22, 53.95,12.82, 57.70,12.82, 57.70,14, 49.57,14, 49.57,12.62, 47.51,12.62)
    room('106', 51.97,1.75, 59.14,9.94)
    room('107', 47.80,4.45, 51.83,9.95)
    room('108', 43.28,8.60, 45.27,11.21)
    room('109', 45.39,8.60, 47.68,8.60, 47.68,10.42, 47.50,11.21, 45.39,11.21)
    room('110', 35.72,1.82, 47.61,8.41)
    room('111', 47.80,1.75, 51.83,4.32)
    room('112', 41.37,8.60, 43.05,8.60, 43.05,11.34, 47.50,11.34, 47.29,13.92, 41.37,13.92)
    room('114', 37.72,11.97, 41.22,13.92)
    room('115', 35.93,8.53, 41.22,8.53, 41.22,11.78, 37.53,11.78, 37.53,13.84,
         35.93,13.84, 35.93,11.47, 36.13,11.47, 36.13,10.46, 35.93,10.46)
    room('116', 34.80,10.56, 35.73,13.92)
    # Only the south jambs open on this slab. The north face is a continuous
    # return. Do not project the upper student commons doorway through it.
    room('117', 28.05,8.35, 33.94,8.35, 33.94,8.23, 35.53,8.23, 35.53,10.46,
         34.48,10.46, 34.48,12.44, 34.67,12.44, 34.67,14, 33.06,14, 33.06,11.35,
         30.51,11.35, 30.51,9.81, 28.05,9.81)
    room('118', 30.51,11.55, 32.81,13.27)
    room('119', 28.05,6.16, 31.25,8.15)
    room('120', 32.83,6.16, 35.53,8.23)
    room('121', 28.05,1.67, 30.83,4.45)
    room('122', 30.95,1.67, 35.53,1.67, 35.53,3.73, 32.71,3.73, 32.71,4.45, 30.95,4.45)
    room('123', 32.83,3.90, 35.53,6.04)
    room('126', 29.88,4.57, 32.71,4.57, 32.71,8.23, 31.45,8.23, 31.45,5.96, 29.88,5.96)
    room('130', 23.87,8.05, 25.26,8.05, 25.26,9.87, 27.68,9.87, 27.68,14, 23.87,14)
    room('131', 25.45,7.19, 27.68,9.75)
    room('132', 12.42,6.18, 25.26,7.86)
    for n,left,right,top in [('133',20.27,23.57,11.52), ('134',20.27,23.57,14),
                            ('136',13.85,17.15,11.52), ('137',13.85,17.15,14)]:
        room(n, left, 11.71 if top == 14 else 8.05, right, top)
    room('135', 17.34,8.05, 20.08,14)
    room('138', 10.92,8.05, 13.66,14)
    room('139', 8.55,11.12, 10.73,14)
    room('140', 8.55,8.05, 10.73,11.12)
    room('141', 8.55,6.18, 12.28,7.86)
    room('142', 8.75,1.67, 11.74,5.99)
    room('143', 11.93,1.67, 14.52,5.99)
    room('144', 14.71,1.67, 17.15,5.99)
    room('145', 17.34,1.67, 21.21,5.99)
    room('146', 21.40,1.67, 27.82,1.67, 27.82,6.89, 25.45,6.89, 25.45,5.99, 21.40,5.99)
    room('147', 28.05,4.57, 29.73,5.96)
    room('151', 5.43,14.25, 27.85,15.86)
    room('152', 5.43,5.21, 8.35,14.25)
    room('153', 2.78,-3.39, 5.36,-3.39, 7.66,-1.08, 7.66,-.06, 5.95,-.06, 5.95,5.01,
         5.23,5.01, 5.23,16.49, 2.78,16.49)
    p.lifts = [sh.box(28.05,10.01,30.31,13.27)]
    p.posts.extend([sh.box(38.27,9.93,40.69,11.78), sh.box(21.21,4.61,22.73,5.53),
                    sh.box(21.21,1.87,22.19,3.39), sh.box(25.32,3.16,27.82,3.52)])
    for x,y,width in [(7.74,5.11,1.01), (10.26,6.08,1.07),
                      (10,7.96,1.07), (12.85,7.96,1.07), (13.23,6.08,1.07), (15.30,6.08,.91),
                      (18.74,7.96,2.13), (19.78,6.08,1.22), (21.95,6.08,1.22), (24.42,6.08,1.22),
                      (14.53,7.96,.91), (14.53,11.62,.91), (20.95,7.96,.91), (20.95,11.62,.91), (24.44,7.96,.91), (26.45,9.81,.91), (26.96,14.12,.91),
                      (30.22,4.51,.91), (31.56,4.51,.91), (30.54,6.06,1.22),
                      (32.06,8.29,.91), (33.44,8.29,.91), (33.56,14.12,.91),
                      (36.30,8.47,1.22), (41.97,8.50,.91), (44.51,11.27,.91),
                      (46.58,11.27,.91), (48.41,10.09,.91), (52.83,10.09,.91), (54.76,12.72,1.01), (34.40,16.58,.91),
                      (37.92,15.86,.91), (39.69,15.82,1.42), (29.42,9.91,1.22)]:
        p.door(x,y,width,passage=x in (7.74,33.56,29.42,54.76,32.06),depth=.68 if x == 34.40 else .42)
    for x,y,width in [(5.33,7.40,.91), (8.45,6.99,1.22), (10.82,10.46,1.07),
                      (13.75,12.57,1.07),
                      (14.62,3.35,.91), (12.35,7,1.22),  (20.17,12.57,1.07),
                      (27.91,14.96,1.22), (27.94,5.27,.91), (29.80,5.27,.91), (32.77,4.98,.91),
                      (32.93,12.82,.91), (34.64,11.02,.91), (41.30,13.31,.91),
                      (47.44,13.32,.91), (47.71,3.32,.91), (47.71,6.95,1.22),
                       (48.97,15.09,.91), (49.54,13.43,.90)]:
        p.door(x,y,width,True, x in (8.45,12.35,27.91,48.97,49.54), .42)
    return p


# Raised rooms remain selectable independently of the route graph. Avoid
# exposing operational room uses. A number is enough to identify a door.
HALLS = {'05': {'002','003','008','010','015'},
         '09': {'104','105','117','126','132','141','147','151','152','153'}}
STAIR_ANCHORS = {'05-S001': (4.8, 8.4), '05-S003': (59.8, 21.3),
                 '09-S101': (7.7, 4.5), '09-S102': (49.7, 15)}
SLAB = -2200


def surfaces(p):
    posts = sh.union_all(p.posts)
    for key, shape in p.rooms.items():
        number = p.code + '-' + key
        face = shape.difference(posts)
        if face.geom_type != 'Polygon' or not p.outline.buffer(.001).covers(face):
            raise ValueError(f'Check lower outline {number}')
        wall = key not in HALLS[p.code] and not key.startswith('S')
        point = STAIR_ANCHORS.get(number)
        if point is None:
            point = sh.maximum_inscribed_circle(face, tolerance=.03).coords[0]
        if not face.contains(sh.Point(point)):
            raise ValueError(f'Check lower label {number}')
        yield number, p.project(face), 600 if wall else 25, p.millimetres(np.array(point)).astype(int).tolist()


def lower_numbers():
    for p in (library(), medical()):
        for number, _, y, (x,z) in surfaces(p):
            yield ['B', number, x, y, z]


def treads(p):
    """Steps and landings in compressed cutaway height, independent of route length."""
    if p.code == '09':
        # Short change of level just inside 09-100. Stop routing outside.
        for i in range(4):
            yield sh.box(40.53+i*.28,15.93,40.81+i*.28,17), 150*(i+1)
    for key, start, end, bottom, top, count in p.stairs:
        middle = (bottom + top) / 2
        low, high = sorted((start, end))
        flight = sh.box(low, bottom, high, top)
        beyond = sh.box(-4, 0, end, 24) if end < start else sh.box(end, 0, 70, 24)
        yield p.rooms[key].intersection(beyond), 325
        for i in range(count):
            a = start + (end-start)*i/count
            b = start + (end-start)*(i+1)/count
            yield sh.box(a, middle+.045, b, top), round(25 + 300*(i+1)/count)
            yield sh.box(a, bottom, b, middle-.045), round(625 - 300*i/count)
        yield flight.intersection(sh.box(low, middle-.045, high, middle+.045)), 325
    if p.code == '09':
        # The short transverse break on S102 conceals the continuation.
        # S101 returns across a landing at the end of the paired flights.
        for i in range(23):
            yield sh.box(50.34+i*.28,14.32,50.62+i*.28,15.65), 50+25*i
        yield sh.box(56.78,14.25,57.70,15.72), 600
        for i in range(10):
            yield sh.box(7.43,3.80-i*.265,8.53,4.065-i*.265), 55+30*i
            yield sh.box(6.17,3.80-i*.265,7.27,4.065-i*.265), 625-30*i
        yield sh.box(6.15,.14,8.55,1.415), 325


def add_lower_levels(vertices, order, common, solid_end, rooms, frames, writer, rings):
    points = {tuple(v): i for i,v in enumerate(vertices)}
    extra = []
    _, cap, _, rim = writer(points, extra)
    _, panel, _, panel_rim = writer(points, frames['indices'])
    room_sills = []
    _, threshold, _, threshold_rim = writer(points, room_sills)

    def solid(shape, height, top, side):
        target = p.project(shape)
        cap(target, SLAB+height, top)
        rim(target, SLAB, SLAB+height, side)

    for p in (library(), medical()):
        solid(p.outline, 5, 0xf7f7f5, 0xa3a3a0)
        openings = sh.union_all([gap for gap,_ in p.gaps])
        for landing in p.landings:
            solid(landing, 25, 0xdcebf2, 0xa3a3a0)
        walls = p.outline.difference(sh.union_all([*p.rooms.values(), *p.lifts, *p.landings]))
        solid(walls.difference(openings).union(sh.union_all(p.posts)), 610, 0xdeded9, 0xa3a3a0)
        for number, shape, height, anchor in surfaces(p):
            if number in rooms:
                raise ValueError(f'Existing visitor room {number}')
            rooms[number] = [height, rings(shape), anchor]
            tint = 0xbce7f1 if number in ('09-114', '09-116') else 0xf1f2f4
            cap(shape, SLAB+height, tint if height == 600 else 0xdcebf2)
            if height == 600:
                rim(shape, SLAB, SLAB+height, 0xcecfd0)
        for g, passage in p.gaps:
            sill = g.intersection(walls)
            if sill.area < .035:
                raise ValueError(f'Check the lower door at {g.centroid}.')
            sill = p.project(sill)
            if passage:
                cap(sill, SLAB+28, 0x9ecbf1)
                rim(sill, SLAB, SLAB+28, 0x84abcb)
                panel(sill, SLAB+610, 0x9ecbf1)
                panel_rim(sill, SLAB+28, SLAB+610, 0x84abcb)
            else:
                threshold(sill, SLAB+28, 0x9ecbf1)
                threshold_rim(sill, SLAB, SLAB+28, 0x84abcb)
        for bay in p.lifts:
            solid(bay, 18, 0xf1f2f4, 0xcecfd0)
        for step, rise in treads(p):
            solid(step, rise, 0xbdd5c9, 0x9db6ab)
    order[common:common] = extra
    return list(points), order, common+len(extra), solid_end+len(extra), room_sills
