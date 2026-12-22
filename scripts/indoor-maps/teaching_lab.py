"""Teaching Laboratory cutaway, checked against the 08 Tea Lab sheets.

The DWG swings are drawing evidence only. None of these unmatched native
doors authorizes new routes between the rooms, stairs or lab spaces.
"""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, WALK
from room_master import projector
from room_walls import horizontal


# Native element, host wall and leaf span in mm. The four one-metre-deep
# cuts belong to a single leaf each. The depth is not the opening width.
PASSAGES = {
    '2': {2463762: (2463683, 1134), 2033794: (2033793, 1727)},
    '3': {1505914: (1505913, 887), 2042015: (2042014, 903), 2315416: (2315413, 1129),
          2033140: (2033139, 1728)},
    '4': {2034048: (2034047, 1727)},
}
LAB_DOORS = {1996762: (1513710, 1198), 1998631: (1513713, 1198)}
HEIGHTS = {'1': (1487816, 1000), '2': (694, 4400), '3': (400176, 7400), '4': (402367, 10400)}


def thresholds(master, level, drawing_xy):
    lid, _ = HEIGHTS[level]
    wanted = PASSAGES.get(level, {}) | (LAB_DOORS if level == '2' else {})
    project = projector(master['alignment'])
    for door in master['doors']:
        key = door['nativeElementId']
        if key not in wanted:
            continue
        host, width = wanted.pop(key)
        if (door['state'] != 'unmatched' or door['levelId'] != lid or door['hostWallNativeElementId'] != host):
            raise ValueError(f'Recheck the Teaching Lab door at {key}.')
        ring = project({'ringsFeet': [door['footprintFeet']]})
        a, b, c, d = drawing_xy(np.array(ring.exterior.coords[:4]), master['alignment'])
        # First edge is parallel to the door. The two lab-to-lab doors have
        # wider rough cuts. Their measured jambs leave 1198 mm clear.
        start, end = (a+d)/2, (b+c)/2
        length = np.linalg.norm(end-start)
        if abs(length - (1350 if key in LAB_DOORS else width)) > 3:
            raise ValueError(f'Recheck the Teaching Lab door width at {key}.')
        half = (end-start) * (width / (2*length))
        centre = (start+end)/2
        axis = sh.LineString([centre-half, centre+half])
        yield key, sh.set_precision(axis.buffer(75, cap_style='flat'), 1), sh.Polygon([a, b, c, d])
    if wanted:
        raise ValueError('Teaching Lab openings are missing from the master.')


def storage(faces, rooms, cap, edge):
    # The bay beside vestibule 08-217 is closed on the DWG. Its neutral
    # plate already follows the jambs and the return at the outer wall.
    flat = faces[(faces[:, :, 1] == 25).all(1) & (faces[:, 0, 3] == PLATE)
                 & (faces[:, :, 0].min(1) < -7000) & (faces[:, :, 0].max(1) > -13000)
                 & (faces[:, :, 2].min(1) < -77000) & (faces[:, :, 2].max(1) > -83000)]
    plate, = [p for p in sh.get_parts(horizontal(flat, 25)) if sh.contains_xy(p, -8907, -80053)]
    if not 10.26e6 < plate.area < 10.28e6 or '08-219' in rooms:
        raise ValueError('Recheck the storage room beside 08-217.')
    cap(plate, 5000, 0xf1f2f4)
    edge(plate, 4425, 5000, 0xcecfd0)
    outline = [np.asarray(r.coords[:-1], dtype=int).ravel().tolist() for r in sh.get_rings(plate)]
    rooms['08-219'] = [600, outline]


def teaching_lab(level, master, faces, omit, vertices, order, common, plain, rooms, cells,
                 drawing_xy, mesh_writer, frames, room_sills):
    if level not in HEIGHTS:
        return vertices, order, common, plain
    _, height = HEIGHTS[level]
    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    _, top, _, rim = mesh_writer(points, frames['indices'])
    _, sill, _, _ = mesh_writer(points, room_sills)

    # Like the Agora shaft, the lift remains a recess. Match the actual
    # visitor deck hole at each stop and keep the lobby and jambs above it.
    y = 2005 if level == '1' else 5
    deck = faces[(faces[:, :, 1] == y).all(1) & (faces[:, 0, 3] == PLATE)
                 & (faces[:, :, 0].min(1) < 2500) & (faces[:, :, 0].max(1) > -9500)
                 & (faces[:, :, 2].min(1) < -67500) & (faces[:, :, 2].max(1) > -81000)]
    wells = [sh.Polygon(r) for p in sh.get_parts(horizontal(deck, y)) for r in p.interiors]
    shaft, = [p for p in wells if sh.contains_xy(p, -3000, -73900)]
    expected = 6.42 if level == '1' else 9.34
    if abs(shaft.area / 1e6 - expected) > .03:
        raise ValueError('Recheck the Teaching Lab lift cut.')
    cap(shaft, height - 10, 0xaac3ce)
    edge(shaft, height - 10, height + 5, 0x819ba9)

    if level == '2':
        storage(faces, rooms, cap, edge)
        # The crossed bay above 08-233 has no separate native region here.
        well = sh.Polygon([(1687, -81350), (4910, -82288), (5795, -79251), (2567, -78310)])
        cap(well, height + 28, 0xaac3ce)
    elif level in ('3', '4'):
        # The X on the DWG coincides with a closed, unassigned region on
        # a floor plate. Use that level's own wall faces. The drawing
        # establishes neither a shaft cut nor a room that can be entered.
        lid, _ = HEIGHTS[level]
        native, = [n for n in master['nativeExploreMapping']['levels'] if n['levelId'] == lid]
        align = master['alignment']
        project = projector(align)
        closed = [sh.transform(project(r), lambda xy: drawing_xy(xy, align)).buffer(0)
                  for r in native['regions'] if not r['roomKeys'] and not r['nativeDoorIds']
                  and r['nativeFloorIds'] and 110 < r['areaSquareFeet'] < 120]
        well, = [p for p in closed if sh.contains_xy(p, 3700, -80300)]
        cap(well, height + 28, 0xaac3ce)
    for key, panel, opening in thresholds(master, level, drawing_xy):
        if key in LAB_DOORS:
            sill(panel, height + 43, 0x9ecbf1)
            continue
        # Continue the two corridor finishes across the deep reveal. The
        # sill stays in both modes and only the raised panel is optional.
        cap(opening, height + 24, WALK)
        cap(panel, height + 43, 0x9ecbf1)
        top(panel, height + 600, 0x9ecbf1)
        rim(panel, height + 43, height + 600, 0x84abcb)
    order[common:common] = extra
    return list(points), order, common + len(extra), plain + len(extra)
