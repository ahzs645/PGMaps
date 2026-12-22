"""McCaffray, sheet 03 CJMH LVL 2 (displayed Floor 3). Units are mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALK, WALL, sections_at
from room_master import projector
from room_walls import horizontal, polygons


# Low cut on Revit 400176, including the short sections between pairs
# of doors. The work areas share an open floor with the display area.
NORTH = {
    1077375, 1077379, 1077383, 1077387, 1077396, 1077400, 1077404, 1077408,
    1077416, 1077420, 1077452, 1077460, 1077464, 1077504, 1077516, 1077533, 1077561,
    1077565, 1077578, 1081822, 1081830, 1081834, 1081838, 1083329, 1670222,
    1670419, 1675041, 1675231, 1675347, 1675397, 1675467, 1675845, 1675940,
    1676076, 1676152, 1676229, 1677086, 1677232, 1677419, 1677480, 1677561,
    1677641, 1677687, 1677735, 1677806, 1677923, 1677952, 1677994, 1678194,
    1678273, 1678362, 1679306, 1679848, 1679881, 1679916, 1679950, 1680052,
    1680142, 1680204, 1681280, 1681454, 1681503, 1681598, 1681715, 1681904,
    1682196, 1683072, 1683393, 1683496, 1683884, 1684069,
}
CENTRAL = {
    1077140, 1077144, 1077152, 1077607, 1077611, 1080674, 1080717, 1080737,
    1080755, 1080773, 1665098, 1665195, 1665282, 1665325, 1665399, 1665463,
    1672443, 1672569, 1672653, 1672775, 1672998, 1673109, 1673314, 1673396,
    1673669, 1673745, 1674175, 1674306, 1674359, 1674451, 1674500, 1674529,
    1674619, 1674695, 1674738, 1674808, 1674945, 1684969, 1685062,
}


def outline(shape):
    return [np.asarray(r.coords[:-1], dtype=int).ravel().tolist() for r in sh.get_rings(shape)]


def mccaffray_rooms(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level != '3':
        return vertices, order, common, plain

    align = master['alignment']
    project = projector(align)

    def shape(row):
        return sh.transform(project(row), lambda xy: drawing_xy(xy, align).astype(float))

    sections = sections_at(master, 400176, 7400, NORTH | CENTRAL, drawing_xy)
    # The curtain panel behind 03-2026 is continuous in the material cut.
    # The DWG swing and door footprint agree. Only cut the door's own host.
    door, = [d for d in master['doors'] if d['nativeElementId'] == 2478310]
    if door['hostWallNativeElementId'] != 1080717 or door['levelId'] != 400176:
        raise ValueError('Recheck the gallery door beside 03-2026.')
    cut = shape({'ringsFeet': [door['footprintFeet']]})
    sections[1080717] = sh.difference(sections[1080717], cut, grid_size=1)
    wall = sh.union_all(list(sections.values()), grid_size=1)
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    visitor = faces[~np.isin(np.arange(len(faces)) * 3, omit)]
    flat = visitor[(visitor[:, :, 1] == 25).all(1) & (visitor[:, :, 2].max(1) > 100000)]
    plates = sh.get_parts(horizontal(flat, 25, [PLATE]))
    previous = sh.union(horizontal(visitor[(visitor[:, :, 1] == 610).all(1)], 610, [WALL]),
                        horizontal(detail[(detail[:, :, 1] == 8010).all(1)], 8010, [WALL]), grid_size=1)
    parts = polygons(sh.difference(wall, previous, grid_size=1))
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    cap(parts, 8010, WALL)
    edge(parts, 7400, 8010, SIDE)

    barriers = sh.union(wall, previous, grid_size=1)

    def plate(x, z, area):
        p, = plates[sh.contains_xy(plates, x, z)]
        if abs(p.area - area * 1e6) > 10000:
            raise ValueError('Recheck the McCaffray work area and office finishes.')
        # Do not pick the paint under a wall or between two wall skins.
        exposed = sh.get_parts(sh.difference(p, barriers, grid_size=1))
        main, = exposed[sh.contains_xy(exposed, x, z)]
        return main

    # The visitor left two enclosed rooms as bare floor. Follow the
    # actual plates with their door reveals, excluding the utility closet.
    for name, p, top, side in [('03-2026', plate(61000, 134500, 16.16), 0xc9b9ed, 0xab9eca),
                               ('03-2029', plate(59600, 126000, 5.83), 0xf1f2f4, 0xcecfd0)]:
        cap(p, 8000, top)
        edge(p, 7425, 8000, side)
        x, z = p.representative_point().coords[0]
        rooms[name] = [600, outline(p), [round(x), round(z)]]

    # The 03-2034 hallway continues through this open suite. Only tint
    # walking height. Each numbered work area gets its own selection,
    # clipped to the visible floor around the shafts and partitions.
    shared = plate(60718, 113840, 81.70)
    cap(shared, 7426, WALK)
    names = {'03-2038', '03-2039', '03-2041', '03-2052'}
    for row in master['records']:
        if row['number'] in names and row['levelId'] == 400176:
            clipped = sh.intersection(shared, shape(row), grid_size=1)
            main, = [p for p in sh.get_parts(clipped) if p.area > 100000]
            rooms[row['number']] = [25, outline(main)]
    if not names.issubset(rooms):
        raise ValueError('Recheck the McCaffray work area numbers.')
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
