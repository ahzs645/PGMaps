"""McCaffray stair and bridge cutaway repairs. All coordinates in drawing mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import WALL, SIDE, sections_at
from facade_details import cut_walls
from room_master import projector
from room_walls import horizontal, polygons


RAIL, POST = 0x305465, 0x517485
UP = (0xbdd5c9, 0xc8ded2)
DOWN = (0xbcd7d0, 0x90b6ae)

# A section taken at the edge of a slab can close the end of a run. Cut
# only across the width of the actual stair, leaving both returns intact.
LANDINGS = {
    '2': [((45733, 121840), (46430, 120569)),  # 03-S102, east branch
          ((43591, 123538), (44455, 123286))],  # south branch
    '3': [((51937, 176330), (52713, 178993)),  # 03-S201
          ((44399, 129306), (44758, 130511)),  # 03-S203 arrival
          ((44342, 130517), (44728, 131845))],  # departure alongside
}


def open_landings(level, h, faces, hidden, detail, replaced, cap, side):
    cuts = [sh.LineString(pair).buffer(250, cap_style='square') for pair in LANDINGS[level]]
    mask = sh.union_all(cuts, grid_size=1)
    original = sh.union(cut_walls(faces, 0, mask, hidden, cap, side, h),
                        cut_walls(detail, h, mask, replaced, cap, side, h), grid_size=1)
    if any(cut.intersection(original).area < 40000 for cut in cuts):
        raise ValueError('Recheck the stair mouths in Building 03.')
    for seam in sh.get_parts(mask.boundary.intersection(original)):
        if seam.geom_type == 'LineString':
            for a, b in zip(seam.coords, seam.coords[1:]):
                side(a, b, h, h + 610, SIDE)


def south_return(level, faces, hidden):
    # Keep the complete upward flight here. Its return is directly above
    # the incoming stair. The generic overhead mask clips it mid-flight.
    stairs = np.flatnonzero(hidden & np.isin(faces[:, 0, 3], [*UP, 0xa8bbb1, 0x9fb3a9]))
    x, z = faces[stairs][:, :, [0, 2]].mean(1).T
    back = stairs[(47000 < x) & (x < 54000) & (175000 < z) & (z < 181000)]
    if len(back) != {'2': 48, '3': 198}[level]:
        raise ValueError('Recheck the return flight at 03-S101 / 03-S201.')
    hidden[back] = False


def intermediate_landing(master, detail, cap, edge):
    # Two short flights at 03-S102 meet the same intermediate slab. Draw
    # its part between the three tread ends in the local incoming plane.
    slab, = (p for p in master['walkingSupport']['floors'] if p['nativeElementId'] == 1426532)
    support = projector(master['alignment'])(slab)
    ends = detail[np.isin(detail[:, 0, 3], DOWN) & (detail[:, :, 1] == 3000).all(1)]
    x, z = ends[:, :, [0, 2]].mean(1).T
    ends = ends[(42500 < x) & (x < 46000) & (118000 < z) & (z < 122000)]
    limits = sh.multipoints(ends[:, :, [0, 2]].reshape(-1, 2)).convex_hull
    landing = sh.intersection(limits, support, grid_size=1)
    landing = polygons(sh.difference(landing, horizontal(ends, 3000), grid_size=1))
    if round(slab['elevationFeet'] * 304.8) != 3000 or not 2e6 < landing.area < 6e6:
        raise ValueError('Recheck the split landing beside 03-S102.')
    cap(landing, 3000, DOWN[0])
    edge(landing, 2950, 3000, 0x628d87)


def handrail(a, b, add, edge):
    """A 50 mm rail with upright posts matching the native handrails."""
    x, y, z = a
    u, v, w = b
    axis = np.array([u - x, w - z], dtype=float)
    length = np.linalg.norm(axis)
    offset = np.rint(25 * np.array([-axis[1], axis[0]]) / length).astype(int)
    first = np.array([x, y + 1100, z])
    last = np.array([u, v + 1100, w])
    half = np.array([offset[0], 0, offset[1]])
    band = [first - half, first + half, last + half, last - half]
    down = np.array([0, 50, 0])
    add([band[0], band[1], band[2]], RAIL)
    add([band[0], band[2], band[3]], RAIL)
    for p, q in zip(band, band[1:] + band[:1]):
        add([p, q, p - down], RAIL)
        add([q, q - down, p - down], RAIL)
    # A pitched rail follows the nosings. Its posts continue down to
    # the step surface between them.
    sink = 190 if y != v else 0
    for x, y, z in np.rint(np.linspace(a, b, int(np.ceil(length / 200)) + 1)).astype(int):
        edge(sh.box(x - 12, z - 12, x + 13, z + 13), y - sink, y + 1050, POST)


# Inner stringers and intermediate turn, following the two measured runs.
STRINGERS = {
    2349441: [(44421, 0, 130787), (43270, 1313, 131122), (43186, 1313, 130834), (44721, 3000, 130387)],
    2354630: [(69527, 0, 108427), (68899, 1364, 106272), (69251, 1364, 106428), (70024, 3000, 109083)],
}


def upper_flights(level, master, drawing_xy, add, cap, side, edge):
    # Inferred display only. Both upper wells match the stair below and
    # retain a top guard across its lower lane. 03-S304 also shows treads
    # in the upper plan. Revit has no higher run for either stair. Repeat
    # the measured 3 m profile without creating a route or room.
    project = projector(master['alignment'])
    for key, rail in STRINGERS.items():
        base = 4400 if level == '2' else 7400
        # The narrower upper well at 03-S303 is 110 mm farther south
        # across the run. Keep the full tread width between its jambs.
        dx, dz = (32, 110) if key == 2349441 and level != '2' else (0, 0)
        rail = [(x + dx, y + base, z + dz) for x, y, z in rail]
        if level == '4':
            # Meet the existing guard over the short flight. The final
            # stretch beside 03-S304 continues level along the landing.
            end = (44794, 10400, 130604) if key == 2349441 else (69843, 10400, 108490)
            if key == 2349441:
                rail.append(end)
            else:
                rail.insert(-1, end)
        for a, b in zip(rail, rail[1:]):
            handrail(a, b, add, edge)
        if level == '2':
            continue
        flight, = (f for f in master['stairDisplay']['sourceFlights'] if f['stairElementId'] == key)
        run, = flight['runs']
        treads = flight['treads']
        if (len(treads) != (15 if key == 2349441 else 21) or
                [round(run[k] * 304.8) for k in ('bottomElevationFeet', 'topElevationFeet')] != [4400, 7400]):
            raise ValueError('Recheck the measured McCaffray stair profiles.')
        previous = base
        for i, step in enumerate(treads):
            shape = project({'ringsFeet': [step['ringFeet']]})
            shape = sh.transform(shape, lambda xy: drawing_xy(xy, master['alignment']) + [dx, dz])
            y = 3000 + round(step['elevationFeet'] * 304.8)
            cap(shape, y, (UP if level == '3' else DOWN)[i % 2])
            edge(shape, previous, y, 0xa8bbb1 if level == '3' else 0x628d87)
            previous = y
        # The source ends at the final tread below the receiving slab.
        # Close the riser at its outer edge without capping the landing.
        lip = np.array(shape.exterior.coords[:-1])
        direction = np.subtract(rail[3], rail[2])[[0, 2]]
        a, b = lip[np.argsort(lip @ direction)[-2:]]
        if not 1100 < np.linalg.norm(a - b) < 1250:
            raise ValueError('Recheck the width of the final McCaffray step.')
        side(a, b, y, base + 3000, 0xa8bbb1 if level == '3' else 0x628d87)


# Where room faces stop 125–155 mm short of the measured guard end,
# continue the rail to the wall. The two longer ends meet boxed piers.
EXTENSIONS = {
    '3': [(47594, 133962, 47540, 133776), (56053, 131500, 56015, 131371),
          (49050, 145422, 48901, 145465), (53644, 153210, 53498, 153252),
          (60986, 141937, 61106, 141902), (62901, 148566, 63034, 148527)],
    '4': [(49263, 146174, 49114, 146217), (47341, 139571, 47192, 139614),
          (59274, 136098, 59400, 136061), (61196, 142700, 61322, 142663),
          (50966, 152027, 50818, 152070), (61273, 150980, 61402, 150942),
          (62899, 148554, 63026, 148516)],
}


def bridge_guards(level, master, h, drawing_xy, faces, detail, cap, edge, add):
    # Guard segments end at two boxed piers. Follow the four registered
    # sides of each pier and join the remaining short gap to the post.
    lid = 400176 if level == '3' else 402367
    ids = ((724812, 724813, 724814, 724815), (724826, 724827, 724828, 724829))
    # The two ends by doors on Floor 4 abut jambs. Use those sections
    # to keep both door swings clear.
    walls = ({405753, 1687696, 1687746, 1687791} if level == '3' else
             {407411, 407412, 1071401, 488504, 488505, 1072019, 1069874, 1069568})
    cuts = sections_at(master, lid, h, set(ids[0] + ids[1]) | walls, drawing_xy)
    for group in ids:
        pier = sh.union_all([cuts[n] for n in group], grid_size=1).convex_hull
        if not 560000 < pier.area < 680000:
            raise ValueError('Recheck the two McCaffray bridge piers.')
        cap(pier, h + 610, WALL)
        edge(pier, h, h + 610, SIDE)
    # Exposed wall sections around the stair void, excluding anything
    # already furnished as a cut wall or a raised room on the map.
    if level == '3':
        # The paired faces and end return enclose one continuous wall.
        return_wall = sh.union_all([cuts[n] for n in (1687696, 1687746, 1687791)]).convex_hull
        boundary = sh.union(cuts[405753], return_wall, grid_size=1)
    else:
        boundary = sh.union_all([cuts[n] for n in sorted(walls)], grid_size=1)
    for triangles, base in [(faces, 0), (detail, h)]:
        region = ((triangles[:, :, 1].min(1) >= base + 595) & (triangles[:, :, 1].max(1) <= base + 630))
        candidates = sh.polygons(triangles[region][:, :, [0, 2]])
        current = sh.union_all(candidates[sh.intersects(boundary, candidates)], grid_size=1)
        boundary = polygons(sh.difference(boundary, current, grid_size=1))
    cap(boundary, h + 610, WALL)
    edge(boundary, h, h + 610, SIDE)
    for x, z, u, v in EXTENSIONS[level]:
        handrail((x, h, z), (u, h, v), add, edge)


def mccaffray_stairs(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level not in ('2', '3', '4'):
        return vertices, order, common, plain
    h = {'2': 4400, '3': 7400, '4': 10400}[level]
    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    add, cap, side, edge = mesh_writer(points, extra)
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    replaced = np.zeros(len(detail), dtype=bool)
    hidden = np.zeros(len(faces), dtype=bool)
    hidden[np.array(omit, dtype=int) // 3] = True
    if level in LANDINGS:
        prior = hidden.copy()
        south_return(level, faces, hidden)
        open_landings(level, h, faces, hidden, detail, replaced, cap, side)
        omit[:] = [i for i in omit if hidden[i // 3]]
        omit.extend((3 * np.flatnonzero(hidden & ~prior)).tolist())
    if level == '2':
        intermediate_landing(master, detail, cap, edge)
    else:
        bridge_guards(level, master, h, drawing_xy, faces[~hidden], detail[~replaced], cap, edge, add)
    upper_flights(level, master, drawing_xy, add, cap, side, edge)
    kept = np.reshape(order[:common], (-1, 3))[~replaced].ravel().tolist()
    size = len(kept) + len(extra)
    return list(points), kept + extra + order[common:], size, plain + size - common
