"""Teaching and Learning Centre stair returns. All coordinates in drawing mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALL, sections_at
from room_master import projector
from room_walls import horizontal, polygons
from stair_guards import sloping_rail


# Ends of the slab openings at the upper landings. In both west sheets
# the two flights are 1400 mm across with a 200 mm gap between them.
WEST = [(-24811, -147439), (-23321, -147019)]
EAST = [(45427, -154398), (43941, -153965)]
STAIR = [0x90b6ae, 0xbcd7d0, 0x628d87]
RAIL = [0x305465, 0x517485]


def widen(xz, origin):
    """Keep the outside stringer fixed. Widen just the 1200 mm return."""
    direction = np.subtract(*WEST[::-1]).astype(float)
    direction /= np.linalg.norm(direction)
    offset = (xz - origin) @ direction
    # The wider, opposite run and its rail already follow the plan.
    shift = np.interp(offset, [0, 1200, 1600], [0, 200, 0])
    return np.rint(xz + shift[..., None] * direction).astype(int)


def west_well(detail, level, height, cap, side, edge):
    """Line the three closed sides of 10-S201, 301 and 401 in the cutaway."""
    origin = WEST[0]
    along = np.subtract(WEST[1], origin)
    u, v = along / np.linalg.norm(along)
    axes = np.array([[u, v], [-v, u]])

    def at(x, z):
        return tuple(np.rint(origin + [x, z] @ axes).astype(int))

    # The two flights end at different slab edges. The back of the
    # opening is 3024 mm beyond the upper lip. The landing runs another
    # 100 mm under that edge. Keep those measured treads and the turn.
    # Set the lining 8 mm inside the stepped slab edges so the face of
    # the slab cannot show through it at a grazing angle.
    rim = [at(8, 0), at(8, 3016), at(2988, 3016), at(2988, -1820)]
    bottom = {'2': 1000, '3': 4400, '4': 7400}[level]
    well = sh.Polygon([*rim, at(1549, -1820), at(1549, 0)])
    cap(well, bottom - 10, 0xaac3ce)
    for a, b in zip(rim, rim[1:]):
        side(a, b, bottom - 10, height + 25, 0x819ba9)
        side(a, b, height + 25, height + 570, SIDE)
    # The masonry and window piers vary in thickness. Give the top of
    # the cut one continuous coping over the narrow strips of slab paint.
    coping = sh.Polygon([at(8, -2400), rim[1], rim[2], at(2988, -2400), at(3342, -2400),
                         at(3342, 3390), at(-347, 3390), at(-347, -2400)])
    cap(coping, height + 625, WALL)
    edge(coping, height + 570, height + 625, SIDE)

    # Only show the guards along the open drop in the cutaway. The bars
    # against the closed walls projected through the lining, particularly
    # where the landing extends beneath the back wall.
    rails = np.flatnonzero(np.isin(detail[:, 0, 3], RAIL))
    local = (detail[rails][:, :, [0, 2]] - origin) @ axes.T
    x, z = local.transpose(2, 0, 1)
    inside = ((x.min(1) > -20) & (x.max(1) < 3030) & (z.min(1) > -1900) & (z.max(1) < 3150))
    closed = (x.max(1) < 100) | (x.min(1) > 2900) | (z.min(1) > 3000)
    if not (inside & closed).any():
        raise ValueError('Recheck the west stair enclosure and guard registration.')
    return rails[inside & closed]


def register(detail, level, height, points, order, side):
    """Register each incoming flight to its own upper landing, including its rails."""
    def move(mask, delta, widen_from=None):
        ids = np.flatnonzero(mask)
        rows = detail[ids].copy()
        xz = rows[:, :, [0, 2]] + delta
        rows[:, :, [0, 2]] = widen(xz, widen_from) if widen_from is not None else xz
        order[ids] = np.array([points.setdefault(tuple(p), len(points)) for p in rows.reshape(-1, 4)]).reshape(-1, 3)

    centres = detail[:, :, [0, 2]].mean(1)
    rails = np.isin(detail[:, 0, 3], RAIL)
    for west, lip in [(True, WEST), (False, EAST)]:
        centre = (-23500, -147000) if west else (44400, -152000)
        local = np.linalg.norm(centres - centre, axis=1) < 3750
        stair = local & np.isin(detail[:, 0, 3], STAIR)
        # The last 12 mm nosing is 50 mm below the landing. Match its
        # outside end to the cut, independently of triangle winding.
        last = detail[stair & (detail[:, :, 1] == height - 50).all(1)]
        corners = np.unique(last[:, :, [0, 2]].reshape(-1, 2), axis=0)
        if len(corners) != 4:
            raise ValueError('Recheck the upper nosing of the Teaching and Learning Centre stair.')
        start = corners[np.argmin(corners[:, 0]) if west else np.argmax(corners[:, 0])]
        delta = np.subtract(lip[0], start)
        if not 130 < np.linalg.norm(delta) < 220:
            raise ValueError('Recheck the offset at the top of the Teaching and Learning Centre stair.')

        # The Floor 4 horizontal guard on the west landing follows the
        # corrected slab already. Preserve that guard and its posts.
        rail = local & rails
        if west and level == '4':
            rail &= ~((detail[:, :, 1].min(1) >= height)
                      & np.isin(detail[:, :, 1], [height, height + 1050, height + 1100]).all(1))
        move(stair | rail, delta, lip[0] if west else None)
        side(*lip, height - 50, height + 25, 0x628d87)
    if level == '4':
        # The 10-S404 landing guard was on the same offset as the model
        # stairs. Seat its posts at the lip before attaching the sloped run.
        guard = rails & (np.linalg.norm(centres - (-1000, -186200), axis=1) < 3750)
        if not guard.any() or detail[guard, :, 1].min() != height:
            raise ValueError('Recheck the landing guard at 10-S404.')
        move(guard, [0, 204])


def lower_return(faces, omit, add):
    # The same 1200 mm return is visible looking up on the first floor.
    # Keep the visitor's complete landing, tread count and slab elevations.
    ids = np.flatnonzero(np.isin(faces[:, 0, 3], [0xc8ded2, 0xbdd5c9, 0xa8bbb1, 0x9fb3a9])
                         & (faces[:, :, 1].min(1) >= 4210))
    near = faces[ids][:, :, [0, 2]].mean(1)
    source = ids[np.linalg.norm(near - [-24400, -146400], axis=1) < 1800]
    if len(source) != 171 or set(3 * source).intersection(omit):
        raise ValueError('Recheck the first return above 10-S101.')
    omit.extend((3 * source).tolist())
    rows = faces[source].copy()
    rows[:, :, 1] -= 1000
    rows[:, :, [0, 2]] = widen(rows[:, :, [0, 2]], (-24791, -147471))
    for face in rows:
        add(face[:, :3], int(face[0, 3]))


def south_west(level, master, faces, drawing_xy, add, cap, side, edge):
    """The 3000W and 4000W sheets show a stair where only its rail was exported.

    Both openings match the 2-to-3 stair directly below. Use that measured
    run and turn one storey higher for display. This creates no walk edge.
    """
    source, = [f for f in master['stairDisplay']['sourceFlights'] if f['stairElementId'] == 1500252]
    project = projector(master['alignment'])

    def profile(rings):
        return sh.transform(project({'ringsFeet': rings}), lambda xy: drawing_xy(xy, master['alignment']))

    flight = [(round(t['elevationFeet'] * 304.8) + 3000, profile([t['ringFeet']])) for t in source['treads']]
    turn, = source['landings']
    landing = round(turn['elevationFeet'] * 304.8) + 3000
    flight.append((landing, profile(turn['ringsFeet'])))
    flight.sort(key=lambda pair: pair[0])
    near = faces[(faces[:, :, 1] == 5).all(1) & (faces[:, 0, 3] == PLATE)
                 & (faces[:, :, 0].min(1) < 2500) & (faces[:, :, 0].max(1) > -4500)
                 & (faces[:, :, 2].min(1) < -184000) & (faces[:, :, 2].max(1) > -191000)]
    wells = [sh.Polygon(r) for p in sh.get_parts(horizontal(near, 5)) for r in p.interiors]
    well, = [p for p in wells if sh.contains_xy(p, -1000, -186200)]
    if (not 12.62e6 < well.area < 12.66e6 or landing != 9050
            or [y for y, _ in flight] != list(range(7550, 10400, 150))
            or not all(well.buffer(6).covers(p) for _, p in flight)):
        raise ValueError('Recheck the common 10-S304/404 stair opening.')
    upper = level == '4'
    colours = (0x90b6ae, 0xbcd7d0) if upper else (0xbdd5c9, 0xc8ded2)
    for i, (y, p) in enumerate(flight):
        if y > landing and not upper:
            break
        cap(p, y, colours[i % 2])
        edge(p, y - 150, y, 0x628d87)
    if upper:
        cap(well, 7390, 0xaac3ce)
        # The floor and facade render in separate depth passes. Return
        # the slab edge down the well to occlude treads from outside.
        # Set the lining just behind the top riser and the tread ends.
        edge(sh.set_precision(well.buffer(4, join_style='mitre'), 1), 7390, 10405, 0x819ba9)
        side((-1180, -185721), (166, -185341), 10250, 10425, 0x628d87)
        sloping_rail((-1133, -185707), (-480, -188014, 1350), 10400, add, edge)
        # The 4000W wall and glazing cuts continue around all three
        # sides and return to the jambs of the existing vestibule door.
        ids = {1495584, 1495585, 1495586, 2221651, 2221678, 2221697, 2282695, 2282696}
        sections = sections_at(master, 402367, 10400, ids, drawing_xy)
        surround = sh.union_all(list(sections.values()), grid_size=1)
        local = faces[(faces[:, :, 0].min(1) < 2500) & (faces[:, :, 0].max(1) > -4500)
                      & (faces[:, :, 2].min(1) < -181000) & (faces[:, :, 2].max(1) > -191000)]
        # The visitor shows the full frame width including its jambs.
        existing = horizontal(local, 610, [WALL]).union(horizontal(local, 25, [0x9ecbf1]))
        infill = polygons(sh.difference(surround, existing, grid_size=1))
        cap(infill, 11010, WALL)
        edge(infill, 10400, 11010, SIDE)


def centre_stairs(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level == 'B':
        return vertices, order, common, plain
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    add, cap, side, edge = mesh_writer(points, extra)
    if level == '1':
        lower_return(faces, omit, add)
    else:
        height = {'2': 4400, '3': 7400, '4': 10400}[level]
        current = np.asarray(order[:common]).reshape(-1, 3)
        register(np.asarray(vertices)[current], level, height, points, current, side)
        hidden = west_well(np.asarray(list(points))[current], level, height, cap, side, edge)
        current = np.delete(current, hidden, axis=0)
        order = current.ravel().tolist() + order[common:]
        plain -= 3 * len(hidden)
        common = current.size
        # The south stair lips were previously extended in plan but the
        # ends of the risers were left open in a tilted view.
        top = [(20444, -191372), (21788, -191763)] if level == '2' else [(20442, -191375), (21786, -191767)]
        side(*top, height - 50, height + 25, 0x628d87)
        if level in ('2', '3'):
            side((-1185, -185913), (163, -185532), height - 50, height + 25, 0x628d87)
        if level in ('3', '4'):
            south_west(level, master, faces, drawing_xy, add, cap, side, edge)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
