"""Roofs shaped from the public LiDAR survey, drawn over the ones the Revit model has flat, too low or not at all.

The LidarBC flight of 13 July 2024 has about 16 points per square metre on the campus roofs. Every height and
outline below was read from its points (docs/indoor-maps.md, "Roof shapes from LiDAR"). Only what the model has
more than about half a metre wrong is here. Parapets, eaves, ducts and the sunshade frames on the roofs are not drawn.

The walls and slabs up to each host roof stay as they were, so no floor cutaway changes below its cut.
`prepare-exterior.py` runs this before `plan_windows.py`. Run alone, it changes the exterior without the model:
python3 scripts/indoor-maps/lidar_roofs.py
Then run plan_windows.py and wall_storeys.py. A second run finds its own colour and changes nothing: to change
a number here, first take campus-exterior.bin and campusPhotoEdges.bin back to before this step.

Heights are millimetres above Floor 1, plan coordinates visitor metres.
"""
import gzip
import json

import numpy as np
import shapely as sh

from floor_tiles import HEADER, PAGE
from photo_roofs import FACETS, UPPER_WALL
from surface_depth import split_paint

GRID = 0.001
FLAT = 0xd4e5e7  # one step from the model's own upper roofs, so a second run can tell the work is done
SLOPE, GLASS, THEATRE, SUPPORT = 0xb6cfd9, 0x8fb8c0, 0xc6dbe1, 0x91aab6
FLOOR_4 = 10400  # where Floor 4 cuts the exterior
CANOPY = 0xd2dbdd  # not the decks' 0xd5dedf, which the ground is raised to (groundGradeBuild.ts)

# The model's penthouses that are taken away, by the height of the roof they stand on, and their own height.
UPPERS = {18500: 22100, 17600: 22150, 19200: 22800}
UPPER_FOOT = 17000  # every one of them has its walls drawn from here


def across(a, b, *profile):
    """A roof that changes height only across the line a-b: (metres to the left of it, height)."""
    return dict(line=(a, b), profile=profile)


def plane(a, b, c):
    """A tilted roof through three points."""
    return dict(plane=(a, b, c))


# The white roofs of 10 follow the same arc on both wings. Metres either side of its crown.
ARC = [(d, round(22230 - 16.5 * d * d)) for d in (-15, -12, -9.5, -7, -5, -3, 0, 3, 5, 7, 9.5, 12, 15)]

# Name, the height of the roof below, outline and top. The outline stops at the edge of the roof below. A point
# in place of an outline takes the whole piece of roof, or the model's own penthouse, that holds it.
BLOCKS = [
    # 10: the V-shaped centre roof, both curved upper roofs and the four stair towers.
    ('10 centre', 17600, [(4.6, -172.3), (12, -172.3), (18, -149.5), (18, -146), (7.2, -146), (2.6, -163.8)],
     across((6.5, -172), (12.8, -148), (-6, 22130), (-0.4, 20290), (0.4, 20290), (6, 22130))),
    ('10 west', 17600, [(-10.8, -188.5), (4.5, -183.5), (2.1, -174.7), (-5.2, -176.7), (-13.4, -148.9), (-12.4, -145),
                        (-21.2, -148), (-31, -151), (-28.8, -159.3), (-19.7, -156.7)],
     across((-7.66, -183.15), (-15.36, -156.15), *ARC)),
    ('10 east', 17600, [(15.0, -189.6), (31.6, -194.4), (40.8, -162.4), (48.3, -164.7), (51, -155.5), (34.7, -151),
                        (25.8, -181.9), (17.4, -179.8)],
     across((28.97, -186.4), (36.27, -161.2), *ARC)),
    ('10 south-west tower', 17600, [(-25, -150.6), (-27.5, -143.8), (-22, -142), (-20.8, -149.2)], 20400),
    ('10 south-east tower', 17600, [(41.2, -155), (43, -148), (47.6, -149), (45.4, -156)], 22150),
    ('10 north-west tower', 17600, [(-3.9, -184.2), (-2, -191.5), (2.2, -190.4), (0.4, -183)], 18300),
    ('10 north-east tower', 17600, [(20.8, -188.8), (18, -196), (22.6, -197.5), (24.8, -190.1)], 18300),
    # 08: the long penthouse, the stair block west of it and the one at the south end.
    ('08 stair', 18500, [(-23.9, -110.2), (-17.4, -112), (-16.5, -108), (-16.6, -104.8), (-20, -104), (-21, -101.8),
                         (-22.5, -101.6)], 21150),
    ('08 penthouse', 18500, [(-20.6, -127.3), (-16.1, -128.6), (-15.6, -127), (-13.6, -127.5), (-10.4, -115.6),
                             (-8.1, -115.8), (-7, -111.6), (-2.7, -112.8), (6.9, -78.4), (-4.9, -75.2), (-12.9, -104.8),
                             (-16.6, -104.8), (-16.9, -107.7), (-15.4, -108.3)], 21910),
    ('08 south', 18500, (5, -60), 21250),
    # 04: one long penthouse, the round stair hall, the glazed screen across it and a low block in the north-west.
    ('04 penthouse', 19200, [(-44.8, -61.2), (-40.4, -63), (-38.5, -56), (-33.8, -57.3), (-24.4, -24.7),
                             (-32.5, -22.3)], 22670),
    ('04 screen', 19200, [(-42, -19.9), (-15, -13), (-16, -9.7), (-41, -16.1)],
     across((-15, -13), (-42.9, -20.1), (-1, 22480), (0.8, 22480), (1, 22100), (3.4, 21430), (4, 21280))),
    ('04 round hall', 19200, sh.Point(-24.4, -7.7).buffer(6.9), 20400),
    ('04 north-west', 10400, [(-46.6, -54), (-42.4, -55), (-41, -49), (-45, -47.8)], 14200),
    ('04 bridge to 08', 10400, [(-36, -68), (-10, -75.6), (-9.6, -70.4), (-34, -63.6)], 12550),
    # 05: the vault over the atrium, wider and higher than the model's pitched glass.
    ('05 atrium', 17000, [(37.2, 15.3), (53.5, 19.7), (65.9, -30), (50.8, -34.6)],
     across((50.8, -34.6), (37.2, 15.3), (0, 17500), (2, 18970), (3.5, 19740), (5, 20230), (6.5, 20550), (8, 20620),
            (9.5, 20410), (11, 20040), (12.5, 19440), (14, 18600), (15.6, 17500), (17, 17200))),
    # 03: the glazed ridge and the plant room at its south end.
    ('03 plant room', 17100, [(53, 168.7), (66.8, 164.8), (69.4, 174.5), (55.6, 178.3)], 21630),
    ('03 atrium', 17100, [(39.4, 120.1), (53, 118.6), (67, 167.6), (53.8, 171.4)],
     dict(across((42.4, 130.5), (53.5, 169.7), (-0.2, 17700), (3, 19110), (7, 21450), (10.8, 18990), (13.8, 17700)),
          glass=(3, 10.8))),
    # 09: the white roof falls to the north and waves along its high south edge.
    ('09 wave', 7400, [(34.6, -83.6), (74.3, -98.7), (78.5, -87.6), (36.9, -75.5)], dict(grid=[
        [7900, 8000, 8080, 8060, 7980, 7960, 8020, 8140, 8140, 8100, 8020],
        [8570, 8530, 8510, 8540, 8660, 8710, 8680, 8580, 8580, 8660, 8850],
        [9490, 9240, 9070, 9120, 9420, 9580, 9420, 9090, 9060, 9340, 9860],
        [10360, 9940, 9630, 9700, 10200, 10460, 10210, 9640, 9580, 10030, 10800],
        [11300, 10660, 10240, 10210, 10900, 11350, 11030, 10220, 10060, 10690, 11830],
    ])),
    # The link between 10 and 08.
    ('10 link', 7400, (-16, -138), 9330),
    # The highest facet of the Dining Hall runs on over the flat roof.
    ('Dining Hall', 7400, [(54.2, 76), (75, 70), (75, 77.3), (55.3, 83)], plane(*FACETS[3])),
    # 06: the theatre above the main roof, and the two rows of skylights.
    ('06 theatre', 13850, 'theatre', dict(plane((-37.1, 120.9, 14850), (-14.7, 130, 15210), (-15.4, 106.3, 14700)),
                                          colour=THEATRE, wall=SUPPORT)),
    ('06 skylight', 13850, [(-34.3, 127.3), (-22.4, 128.8), (-22.5, 129.8), (-34.4, 128.4)], 14750),
    ('06 skylight', 13850, [(-34.9, 133.2), (-22.8, 134.6), (-23, 135.9), (-35, 134.7)], 14900),
]

# 06 stands 1.55 m higher than the model has it. A point in its main roof and in the theatre.
RAISED = ((-60, 125), 12300, 13850)
SECTOR = (-20, 118)
# The north wing of 09 is lower than the rest: everything north of this line.
LOWERED = ([(34.0, -83.4), (80, -100.65), (80, -112), (28, -112), (28, -93.5)], 7400, 6250)
# Canopies on the outer walls: outline with its first edge along the wall or the outer edge, top, thickness,
# colour, and whether it is open beams. Street panoramas show the same ones. They end where the model's roof starts.
CANOPIES = [
    # The east porch of 09 stands over ground 4 m lower, and tilts up away from the wall.
    ('09 east porch', [(83.5, -89.9), (91.8, -93.8), (93.9, -89.3), (85.6, -85.4)],
     plane((83.5, -89.9, -90), (91.8, -93.8, 1080), (85.6, -85.4, -50)), 120, CANOPY, False),
    ('09 south sunshade', [(84.3, -76), (38.2, -61.3), (37.2, -64.2), (83.4, -78.9)], 5010, 100, CANOPY, False),
    ('10 link canopy', [(-6.9, -140), (-5.2, -133.9), (-9.3, -132.7), (-11, -138.9)], 4370, 100, GLASS, False),
    ('10 north canopy', [(7.7, -182.3), (12.4, -182.8), (12.9, -179.1), (8.2, -178.5)], 4680, 150, CANOPY, True),
    ('10 south pergola', [(9.9, -147.1), (16.4, -149.4), (17.5, -146.3), (11, -144)], 4680, 150, CANOPY, True),
]


class Roof:
    """One block in level or tilted pieces, with its height at any corner of a piece."""

    def __init__(self, ring, top):
        self.pieces = []  # (polygon, the three numbers of its plane, colour)
        self.colour = FLAT
        self.wall = UPPER_WALL
        if not isinstance(top, dict):
            self.pieces.append((ring, np.array([0, 0, top], float), FLAT))
            return
        self.wall = top.get('wall', UPPER_WALL)
        for cell, points, glass in self.cells(ring, top):
            p = np.array(points, float)
            tilt = np.linalg.solve(np.column_stack([p[:, :2], np.ones(3)]), p[:, 2])
            self.pieces.append((cell, tilt, self.shade(top.get('colour', GLASS if glass else SLOPE), tilt)))

    @staticmethod
    def shade(colour, tilt):
        """The light `prepare-exterior.py` puts on the model's own sloping roofs."""
        light = (0.6 * -tilt[0] + 0.8 * -tilt[1]) / 1000 / np.linalg.norm([tilt[0] / 1000, 1, tilt[1] / 1000])
        return colour + round(35 * light) * 0x010101

    @staticmethod
    def cells(ring, top):
        if 'plane' in top:
            yield ring, top['plane'], False
        elif 'line' in top:
            a, b = np.array(top['line'], float)
            along = (b - a) / np.linalg.norm(b - a)
            side = np.array([along[1], -along[0]])
            low, high = top.get('glass', (0, 0))
            for (d, h), (e, k) in zip(top['profile'], top['profile'][1:]):
                p, q = a + side * d, a + side * e
                yield (sh.Polygon([p - along * 99, p + along * 199, q + along * 199, q - along * 99]),
                       [(*p, h), (*(p + along * 50), h), (*q, k)], low <= d and e <= high)
        else:
            rows = np.array(top['grid'], float)
            corners = sh.get_coordinates(ring)[:4]
            v, u = (np.linspace(0, 1, n) for n in rows.shape)
            spot = lambda i, j: (*((1 - v[i]) * ((1 - u[j]) * corners[0] + u[j] * corners[1])
                                   + v[i] * ((1 - u[j]) * corners[3] + u[j] * corners[2])), rows[i, j])
            for i in range(len(v) - 1):
                for j in range(len(u) - 1):
                    a, b, c, d = spot(i, j), spot(i, j + 1), spot(i + 1, j + 1), spot(i + 1, j)
                    for points in ((a, b, c), (a, c, d)):
                        yield sh.Polygon([p[:2] for p in points]), points, False

    def fitted(self, area):
        """The pieces over `area` only."""
        for cell, tilt, colour in self.pieces:
            for part in sh.get_parts(sh.intersection(cell, area, grid_size=GRID)):
                if part.geom_type == 'Polygon' and part.area > 1e-4:
                    yield part, tilt, colour


def height(tilt, p):
    return round(float(tilt @ [p[0], p[1], 1]))


def above(part, tilt, level):
    """The part of a tilted piece that is over a level."""
    slope = np.hypot(tilt[0], tilt[1])
    if slope < 1:
        return part if tilt[2] > level else sh.Polygon()
    up = np.array(tilt[:2]) / slope
    foot, along = up * (level - tilt[2]) / slope, np.array([-up[1], up[0]])
    return sh.intersection(part, sh.Polygon([foot - 999 * along, foot + 999 * along, foot + 999 * (along + up),
                                             foot + 999 * (up - along)]), grid_size=GRID)


class Draw:
    def __init__(self):
        self.faces = []

    def top(self, area, tilt, colour, drop=0):
        for face in sh.get_parts(sh.constrained_delaunay_triangles(area)):
            self.faces.append([(round(x * 1000), height(tilt, (x, z)) - drop, round(z * 1000), colour)
                               for x, z in face.exterior.coords[:-1]])

    def side(self, a, b, lows, highs, colour):
        (ax, az), (bx, bz) = ([round(v * 1000) for v in p] for p in (a, b))
        corners = [(ax, lows[0], az), (bx, lows[1], bz), (ax, highs[0], az), (bx, highs[1], bz)]
        for face in ((0, 2, 1), (1, 2, 3)):
            points = [(*corners[i], colour) for i in face]
            if len(set(points)) == 3 and (highs[0] > lows[0] or highs[1] > lows[1]):
                self.faces.append(points)


def edges(area):
    """Each straight run of the outline, with the inside on the same hand as the exterior's own walls."""
    for ring in sh.get_rings(sh.get_parts(sh.orient_polygons(area))):
        yield from zip(ring.coords, ring.coords[1:])


def on(area, a, b):
    return area.distance(sh.Point((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) < 2 * GRID


def holds(area, point):
    part, = [p for p in sh.get_parts(area) if p.contains(sh.Point(point))]
    return part


def beamed(ring, wide=0.2, step=0.8):
    """Beams from the first edge to the one across from it, between a bar along each side."""
    a, b, c, d = np.array(ring, float)
    count = round(np.linalg.norm(b - a) / step)
    lines = [(a + (b - a) * t, d + (c - d) * t) for t in np.linspace(0, 1, count + 1)] + [(a, b), (d, c)]
    bars = sh.union_all([sh.LineString(line).buffer(wide / 2, cap_style='square') for line in lines])
    return sh.intersection(bars, sh.Polygon(ring))


def shape_roofs(faces):
    """What to keep of the drawing, the new faces and the roof edges they bring."""
    low, high = faces[:, :, 1].min(axis=1), faces[:, :, 1].max(axis=1)
    level, colour = low == high, faces[:, 0, 3]
    keep = np.ones(len(faces), bool)
    plans = sh.polygons(faces[:, :, [0, 2]] / 1000)
    area = lambda mask: sh.union_all(plans[mask], grid_size=GRID)
    centres = sh.points(faces[:, :, [0, 2]].mean(axis=1) / 1000)
    draw, rims = Draw(), []

    # The model's penthouses go, and the roof below them is closed again.
    roofs, uppers = {}, {}
    for base, top in UPPERS.items():
        gone = level & (high == top)
        found = area(gone)
        around = found.buffer(0.1)
        walls = (colour == UPPER_WALL) & (low == UPPER_FOOT) & (high == top) & sh.intersects(around, plans)
        keep &= ~(gone | walls)
        host = area(level & (high == base))
        roofs[base], uppers[base] = sh.union_all([host, found], grid_size=GRID), found
        draw.top(found, np.array([0, 0, base], float), THEATRE)
        for a, b in edges(roofs[base]):
            if on(found, a, b):
                draw.side(a, b, [UPPER_FOOT] * 2, [base] * 2, UPPER_WALL)
    for base in (10400, 7400, 17000, 17100):
        roofs[base] = area(level & (high == base) & (colour != 0xaac3ce))

    # 06 goes up as a whole. The old slope of the theatre gives its outline.
    point, base, top = RAISED
    main = holds(area(level & (high == base)), point)
    upright = sh.area(plans) < 1e-6
    sector = holds(area(~upright & (low >= 12000) & (high < 13900) & (high != base) & sh.contains(
        sh.box(-40, 104, 0, 132), centres)).buffer(0.02), SECTOR).buffer(-0.02, join_style='mitre')
    sector = sh.Polygon(sector.exterior)
    # The level slab under the theatre stays, because the ground is fitted to it (groundGradeBuild.ts).
    under = level & (high <= base) & sh.contains(sector, centres)
    keep &= ~(~upright & ~under & (low >= 12000) & (high < 13900)
              & sh.contains(sh.union_all([main, sector]).buffer(0.05), centres))
    # One noded outline, so the theatre and the roof beside it share their corners.
    main = sh.difference(main, sector, grid_size=GRID)
    whole = sh.union_all([main, sector.buffer(0.03, join_style='mitre')], grid_size=GRID)
    sector = sh.difference(whole, main, grid_size=GRID)
    sector = max(sh.get_parts(sector), key=sh.area)
    draw.top(main, np.array([0, 0, top], float), THEATRE)
    for a, b in edges(whole):
        arc = on(sector, a, b)
        draw.side(a, b, [12000 if arc else base] * 2, [top] * 2, SUPPORT if arc else UPPER_WALL)
    roofs[top] = whole

    # The north wing of 09 comes down, with its walls.
    ring, base, top = LOWERED
    wing = sh.intersection(max(sh.get_parts(roofs[base]), key=lambda p: p.intersection(sh.Polygon(ring)).area),
                           sh.Polygon(ring), grid_size=GRID)
    wing = max(sh.get_parts(wing), key=sh.area)
    met = level & (high == base) & (sh.area(sh.intersection(plans, wing)) > 1e-4)
    for shade in np.unique(colour[met]):
        same = area(met & (colour == shade))
        rest = sh.difference(same, wing, grid_size=GRID)
        draw.top(rest, np.array([0, 0, base], float), int(shade))
        draw.top(sh.intersection(same, wing, grid_size=GRID), np.array([0, 0, top], float), int(shade))
    keep &= ~met
    cut = faces.copy()
    side = wing.boundary.buffer(0.01)
    split = {}  # in order, so that every run writes the same file
    for i in np.flatnonzero(upright & (low == 4400) & (high == base)):
        line = sh.LineString(sorted({tuple(p) for p in faces[i][:, [0, 2]] / 1000}))
        if side.contains(line):
            cut[i, :, 1] = np.minimum(cut[i, :, 1], top)
        elif line.intersection(side).length > 0.1:
            keep[i] = False
            split[line.wkb, colour[i]] = line
    # An end wall runs on past the line: lower its first part only.
    for (_, shade), line in split.items():
        for part in (line.intersection(side), line.difference(side)):
            a, b = part.coords
            draw.side(a, b, [4400] * 2, [top if part.within(side) else base] * 2, int(shade))
    for a, b in edges(wing):
        if not on(roofs[base].boundary, a, b):
            draw.side(a, b, [top] * 2, [base] * 2, UPPER_WALL)
    roofs[base] = sh.difference(roofs[base], wing, grid_size=GRID)

    taken = {}
    for name, base, outline, shape in BLOCKS:
        host = roofs[base]
        if outline == 'theatre':
            ring = sector
        elif isinstance(outline, tuple):
            ring = holds(uppers.get(base, host) if base in uppers else host, outline)
        else:
            ring = outline if isinstance(outline, sh.Polygon) else sh.Polygon(outline)
        roof = Roof(ring, shape)
        over = sh.intersection(ring, host, grid_size=GRID)
        over = sh.difference(over, taken.get(base, sh.Polygon()), grid_size=GRID)
        over = sh.union_all([p for p in sh.get_parts(over) if p.area > 1], grid_size=GRID)
        taken[base] = sh.union_all([taken.get(base, sh.Polygon()), over], grid_size=GRID)
        pieces = list(roof.fitted(over))
        covered = sh.union_all([p for p, *_ in pieces], grid_size=GRID)
        if over.area < 5 or covered.symmetric_difference(over).area > 0.05:
            raise ValueError(f'{name}: no whole roof to stand on. Check it against the exterior.')
        heights = []
        # Floor 4 cuts through some of these. A level lid just there closes what would be a hole.
        if base < FLOOR_4:
            lid = sh.union_all([above(part, tilt, FLOOR_4) for part, tilt, _ in pieces], grid_size=GRID)
            draw.top(sh.union_all([p for p in sh.get_parts(lid) if p.area > 0.01], grid_size=GRID),
                     np.array([0, 0, FLOOR_4], float), SLOPE)
        for part, tilt, tint in pieces:
            draw.top(part, tilt, tint)
            heights += [height(tilt, p) for p in part.exterior.coords]
            for a, b in edges(part):
                if on(over.boundary, a, b):
                    tops = [max(base, height(tilt, p)) for p in (a, b)]
                    draw.side(a, b, [base] * 2, tops, roof.wall)
                    rims.append((a, b, tops))
        print(f'{name}: {over.area:.0f} m2 at {min(heights) / 1000:.2f} to {max(heights) / 1000:.2f} m')
    # Two centimetres clear of the walls, so no side of a canopy shares their plane.
    building = area(level & (low >= 4400)).buffer(0.02, join_style='mitre')
    for name, ring, shape, thick, tint, beams in CANOPIES:
        under = sh.difference(beamed(ring) if beams else sh.Polygon(ring), building, grid_size=GRID)
        under = max(sh.get_parts(under), key=sh.area)
        for part, tilt, _ in Roof(sh.Polygon(ring), shape).fitted(under):
            draw.top(part, tilt, tint)
            draw.top(part, tilt, SUPPORT, thick)
            for a, b in edges(part):
                tops = [height(tilt, p) for p in (a, b)]
                draw.side(a, b, [t - thick for t in tops], tops, tint)
                if not beams:
                    rims.append((a, b, tops))
        print(f'{name}: {under.area:.0f} m2')
    # The model's pitched glass over both atria now lies inside the new roofs.
    keep &= ~((low > 16900) & (high < 19500) & ~upright & ~level)
    return keep, cut, np.array(draw.faces, dtype='<i4'), rims


def replace(mesh):
    version, n, size, common, plain = HEADER.unpack_from(mesh)
    points = np.frombuffer(mesh, '<i4', n * 4, HEADER.size).reshape(4, -1)
    order = np.frombuffer(mesh, '<i4', size, HEADER.size + n * 16).cumsum()
    if (points[3] == FLAT).any():
        return mesh, []
    old = points.T[order].reshape(-1, 3, 4)
    keep, cut, new, rims = shape_roofs(old.astype(int))
    # Where a new side runs along a wall of the model, only the wall stays, so the two never flicker.
    standing = np.concatenate([cut[keep], new]).astype(int)
    start = len(standing) - len(new)
    covered = {i - start: part for i, part in split_paint(standing, variants=(start,)).items() if i >= start}
    rest = [np.reshape(part, (-1, 3, 4)) for part in covered.values() if part]
    new = np.concatenate([np.delete(new, list(covered), axis=0), *rest]).astype('<i4')
    # The corners stay in their order, which packs best. A lowered wall keeps its place with corners of its own.
    moved = np.flatnonzero((cut != old).any(axis=(1, 2)))
    order = order.copy()
    order[(3 * moved[:, None] + [0, 1, 2]).ravel()] = n + np.arange(3 * len(moved))
    added = np.concatenate([cut[moved].reshape(-1, 4), new.reshape(-1, 4)]).astype('<i4')
    kept = np.repeat(keep, 3)
    parts = [order[:common][kept[:common]], order[common:plain][kept[common:plain]],
             n + 3 * len(moved) + np.arange(3 * len(new)), order[plain:][kept[plain:]]]
    corners = np.concatenate([points.T, added])
    # Each corner once, where it first stands, and none that nothing uses any more.
    _, first, same = np.unique(corners, axis=0, return_index=True, return_inverse=True)
    used, order = np.unique(first[same.reshape(-1)][np.concatenate(parts)], return_inverse=True)
    used = corners[used]
    print(int((~keep).sum()), 'triangles out,', len(new), 'in')
    return (HEADER.pack(version, len(used), len(order), len(parts[0]), sum(map(len, parts[:3])))
            + used.T.astype('<i4').tobytes() + np.diff(order, prepend=0).astype('<i4').tobytes()
            + mesh[HEADER.size + 16 * n + 4 * size:]), rims


def set_roofs(folder=PAGE):
    path = folder / 'campus-exterior.bin'
    mesh, rims = replace(gzip.decompress(path.read_bytes()))
    path.write_bytes(gzip.compress(mesh, mtime=0))
    if rims:
        photo_landmarks(folder, rims)


def photo_landmarks(folder, rims):
    """Move the roof edges that campus photographs are matched to."""
    path = folder / 'campusPhotoEdges.bin'
    packet = json.loads(gzip.decompress(path.read_bytes()))
    _, base, top = RAISED
    rows = []
    for kind, key, *ends in packet['edges']:
        if key < 0 and kind == 'roofline' and ends[1] == ends[4]:
            if ends[1] in UPPERS.values():
                continue
            if ends[1] == base:
                ends[1] = ends[4] = top
        rows.append([kind, key, *ends])
    last = min(key for _, key, *_ in rows)
    for i, (a, b, tops) in enumerate(rims, 1):
        if np.hypot(b[0] - a[0], b[1] - a[1]) > 0.6:
            p, q = sorted([round(p[0] * 1000), h, round(p[1] * 1000)] for p, h in zip((a, b), tops))
            rows.append(['roofline', last - i, *p, *q])
    packet['edges'] = sorted(rows)
    path.write_bytes(gzip.compress(json.dumps(packet, separators=(',', ':')).encode(), mtime=0))


if __name__ == '__main__':
    set_roofs()
