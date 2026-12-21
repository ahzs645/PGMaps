"""Reviewed curved facades and exterior doorways. Drawing coordinates in mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import SIDE, WALL, sections_at
from room_master import projector
from room_walls import polygons
from vestibules import polygon


ROTUNDA = (-23760, -8890)


# Door and host IDs, checked against the door swings in the registered plans.
# Include the neighbouring leaves of the same entrance bank. A sill here
# describes an opening only. Routing still requires an explicit walk-up.
DOORS = {
    '1': {
        -1000: {1974947: 1521243, 1964672: 1522174},
        0: {327843: 327839, 629151: 334463, 1836575: 325646, 1836726: 325646,
            1836914: 325646, 1837482: 325646, 307338: 307337, 307343: 307337},
        1000: {1500735: 1500732, 1501554: 1501553, 1514622: 1514621, 2445555: 2021202},
    },
    '2': {4400: {1327904: 1327368, 2345902: 401859, 481695: 481694, 1110808: 494921,
                 1609267: 435738, 2000214: 1513075, 1327297: 1327808, 1513750: 1513644}},
    '3': {9100: {1779399: 1778788}},
}


def openings(master, height, hosts, drawing_xy):
    project = projector(master['alignment'])
    spans = {}
    for door in master['doors']:
        key = door['nativeElementId']
        if key not in hosts:
            continue
        lid = door['levelId']
        level, = [n for n in master['nativeLevels'] if n['id'] == lid]
        if (round(level['elevationFeet'] * 304.8) != height or door['state'] != 'unmatched'
                or door['hostWallNativeElementId'] != hosts[key]):
            raise ValueError(f'Recheck the exterior opening at {key}.')
        footprint = project({'ringsFeet': [door['footprintFeet']]})
        q = drawing_xy(np.asarray(footprint.exterior.coords[:4]), master['alignment'])
        if np.linalg.norm(q[1] - q[0]) < np.linalg.norm(q[2] - q[1]):
            q = np.roll(q, -1, axis=0)
        a, b, c, d = q
        axis = sh.LineString([(a + d) / 2, (b + c) / 2])
        if not 900 < axis.length < 2100:
            raise ValueError(f'Recheck the width of door {key}.')
        spans[key] = axis
    if spans.keys() != hosts.keys():
        raise ValueError('Missing exterior door in the registered model.')
    return list(spans.values())


def band(centre, start, end, inner, outer):
    # Two degrees per chord keeps even the long McCaffray arc within 5 mm.
    angle = np.deg2rad(np.linspace(start, end, int(np.ceil((end - start) / 2)) + 1))
    unit = np.column_stack((np.cos(angle), np.sin(angle)))
    return sh.Polygon(np.rint(centre + np.vstack([unit * outer, unit[::-1] * inner])))


def arcs(level, height):
    """Separate the actual openings from the short gaps between curtain panels."""
    if level == '1' and height == 0:
        # Two tangential runs meet at a short straight return beside 03-011.
        yield (64238, 141227), 149.8, 177.5, 29456, 29746
        yield (48640, 158450), 134.1, 193.4, 9669, 9967
    if height not in (1000, 4400, 7400, 10400):
        return
    # The Rotunda centre is registered to the stair, including the shifted
    # Floor 4 sheet. The straight sides of the vestibule are outside the arc.
    yield ROTUNDA, 99.4, 228.1, 6243, 6493
    yield ROTUNDA, -21.9, 68.05, 6243, 6493
    if level != '1':
        yield ROTUNDA, 99.4, 225.1 if level == '2' else 206.1, 3946, 4196


def cut_walls(faces, y, mask, remove, cap, side, height):
    """Clip just the touched wall triangles. Never retire a whole run by its centre."""
    ids = np.flatnonzero(~remove & np.isin(faces[:, 0, 3], [WALL, SIDE])
                         & np.isin(faces[:, :, 1], [y, y + 610]).all(1))
    xy = faces[ids][:, :, [0, 2]]
    shapes = sh.convex_hull(sh.multipoints(xy))
    hit = sh.intersects(mask, shapes)
    ids, shapes = ids[hit], shapes[hit]
    remove[ids] = True
    tops = (faces[ids, :, 1] == y + 610).all(1)
    original = sh.union_all(shapes[tops], grid_size=1)
    remaining = sh.difference(original, mask, grid_size=1)
    cap(polygons(remaining), height + 610, WALL)
    # The two upright triangles of each side have the same plan line.
    lines = shapes[faces[ids, 0, 3] == SIDE]
    for part in sh.get_parts(sh.difference(sh.union_all(lines, grid_size=1), mask, grid_size=1)):
        if part.geom_type == 'LineString':
            for a, b in zip(part.coords, part.coords[1:]):
                side(a, b, height, height + 610, SIDE)
    return original


def join_returns(wall, cut, original):
    """Carry each straight return through the trimming margin to the new curve."""
    joints = [wall]
    for seam in sh.get_parts(sh.line_merge(cut.boundary.intersection(original))):
        if seam.length < 35:
            continue
        xy = np.asarray(seam.coords)
        ends = sh.get_point(sh.shortest_line(sh.points(xy), wall), -1)
        # Reach just into the new wall so millimetre rounding leaves no crack.
        target = xy + 1.04 * (sh.get_coordinates(ends) - xy)
        joints.append(sh.convex_hull(sh.multipoints(np.vstack([xy, target]))))
    return polygons(sh.union_all(joints, grid_size=1))


def ground_returns(master, drawing_xy, curves):
    """Follow the low wall sections, including the two closed bays behind 03-011."""
    keys = {291390, 291471, 690943, 691294, 691603, 691712, 708509, 708548}
    parts = sections_at(master, 311, 0, keys | {690769, 690892, 752192, 338156, 337947, 863143}, drawing_xy)
    # The two collinear pieces of the 03-015 / 03-011 divider stop at
    # opposite faces of an embedded post. Carry the same width across it.
    divider = sh.union(parts[690892], parts[690769]).convex_hull
    facade = sh.union_all([*curves, divider, *(parts[i] for i in sorted(keys))], grid_size=1)
    # Only the short return and reverse curve close these pockets. Stop at
    # the actual office wall, preserving the room and its 140 mm divider.
    pockets = [sh.Polygon(r) for p in sh.get_parts(facade) for r in p.interiors
               if sh.Polygon(r).area > 10000]
    if sorted(round(g.area / 10000) for g in pockets) != [38, 57]:
        raise ValueError('Recheck the two closed bays beside 03-011.')
    # The jambs at 07-100 and both side walls meet the posts. Neither
    # door crosses the diagonal wall shared with the Quiet Study Room.
    return sh.union_all([facade, *pockets, parts[752192], parts[338156],
                         parts[337947], parts[863143]], grid_size=1)


def vestibule_returns(master, drawing_xy, cap):
    """The cross wall at 04-245 ends on the side of the vestibule, beside the boxed bay."""
    door, = [d for d in master['doors'] if d['nativeElementId'] == 2092621]
    if door['levelId'] != 694 or door['hostWallNativeElementId'] != 2092543:
        raise ValueError('Recheck the vestibule at 04-245.')
    footprint = projector(master['alignment'])({'ringsFeet': [door['footprintFeet']]})
    opening = sh.Polygon(drawing_xy(np.asarray(footprint.exterior.coords), master['alignment']))
    # Continue the passage under the raised panel when the flat sill is hidden.
    cap(opening, 4424, 0xdcebf2)
    keys = {2089649, 2092543, 492728, 2092321, 2089584, 2089559, 2092278}
    parts = sections_at(master, 694, 4400, keys, drawing_xy)
    jamb, = [g for g in sh.get_parts(parts.pop(492728)) if g.distance(opening) < 150]
    wall = sh.union_all([*parts.values(), jamb], grid_size=1)
    return sh.difference(wall, opening, grid_size=1)


def rotunda_landings(height):
    # The plan cut closes the ends of the slab with radial faces. The
    # incoming stair actually meets the floor at 103 degrees and the
    # next flight starts at 206. Preserve both longitudinal guards. The
    # fourth floor has no landing here, so its well must stay enclosed.
    if height not in (4400, 7400):
        return sh.Polygon()
    return sh.union_all([band(ROTUNDA, angle - 3, angle + 3, 4030, 6390)
                         for angle in (103, 206)], grid_size=1)


def meeting_room(faces, detail, rooms, cells, hidden, replaced, cap, edge):
    # 03-015's former top follows an eight metre facade cavity behind
    # 03-021. End at the continuation of the transverse partition.
    height, rings = rooms['03-015'][:2]
    old = polygon(rings)
    q = np.array(old.exterior.coords[:-1], dtype=int)
    i, = np.flatnonzero((q == [37257, 152068]).all(1))
    j, = np.flatnonzero((q == [37013, 152469]).all(1))
    wall = sh.LineString([q[i-1], q[i] + (q[i] - q[i-1])])
    corner = wall.intersection(sh.LineString(q[i+1:j+1]))
    room = sh.Polygon(np.vstack([q[:i], np.rint(corner.coords), q[j:]]))
    if height != 1600 or not room.is_valid or not 3200000 < old.area - room.area < 3600000:
        raise ValueError('Recheck the end of the divider behind 03-015.')
    for source, remove, base in ((faces, hidden, 1000), (detail, replaced, 0)):
        ids = np.flatnonzero(~remove & np.isin(source[:, 0, 3], [0xffdb95, 0xdabb7e])
                             & np.isin(source[:, :, 1], [base + 25, base + 600]).all(1))
        xy = source[ids][:, :, [0, 2]]
        remove[ids[sh.contains_xy(old.buffer(15), *xy.mean(1).T)]] = True
    centre = [round(room.centroid.x), round(room.centroid.y)]
    outline = [np.asarray(room.exterior.coords[:-1], int).ravel().tolist()]
    rooms['03-015'] = [height, outline, centre]
    index, = [i for i, (x, y, z, colour, *_) in enumerate(cells)
              if y == 1025 and colour == 0xffdb95 and sh.contains_xy(old, x, z)]
    cells[index] = [centre[0], 1025, centre[1], 0xffdb95, outline]
    cap(room, 25, 0xffdb95)
    cap(room, 600, 0xffdb95)
    edge(room, 25, 600, 0xdabb7e)
    # Show the closed cavity as neutral construction, with no pick surface.
    cavity = sh.difference(old, room, grid_size=1)
    cap(cavity, 600, WALL)
    edge(cavity, 25, 600, SIDE)


def facade_details(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level == 'B':
        return vertices, order, common, plain
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, side, edge = mesh_writer(points, extra)
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    replaced = np.zeros(len(detail), dtype=bool)
    hidden = np.zeros(len(faces), dtype=bool)
    hidden[np.array(omit, dtype=int) // 3] = True
    prior = hidden.copy()
    base = {'1': -1000, '2': 4400, '3': 7400, '4': 10400}[level]
    if level == '1':
        meeting_room(faces, detail, rooms, cells, hidden, replaced, cap, edge)
        # The visitor puts the landmark label on the boundary with 04-133.
        height, shape = rooms['04-124'][:2]
        if not sh.contains_xy(polygon(shape), *ROTUNDA):
            raise ValueError('Recheck the centre of the Rotunda.')
        rooms['04-124'] = [height, shape, list(ROTUNDA)]
    for height in sorted({base, *DOORS.get(level, {})}):
        axes = openings(master, height, DOORS.get(level, {}).get(height, {}), drawing_xy)
        cuts = [sh.set_precision(axis.buffer(310, cap_style='flat'), 1) for axis in axes]
        walls = []
        for centre, start, end, inner, outer in arcs(level, height):
            cut = band(centre, start, end, inner - 240, outer + 280)
            walls.append((band(centre, start, end, inner, outer), cut))
            cuts.append(cut)
        clear = rotunda_landings(height)
        returns = sh.Polygon()
        if height == 0:
            # Remove the old stepped joint before joining the two curves
            # with the measured short return rather than projecting it twice.
            clear = sh.box(38200, 155600, 39300, 156550)
            returns = ground_returns(master, drawing_xy, [wall for wall, _ in walls])
            returns = sh.difference(returns, sh.union_all(cuts[:len(axes)]), grid_size=1)
        elif height == 4400:
            returns = vestibule_returns(master, drawing_xy, cap)
        mask = sh.union_all([*cuts, clear, returns], grid_size=1)
        if mask.is_empty:
            continue
        sh.prepare(mask)
        original = sh.union_all([
            cut_walls(faces, height - base, mask, hidden, cap, side, height),
            cut_walls(detail, height, mask, replaced, cap, side, height),
        ], grid_size=1)
        seams = sh.difference(original, clear, grid_size=1)
        cap_wall = [join_returns(wall, cut, seams) for wall, cut in walls]
        if not returns.is_empty:
            cap_wall = [sh.union_all([*cap_wall, returns], grid_size=1)]
        for wall in cap_wall:
            cap(wall, height + 610, WALL)
            edge(wall, height, height + 610, SIDE)
        for axis, cut in zip(axes, cuts):
            for jamb in sh.get_parts(sh.line_merge(cut.boundary.intersection(original))):
                for a, b in zip(jamb.coords, jamb.coords[1:]):
                    side(a, b, height, height + 610, SIDE)
            panel = sh.set_precision(axis.buffer(75, cap_style='flat'), 1)
            cap(panel, height + 610, 0x83b9eb)
            edge(panel, height, height + 610, 0x83b9eb)
    omit.extend((3 * np.flatnonzero(hidden & ~prior)).tolist())
    kept = np.reshape(order[:common], (-1, 3))[~replaced].ravel().tolist()
    size = len(kept) + len(extra)
    return list(points), kept + extra + order[common:], size, plain + size - common
