"""Teaching Lab upper stairwell cutaways in drawing millimetres."""
import numpy as np
import shapely as sh

from circulation_surfaces import LEVELS, PLATE, SIDE, WALK, WALL, sections_at
from mccaffray_stairs import DOWN, UP, handrail
from room_master import projector
from room_walls import horizontal, polygons
from stair_walls import stair_enclosure


# Both Floor 4 plans show a paired flight and turn over the same well as
# the measured Floor 2–3 stair. The native runs stop on Floor 3. Repeat
# their profiles for display only. The four points follow the two inner
# tread edges, in order from the foot to the head of the stair.
PROFILES = {
    1988738: [(5146, -59368), (8381, -58574), (8429, -58768), (5193, -59561)],  # 08-S401
    2047572: [(-18440, -130020), (-21687, -129075), (-21578, -128700), (-18331, -129646)],  # 08-S404
}

# Actual wall sections on the two open sides of 08-S202/302, the angled
# glazed bay by 08-S301, and the dividers beside 08-S304/404.
WALLS = {
    '2': {1514702, 1514703, 1514704, 1514916, 1513644, 1513669},
    '3': {1505216, 1505227, 1505262, 1514702, 1514703, 1514704, 1514916, 2041563,
          2039480, 1505645, 1505646, 1505716, 2044649, 2044778},
    '4': {1514916, 1503899, 2050582},
}


def wells(level, master, faces, omit, detail, drawing_xy, cap, edge):
    lid, h = LEVELS[level]
    visible = np.ptp(faces[:, :, 1], axis=1) == 0
    visible[np.array(omit, dtype=int) // 3] = False
    flat = faces[visible].copy()
    flat[:, :, 1] += h
    tops = np.vstack([flat, detail[np.ptp(detail[:, :, 1], axis=1) == 0]])
    tree = sh.STRtree(sh.polygons(tops[:, :, [0, 2]]))
    sections = sections_at(master, lid, h, WALLS[level], drawing_xy)
    # Keep the measured leaves clear even where only the flat sill is visible.
    jambs = []
    project = projector(master['alignment'])
    for door in master['doors']:
        if door['levelId'] == lid and door.get('hostWallNativeElementId') in sections:
            panel = project({'ringsFeet': [door['footprintFeet']]})
            jambs.append(sh.transform(panel, lambda xy: drawing_xy(xy, master['alignment'])))
    walls = stair_enclosure(list(sections.values()), h, tops, tree, sh.STRtree(jambs), [])
    cap(walls, h + 610, WALL)
    edge(walls, h, h + 610, SIDE)

    # Leave the narrow slot between two runs open down to the lower floor.
    local = flat[(flat[:, :, 0].max(1) > -26000) & (flat[:, :, 0].min(1) < 13000)
                 & (flat[:, :, 2].max(1) > -136000) & (flat[:, :, 2].min(1) < -52000)]
    plate = horizontal(local, h + 5, [PLATE])
    # Carry the approach finish to the actual slab cuts. The first flight
    # at the north end starts on a continuous plate on Floor 2.
    north = sh.Polygon([(-17064, -131969), (-23332, -130142), (-22486, -127239), (-16217, -129066)])
    middle = sh.Polygon([(-10825, -109470), (-12488, -108985), (-12181, -107931),
                         (-13390, -107578), (-13016, -106293), (-10143, -107131)])
    approach = polygons(sh.intersection(plate, north.union(middle), grid_size=1))
    sills = horizontal(local, h + 25, [0x9ecbf1])
    cap(sh.difference(approach, sills, grid_size=1), h + 28, WALK)
    holes = [sh.Polygon(r) for p in sh.get_parts(plate) for r in p.interiors]
    anchors = [(7551, -58676), (-14411, -106649)]
    if level != '2':
        anchors.append((-20660, -128703))
    for pt in anchors:
        well, = [p for p in holes if sh.contains_xy(p, *pt)]
        if not 9e6 < well.area < 28e6:
            raise ValueError('Recheck the Teaching Lab stair openings.')
        bottom = 1000 if level == '2' else h - 3000
        cap(well, bottom, 0xaac3ce)
        edge(well, bottom, h, 0x819ba9)
        if level == '3' and pt == anchors[0]:
            # Restore the missing slab around the same 08-S401 cut above.
            cut = sh.Polygon([(4718, -57622), (5622, -61308), (10909, -60010), (10005, -56325)])
            rim = sh.difference(well, cut, grid_size=1)
            cap(rim, h + 25, WALK)
            edge(rim, h - 120, h + 25, 0x819ba9)
    # The crossed void beside the angled stair is a separate opening.
    void, = [p for p in holes if sh.contains_xy(p, 7465, -62096)]
    if not 6e6 < void.area < 6.2e6:
        raise ValueError('Recheck the void beside the Teaching Lab stair.')
    cap(void, h - 180, 0xaac3ce)
    edge(void, h - 180, h, 0x819ba9)


def upper_stair(level, master, drawing_xy, key, add, cap, side, edge):
    flight, = [f for f in master['stairDisplay']['sourceFlights'] if f['stairElementId'] == key]
    run, = flight['runs']
    treads = flight['treads']
    if (len(treads) != 25 or [round(run[k] * 304.8) for k in ('bottomElevationFeet', 'topElevationFeet')]
            != [4400, 7400] or round(treads[12]['elevationFeet'] * 304.8) != 5900):
        raise ValueError('Recheck the Teaching Lab stair profile.')
    project = projector(master['alignment'])
    up = level == '3'
    shade = 0xa8bbb1 if up else 0x628d87
    previous = 7400
    # From Floor 3 the upper return would hide the actual arrival from
    # Floor 2. Follow the same overhead cut as the adjacent measured stairs.
    for i, tread in enumerate(treads[:13] if up else treads):
        shape = project({'ringsFeet': [tread['ringFeet']]})
        shape = sh.transform(shape, lambda xy: drawing_xy(xy, master['alignment']))
        y = 3000 + round(tread['elevationFeet'] * 304.8)
        cap(shape, y, (UP if up else DOWN)[i % 2])
        edge(shape, previous, y, shade)
        previous = y
    a, b, c, d = PROFILES[key]
    if not up:
        # The final tread sits one riser below the slab.
        corners = np.array(shape.exterior.coords[:-1])
        lip = corners[np.argsort(corners @ np.subtract(d, c))[-2:]]
        if not 1050 < np.linalg.norm(lip[1] - lip[0]) < 1810:
            raise ValueError('Recheck the Teaching Lab receiving slab.')
        side(*lip, previous, 10400, shade)

    # Keep the centre guard between the two lanes. A guard across the
    # departure was correct only when this was the last visible floor.
    def rail(p, y, q, h):
        handrail((p[0], y, p[1]), (q[0], h, q[1]), add, edge)

    rail(a, 7400, b, 8900)
    rail(b, 8900, c, 8900)
    if up:
        rail(a, 7400, d, 7400)
        rail(d, 7400, c, 5900)
    else:
        rail(c, 8900, d, 10400)
        if key == 2047572:
            rail(d, 10400, (-18365, -129837), 10400)


def teaching_stairs(level, master, faces, omit, vertices, order, common, plain, rooms, cells,
                    drawing_xy, mesh_writer):
    if level not in ('2', '3', '4'):
        return vertices, order, common, plain
    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    add, cap, side, edge = mesh_writer(points, extra)
    detail = np.array(vertices)[order[:common]].reshape(-1, 3, 4)
    wells(level, master, faces, omit, detail, drawing_xy, cap, edge)
    if level != '2':
        for key in PROFILES:
            upper_stair(level, master, drawing_xy, key, add, cap, side, edge)

    # The 08-S201/301/401 intermediate landing ends 315 mm inside the
    # common slab cut. Carry the turn out to that edge on all three views.
    turn = sh.Polygon([(9700, -56400), (10604, -60085), (10908, -60010), (10004, -56325)])
    y = 5900 if level == '2' else 8900
    cap(turn, y, UP[0] if level != '4' else DOWN[0])
    edge(turn, y - 115, y, 0xa8bbb1 if level != '4' else 0x628d87)
    order[common:common] = extra
    return list(points), order, common + len(extra), plain + len(extra)
