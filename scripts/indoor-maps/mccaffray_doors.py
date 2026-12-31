"""McCaffray openings missing from the visitor's connected-door list.

The four CJMH sheets number the floors 0..3. These are app floors 2..4.
All IDs below have a door swing in the DWG and a registered Revit footprint.
Display only. An unmatched native element is not a new route or entrance.
"""

import numpy as np
import shapely as sh

from circulation_surfaces import LEVELS, SIDE, WALK, WALL, sections_at
from facade_details import cut_walls
from room_master import projector
from room_walls import polygons


# Native door -> host. The second outer and inner pairs at 03-1052
# continue the bank already present to their north.
EXTERIOR = 1425135
PASSAGES = {1425511, 723098}
OPENINGS = {
    '2': {
        EXTERIOR: 1425129, 1425511: 1425500,  # 03-1052
        723098: 656935,  # inner door of 03-1101
        908736: 735322, 908970: 644656, 2354102: 909445, 2354152: 644656,  # 03-1042..44
        2406157: 658886, 662426: 647325,  # 03-1004 and the 03-1022 file room
    },
    '3': {
        1661533: 1078127, 1659663: 1658765, 1668242: 1668216, 1667333: 1667203,
        1078738: 1077710, 2478310: 1080717, 1682767: 1680204,
    },
    '4': {
        1709841: 1069353, 1709873: 1069373, 1707429: 1707303, 2410648: 2410582,
        2419165: 2418991, 1127653: 1127624, 1127713: 1127624,
    },
}


def clear_axes(master, level, walls, drawing_xy):
    """Use the opening between jambs, not the rough width including the frame."""
    expected = OPENINGS[level]
    project = projector(master['alignment'])
    axes = {}
    for door in master['doors']:
        key = door['nativeElementId']
        if key not in expected:
            continue
        host = door['hostWallNativeElementId']
        if door['levelId'] != LEVELS[level][0] or expected[key] != host or door['state'] != 'unmatched':
            raise ValueError(f'Recheck the McCaffray door at {key}.')
        # The first native edge is across the leaf, even in the deep
        # reveal at 03-2026 where the other edge is longer.
        ring = project({'ringsFeet': [door['footprintFeet']]})
        a, b, c, d = drawing_xy(np.array(ring.exterior.coords[:4]), master['alignment'])
        axis = sh.LineString([(a + d) / 2, (b + c) / 2])
        # The curtain-wall pairs and the deep reveal have an unbroken
        # low section. Their registered footprints span the opening.
        if key not in (EXTERIOR, 1425511, 2478310):
            axis, = [part for part in sh.get_parts(axis.difference(walls[host]))
                     if part.distance(axis.centroid) < 2]
        if not 590 < axis.length < 1800:
            raise ValueError(f'Recheck the clear width at {key}.')
        axes[key] = axis
    if axes.keys() != expected.keys():
        raise ValueError('Missing reviewed McCaffray door.')
    return axes


def mccaffray_doors(level, master, faces, omit, vertices, order, common, plain, rooms, cells,
                     drawing_xy, mesh_writer, frames, room_sills):
    if level not in OPENINGS:
        return vertices, order, common, plain
    lid, h = LEVELS[level]
    wanted = set(OPENINGS[level].values())
    if level == '2':
        wanted.update({710235, 1425303, 722460, 722948, 735114, 734710, 644769})
    sections = sections_at(master, lid, h, wanted, drawing_xy)
    axes = clear_axes(master, level, sections, drawing_xy)
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, side, edge = mesh_writer(points, extra)
    _, panel, _, panel_edge = mesh_writer(points, frames['indices'])
    _, sill, _, _ = mesh_writer(points, room_sills)
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    replaced = np.zeros(len(detail), bool)
    hidden = np.zeros(len(faces), bool)
    hidden[np.array(omit, dtype=int) // 3] = True
    if level == '2':
        # The old visitor facade steps outward by 370 mm just south of
        # the first exit. Remove that return or it blocks the second pair.
        outer = sh.LineString([(39065, 126061), (40120, 129682)])
        inner = sh.LineString([(62949, 174880), (65099, 174254)])
        strip = outer.buffer(540, cap_style='flat').union(inner.buffer(330, cap_style='flat'))
        before = hidden.copy()
        cut_walls(faces, 0, strip, hidden, cap, side, h)
        cut_walls(detail, h, strip, replaced, cap, side, h)
        # Trim the corridor paint that had extended to the displaced wall.
        outside = sh.Polygon([(38993, 126082), (38737, 126157), (39853, 129993),
                              (39997, 129951), (39936, 129740), (40048, 129703)])
        ids = np.flatnonzero(~hidden & (faces[:, 0, 3] == WALK) & (faces[:, :, 1] == 25).all(1))
        tops = sh.polygons(faces[ids][:, :, [0, 2]])
        cut = sh.intersects(tops, outside) & (sh.area(tops) > 0)
        hidden[ids[cut]] = True
        remaining = sh.difference(sh.union_all(tops[cut], grid_size=1), outside, grid_size=1)
        cap(polygons(remaining), h + 25, WALK)
        omit.extend((3 * np.flatnonzero(hidden & ~before)).tolist())
        # The north half of the interior bank already has its own
        # switchable panel and jambs. Keep only the southern section.
        south = sh.LineString([(41916, 126455), (42642, 128948)]).buffer(180, cap_style='flat')
        sections[1425500] = sh.intersection(sections[1425500], south, grid_size=1)
    # The gallery and north office repairs already supply these jambs.
    for key in (1080717, 1680204, 1127624):
        sections.pop(key, None)

    # Keep existing room blocks and walls. Avoid a second end face on
    # the panel joint by leaving a 3 mm reveal on the cut.
    cuts = sh.union_all([a.buffer(360, cap_style='flat') for a in axes.values()], grid_size=1)
    jambs = sh.union_all(list(sections.values()), grid_size=1)
    jambs = jambs.difference(cuts.buffer(3, join_style='mitre'))
    nearby = jambs.envelope.buffer(5)
    blockers = []
    for source, retired, base in ((faces, hidden, 0), (detail, replaced, h)):
        top = source[~retired & np.isin(source[:, 0, 1], [base + 600, base + 610])
                     & (np.ptp(source[:, :, 1], axis=1) == 0)]
        tris = sh.polygons(top[:, :, [0, 2]])
        blockers.extend(tris[sh.intersects(tris, nearby)])
    walls = polygons(sh.difference(jambs, sh.union_all(blockers, grid_size=1), grid_size=1))
    cap(walls, h + 610, WALL)
    edge(walls, h, h + 610, SIDE)
    for key, axis in axes.items():
        strip = sh.set_precision(axis.buffer(75, cap_style='flat'), 1)
        if key == EXTERIOR:
            cap(strip, h + 610, 0x83b9eb)
            edge(strip, h, h + 610, 0x83b9eb)
        elif key in PASSAGES:
            cap(strip, h + 43, 0x9ecbf1)
            panel(strip, h + 600, 0x9ecbf1)
            panel_edge(strip, h + 43, h + 600, 0x84abcb)
        else:
            sill(strip, h + 43, 0x9ecbf1)
    kept = np.reshape(order[:common], (-1, 3))[~replaced].ravel().tolist()
    end = len(kept) + len(extra)
    return list(points), kept + extra + order[common:], end, plain + end - common
