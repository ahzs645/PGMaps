"""Stairs missing between surveyed landings, in drawing millimetres."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALK, WALL, sections_at
from mccaffray_stairs import DOWN, POST, RAIL, UP, handrail
from room_master import projector
from room_walls import horizontal, polygons


# Each arriving model stair uses the raw Revit frame. The departing
# visitor stair and the plate above have already been projected.
ARRIVALS = {
    '2': (1972504, 4400),    # 09-S302
    '3': (2354630, 7400),    # 03-S204
    '4': (1696006, 10400),   # 03-S301
}


def register_arrival(level, master, drawing_xy, detail, indices, points, cap, side):
    key, height = ARRIVALS[level]
    align = master['alignment']
    project = projector(align)
    flight, = (f for f in master['stairDisplay']['sourceFlights'] if f['stairElementId'] == key)
    steps = [project({'ringsFeet': [s['ringFeet']]}) for s in flight['treads']]
    bay = sh.union_all(steps).envelope.buffer(1200)
    # The rail in the 03-S204 bay belongs to the upper continuation
    # added in mccaffray_stairs and already follows the drawn treads.
    colours = [*DOWN, 0x628d87]
    if level != '3':
        colours.extend((POST, RAIL))
    ids = np.flatnonzero(np.isin(detail[:, 0, 3], colours))
    ids = ids[sh.contains_xy(bay, *detail[ids][:, :, [0, 2]].mean(1).T)]
    rows = detail[ids].copy()
    xy = rows[:, :, [0, 2]].reshape(-1, 2)
    rows[:, :, [0, 2]] = drawing_xy(xy, align).reshape(-1, 3, 2)
    indices[ids] = np.array([points.setdefault(tuple(p), len(points)) for p in rows.reshape(-1, 4)]).reshape(-1, 3)

    # Join the 50 mm nosing to the cut without overlapping the walking
    # surface. The head of 03-S204 stops 8 mm short of the slab.
    lip = {'2': [(76575, -89576), (76865, -88579)],
           '3': [(70026, 109076), (71133, 108753)],
           '4': [(51492, 176368), (51822, 177504)]}[level]
    nose = horizontal(rows[(rows[:, :, 1] == height - 50).all(1)], height - 50, DOWN)
    if not nose.buffer(2).covers(sh.LineString(lip)):
        raise ValueError(f'Recheck the registered top tread of stair {key}.')
    if level == '3':
        cap(sh.Polygon([*lip, (71135, 108761), (70028, 109083)]), height + 26, WALK)
    side(*lip, height - 50, height + (25 if level == '4' else 26), 0x628d87)


def repeated_run(master, drawing_xy, key, rising, faces, omit, add, cap, side, edge):
    """The neighbouring 3 m run shares this well and its two slab edges."""
    lab = key == 1295966
    base = 4400 if lab else 7400
    flight, = (f for f in master['stairDisplay']['sourceFlights'] if f['stairElementId'] == key)
    align = master['alignment']
    project = projector(align)
    profile = []
    for tread in flight['treads']:
        step = project({'ringsFeet': [tread['ringFeet']]})
        shape = sh.transform(step, lambda xy: drawing_xy(xy, align))
        y = round(tread['elevationFeet'] * 304.8) + (-3000 if lab else 3000)
        profile.append((y, shape))
    if lab:
        # 04-S202 to 04-S302. The model stores the turn as a separate
        # slab. Use its six corners between the two measured flights.
        profile.insert(13, (6150, sh.Polygon([
            (-18235, 39733), (-16768, 39727), (-16773, 38374),
            (-17180, 38376), (-17663, 36718), (-19000, 37107)])))
        rail = [(-12877, 4400, 38359), (-16773, 6150, 38374), (-17180, 6150, 38376),
                (-17286, 6150, 38013), (-14696, 7400, 37259)]
        if rising:
            # The lower landing ends 110 mm short of the first riser.
            toe = sh.Polygon([(-12762, 39773), (-12769, 38318), (-12877, 38359), (-12872, 39712)])
            cap(toe, 4425, WALK)
            edge(toe, 4350, 4425, SIDE)
        else:
            # The original cut could not see this missing arrival. Hide
            # just the nine overhead return treads above it, including
            # the underside of the first tread beside the turning slab.
            upper = sh.union_all([step for _, step in profile[14:]]).buffer(3)
            ids = np.flatnonzero(np.isin(faces[:, 0, 3], [*UP, 0xa8bbb1, 0x9fb3a9])
                                 & (faces[:, :, 1].min(1) >= 1700)
                                 & (faces[:, :, 1].max(1) != 1750))
            centres = faces[ids][:, :, [0, 2]].mean(1)
            cut = ids[sh.contains_xy(upper, *centres.T)]
            if len(cut) != 108:
                raise ValueError('Recheck the nine overhead treads at 04-S302.')
            omit.extend(np.setdiff1d(3 * cut, omit).tolist())
            # The next departure starts from the level landing above
            # the returning flight. Its turn is a separate model slab.
            handrail((-12877, 7400, 38359), (-16773, 9150, 38374), add, edge)
            side((-16768, 39727), (-16773, 38374), 9025, 9100, 0xa8bbb1)
        head = [(-14696, 37259), (-15073, 35964)]
        turn = 13
    else:
        # 05-S301 to 05-S401. Here the five-sided platform belongs
        # to the stair itself and occupies one step in the profile.
        rail = [(49778, 7400, 21162), (48907, 8900, 24246), (49105, 8900, 24278),
                (49970, 10400, 21216)]
        if rising:
            # The incoming run still needs its inclined inner guard.
            handrail((50051, 7400, 21239), (49184, 5900, 24311), add, edge)
        head = [(49970, 21216), (51364, 21610)]
        turn = 11
    if ([y for y, _ in profile] != list(range(base + 125, base + 3000, 125))
            or profile[turn][1].area < 3e6
            or any(a.distance(b) > 2 for (_, a), (_, b) in zip(profile, profile[1:]))):
        raise ValueError(f'Recheck the repeated stair profile at {key}.')
    # Stop at the turn on the departing floor so the overhead return
    # never obscures the descent alongside it.
    if rising:
        profile = profile[:turn + 1]
        rail = rail[:-1]
    for i, (y, step) in enumerate(profile):
        cap(step, y, (UP if rising else DOWN)[i % 2])
        edge(step, y - 125, y, 0xa8bbb1 if rising else 0x628d87)
    if not rising:
        side(*head, base + 2875, base + 3000, 0x628d87)
    for a, b in zip(rail, rail[1:]):
        handrail(a, b, add, edge)


def agora_run(master, drawing_xy, faces, omit, detail, add, cap, edge):
    # 07-S106 in the Agora Level 1C sheet. The eleven nosings locate
    # ten 220 mm treads. Show only the flight through the drawn turn.
    # Its rise is schematic. No verified upper stop or routing link.
    first = [(-17416, 41595), (-16539, 41790)]
    last = [(-17892, 43740), (-17015, 43935)]
    rows = np.rint(np.linspace(first, last, 11)).astype(int)
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        step = sh.Polygon([*a, *b[::-1]])
        cap(step, (i + 1) * 150, UP[i % 2])
        edge(step, i * 150, (i + 1) * 150, 0xa8bbb1)
    turn = sh.Polygon([*last, (-16928, 44005), (-16113, 44186), (-16265, 44869), (-18055, 44472)])
    cap(turn, 1650, UP[0])
    edge(turn, 1500, 1650, 0xa8bbb1)
    handrail((-16539, 0, 41790), (-17015, 1650, 43935), add, edge)

    # The wall on the electrical-room side is clipped at its doorway.
    # Carry the native return around the stair up to the existing wall.
    parts = sections_at(master, 311, 0, {775070, 775078, 775082}, drawing_xy)
    keep = ~np.isin(np.arange(len(faces)) * 3, omit)
    walls = sh.union(horizontal(faces[keep], 1610, [WALL]), horizontal(detail, 610, [WALL]))
    fill = polygons(sh.difference(sh.union_all(list(parts.values())), walls, grid_size=1))
    cap(fill, 610, WALL)
    edge(fill, 0, 610, SIDE)


def campus_stairs(level, master, faces, omit, vertices, order, common, plain, rooms, cells,
                  drawing_xy, mesh_writer):
    if level not in ('1', '2', '3', '4'):
        return vertices, order, common, plain
    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    add, cap, side, edge = mesh_writer(points, extra)
    if level == '1':
        detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
        agora_run(master, drawing_xy, faces, omit, detail, add, cap, edge)
    else:
        indices = np.reshape(order[:common], (-1, 3))
        register_arrival(level, master, drawing_xy, np.asarray(vertices)[indices], indices, points, cap, side)
        order[:common] = indices.ravel().tolist()
    if level in ('2', '3'):
        repeated_run(master, drawing_xy, 1295966, level == '2', faces, omit, add, cap, side, edge)
    if level in ('3', '4'):
        repeated_run(master, drawing_xy, 1903824, level == '3', faces, omit, add, cap, side, edge)
    if level == '4':
        # The visitor slab has an unpainted landing at the head of the
        # library stair. Confine the finish to the measured stair bay.
        align = master['alignment']
        record, = (r for r in master['records'] if r['number'] == '05-S401')
        bay = sh.transform(projector(align)(record), lambda xy: drawing_xy(xy, align))
        plate = horizontal(faces, 25, [PLATE])
        landing = polygons(sh.intersection(plate, bay, grid_size=1))
        if not sh.contains_xy(landing, 50000, 20000):
            raise ValueError('Recheck the landing of 05-S401.')
        cap(landing, 10426, WALK)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
