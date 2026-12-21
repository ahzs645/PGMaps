"""Upper stair openings and drop protection in the cutaway. Drawing mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import LEVELS, SIDE, WALK, WALL, sections_at
from facade_details import cut_walls
from vestibules import polygon


# Three whole 190 mm visitor edge boxes across descending stairs. The
# registered wall cuts and stair plans leave these approaches open.
CROSSBARS = {
    '3': {
        '08-S301': [(5644, -61400), (4695, -57530)],
        '08-S304': [(-17996, -128494), (-18773, -131164)],
    },
    '4': {'04-S402': [(-14670, 37347), (-15114, 35828)]},
}

# Inferred guards along exposed landing lips. Follow each offset in the
# slab, not the outline of the stair room. Stop at the upper flight or the
# existing guard. Where the inner rail is also missing, continue down the
# tread ends to the turning landing (x, z, drop from the upper floor).
GUARDS = {
    '3': {
        '05-S301': ([(48288, 20741), (50051, 21239)], (49184, 24311, 1500)),
        '08-S301': ([(4722, -57686), (5194, -59656)], (8446, -58859, 1500)),
        '08-S304': ([(-18747, -131073), (-18446, -130116)], (-21593, -128818, 1500)),
        '10-S304': ([(-2889, -185550), (-1495, -185156), (-1324, -185762),
                    (-1160, -185906)], (-504, -188228, 1350)),
    },
    '4': {
        '10-S401': ([(-21432, -148377), (-22826, -148771), (-23321, -147019), (-23708, -147283)], None),
        '10-S403': ([(23461, -191440), (22070, -191035), (21903, -191610), (21758, -191772)], None),
    },
}


def unblock(faces, hidden, axis, name):
    # Identify the two top triangles, then take just the sides and base
    # sharing their four corners. Keep any adjacent jamb in the same band.
    ids = np.flatnonzero(~hidden & np.isin(faces[:, 0, 3], [WALL, SIDE])
                         & np.isin(faces[:, :, 1], [0, 610]).all(1))
    xy = faces[ids][:, :, [0, 2]]
    band = sh.LineString(axis).buffer(100, cap_style='square')
    near = sh.contains_xy(band, xy[:, :, 0], xy[:, :, 1]).all(1)
    ids, xy = ids[near], xy[near]
    top = xy[(faces[ids, :, 1] == 610).all(1)]
    corners = np.unique(top.reshape(-1, 2), axis=0)
    box = ids[(xy[:, :, None, :] == corners).all(3).any(2).all(1)]
    if len(top) != 2 or len(corners) != 4 or len(box) != 12:
        raise ValueError(f'Recheck the visitor crossbar at {name}.')
    hidden[box] = True


def sloping_rail(start, landing, height, add, edge):
    """Follow the inner edge of the upper flight to its intermediate landing."""
    x, z, drop = landing
    a, b = np.array(start), np.array([x, z])
    direction = b - a
    length = np.linalg.norm(direction)
    normal = np.array([-direction[1], direction[0]]) * (25 / length)
    # The handrail is 50 mm square, matching the adjoining model rail.
    rings = []
    for p, y in [(a, height + 1100), (b, height + 1100 - drop)]:
        rings.append([(round(u), h, round(v)) for (u, v), h in [
            (p + normal, y), (p - normal, y), (p - normal, y - 50), (p + normal, y - 50)]])
    first, last = rings
    for i in range(4):
        add((first[i-1], first[i], last[i]), 0x305465)
        add((first[i-1], last[i], last[i-1]), 0x305465)
    add((last[0], last[1], last[2]), 0x305465)
    add((last[0], last[2], last[3]), 0x305465)
    for fraction in np.linspace(0, 1, int(np.ceil(length / 200)) + 1)[1:]:
        x, z = np.rint(a + fraction * direction).astype(int)
        base = height - round(drop * fraction)
        # Sink the post to the step below the pitch line.
        edge(sh.box(x - 12, z - 12, x + 13, z + 13), base - 155, base + 1050, 0x517485)


def stair_guards(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level not in LEVELS:
        return vertices, order, common, plain
    lid, height = LEVELS[level]
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    add, cap, side, edge = mesh_writer(points, extra)
    hidden = np.zeros(len(faces), dtype=bool)
    hidden[np.array(omit, dtype=int) // 3] = True
    before = hidden.copy()

    # Two visitor stair rooms have a solid raised above the landing. Keep
    # the underlying floor, the selection exclusions and all stair faces.
    if level in ('1', '2'):
        number, y, count = ('04-S102', 1600, 35) if level == '1' else ('10-S204', 600, 34)
        landing = polygon(rooms[number][1]).buffer(3)
        mask = ~hidden & np.isin(faces[:, 0, 3], [0xf1f2f4, 0xcecfd0]) & (faces[:, :, 1].max(1) == y)
        ids = np.flatnonzero(mask)
        inside = sh.contains_xy(landing, faces[ids, :, 0], faces[ids, :, 2]).all(1)
        if inside.sum() != count:
            raise ValueError(f'Recheck the raised stair room {number}.')
        hidden[ids[inside]] = True

    # The 10 stair openings stop about 185 mm short of their top treads.
    # Join the tread edges to the actual slab cuts at the walking height.
    if level in ('2', '3', '4'):
        top = [(20444, -191372), (21788, -191763)] if level == '2' else [(20442, -191375), (21786, -191767)]
        cap(sh.Polygon([*top, (21903, -191610), (20416, -191177)]), height + 25, WALK)
    if level in ('2', '3'):
        cap(sh.Polygon([(-1185, -185913), (163, -185532), (166, -185341), (-1324, -185762)]), height + 25, WALK)

    for name, axis in CROSSBARS.get(level, {}).items():
        unblock(faces, hidden, axis, name)
    if level == '2':
        # 08-S203 arrives obliquely at a 16.8 m parapet. Cut only the
        # width between the last two railing posts and close both ends.
        slot = sh.LineString([(-17129, -140625), (-16665, -139028)]).buffer(240, cap_style='flat')
        wall = cut_walls(faces, 0, slot, hidden, cap, side, height)
        seams = sh.get_parts(slot.boundary.intersection(wall))
        if len(seams) != 2 or not all(185 < s.length < 195 for s in seams):
            raise ValueError('Recheck the oblique approach at 08-S203.')
        for seam in seams:
            side(*seam.coords, height, height + 610, SIDE)
    if level == '3':
        # 05-S304 has a physical enclosure at the slab edge. Restore its
        # measured sections instead of placing a second guard in front.
        parts = sections_at(master, lid, height, {1635312, 1635504, 1642333, 1642660}, drawing_xy)
        surround = sh.union_all(list(parts.values()), grid_size=1)
        cap(surround, height + 610, WALL)
        edge(surround, height, height + 610, SIDE)

    for name, (lip, landing) in GUARDS.get(level, {}).items():
        rail = sh.set_precision(sh.LineString(lip).buffer(25, cap_style='flat', join_style='mitre'), 1)
        cap(rail, height + 1100, 0x305465)
        edge(rail, height + 1050, height + 1100, 0x305465)
        for a, b in zip(lip, lip[1:]):
            count = int(np.ceil(np.linalg.norm(np.subtract(b, a)) / 200))
            for x, z in np.rint(np.linspace(a, b, count + 1)[:-1]).astype(int):
                edge(sh.box(x - 12, z - 12, x + 13, z + 13), height, height + 1050, 0x517485)
        if landing:
            # At 08-S304 the existing short cap joins the two runs.
            start = lip[-1]
            if name == '08-S304':
                start = (-18332, -129770)
                link = sh.LineString([(-18365, -129837), start]).buffer(25, cap_style='flat')
                cap(link, height + 1100, 0x305465)
                edge(link, height + 1050, height + 1100, 0x305465)
            x, z = start
            edge(sh.box(x - 12, z - 12, x + 13, z + 13), height, height + 1050, 0x517485)
            sloping_rail(start, landing, height, add, edge)

    omit.extend((3 * np.flatnonzero(hidden & ~before)).tolist())
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
