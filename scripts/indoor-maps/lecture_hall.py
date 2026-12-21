"""Building 06 split-level stairs and the upper entrance to 06-213, in drawing mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALK, WALL, sections_at
from facade_details import openings
from mccaffray_stairs import handrail
from room_walls import horizontal, polygons


# The first edge of each reviewed run is the high end. The 06 lobby
# stair has its own landing and is already restored by lobby_stair().
# Outlines distinguish the aisle steps inside 06-213 from the two
# through stairs immediately outside it, even in stepped seating mode.
RUNS = {
    '06-S204': (268, 728, 8926, [(-6939, 112915), (-5562, 113507), (-8680, 120756), (-10057, 120164)]),
    '06-S205': (252, 700, 8927, [(-31303, 124073), (-30618, 122482), (-23506, 125540), (-24191, 127132)]),
    '06-S306': (280, 812, 8943, [(-54958, 124099), (-54341, 121913), (-46573, 124106), (-47191, 126292)]),
}


def complete_runs(faces, lower_faces, omit, add, side):
    """Use the full registered Floor 2 runs in the open wells on Floor 3."""
    def steps(source):
        return np.flatnonzero(np.isin(source[:, 0, 3], [0xc8ded2, 0xbdd5c9, 0xa8bbb1, 0x9fb3a9]))

    upper, lower = steps(faces), steps(lower_faces)
    for name, (old_count, count, top, outline) in RUNS.items():
        mask = sh.Polygon(outline).buffer(4)
        clipped = upper[sh.contains_xy(mask, faces[upper, :, 0], faces[upper, :, 2]).all(1)]
        source = lower[sh.contains_xy(mask, lower_faces[lower, :, 0], lower_faces[lower, :, 2]).all(1)]
        # The visitor clipped the descent at the campus datum, 7.4 m.
        # Building 06 has a 9.1 m landing and the same treads on both
        # floors. Keep the actual lower datum, including S205's 200 mm rise.
        run = lower_faces[source].copy()
        run[:, :, 1] += 4400
        if (len(clipped) != old_count or len(source) != count or set(3 * clipped).intersection(omit)
                or faces[clipped, :, 1].min() != 0 or faces[clipped, :, 1].max() != top - 7400
                or run[:, :, 1].min() != (4600 if name == '06-S205' else 4400)
                or run[:, :, 1].max() != top):
            raise ValueError(f'Recheck the split-level flight at {name}.')
        omit.extend((3 * clipped).tolist())
        for triangle in run:
            add(triangle[:, :3], int(triangle[0, 3]))
        side(*outline[:2], top, 9105, 0xa8bbb1)


# Door and wall IDs from the registered sections. These are indoor
# panels. Neither a door swing nor a tread proves a routable entrance.
PASSAGES = {
    1779387: 1779382, 1779388: 1779384,  # 06-313, opposite sides of the sound lock
    1779390: 1779379, 1779391: 1779375,  # 06-308
    1779389: 1779092, 1779825: 1779374,  # 06-318
    1779493: 1779092,                   # 06-S205 upper landing beside 06-318
}


def upper_hall(master, drawing_xy, flat, cap, edge, panel_cap, panel_edge, jambs):
    axes = openings(master, 9100, PASSAGES, drawing_xy)
    # Cut the entire host depth, including when a single wall section
    # continues through the opening. Leave the real 06-S204 door alone.
    # Keep a 3 mm reveal so the panel ends and jambs are not coplanar.
    openings_cut = [axis.buffer(330, cap_style='flat') for axis in axes]
    cuts = sh.union_all(openings_cut, grid_size=1).buffer(3, join_style='mitre')
    walls = sections_at(master, 1487353, 9100, {
        1779092, 1779093, 1779213, 1779374, 1779375, 1779378, 1779379,
        1779381, 1779382, 1779383, 1779384, 1779385, 1779386, 1780046, 1780065,
    }, drawing_xy)
    shell = horizontal(flat, 2310, [WALL])
    partitions = sh.union_all(list(walls.values()), grid_size=1)
    # The passage panel at 06-S204 already has a pair of short returns.
    raised = polygons(sh.difference(partitions, sh.union_all([cuts, shell, jambs], grid_size=1), grid_size=1))
    cap(raised, 9710, WALL)
    edge(raised, 9100, 9710, SIDE)
    for axis in axes:
        panel = sh.set_precision(axis.buffer(75, cap_style='flat'), 1)
        cap(axis.buffer(150, cap_style='flat'), 9130, WALK)
        cap(panel, 9143, 0x9ecbf1)
        panel_cap(panel, 9700, 0x9ecbf1)
        panel_edge(panel, 9143, 9700, 0x84abcb)

    # Only the unassigned rear aisle and the landing beside 06-318.
    # Their boundaries stop at the edge of the void and at the projection
    # booth. Keep the original room selection surfaces and seating variants.
    plate = horizontal(flat, 1725, [PLATE])
    aisle, = [p for p in sh.get_parts(plate) if sh.contains_xy(p, -16000, 107380)]
    landing, = [p for p in sh.get_parts(plate) if sh.contains_xy(p, -32600, 123044)]
    if not (74e6 < aisle.area < 75e6 and 5e6 < landing.area < 6e6):
        raise ValueError('Recheck the upper approach to 06-213.')
    cap(aisle, 9128, WALK)
    cap(landing, 9128, WALK)
    return aisle


# Guard axes follow the returns and thin screens on the outside of each
# well. The adjacent full auditorium partitions are separate. The open
# end is always the flight meeting the upper landing, never its far end.
# The drawn barrier uses the campus guard height and inferred pickets.
GUARDS = [
    [(-4928, 113782), (-8130, 120867), (-10220, 119963)],  # S204
    [(-31595, 124373), (-24572, 127380), (-23665, 125332)],  # S205
    [(-54334, 121756), (-47577, 123663), (-48244, 126098)],  # S306
    [(8615, 107510), (10050, 108375), (10164, 108183)],  # S203 lower flight
]


def guards(flat, aisle, add, cap, edge):
    # The rear aisle borders the auditorium opening, passing just in
    # front of the projection booth. Follow the actual slab rim rather
    # than cutting a chord through the void. Allow for 1 mm rounding.
    slab = horizontal(flat, 1705, [PLATE])
    wells = [sh.Polygon(r) for p in sh.get_parts(slab) for r in p.interiors]
    hole, = [p for p in wells if sh.contains_xy(p, -17300, 118700)]
    for x, z in [(-7840, 116907), (-27407, 124805), (-50000, 124500), (9690, 105900)]:
        opening, = [p for p in wells if sh.contains_xy(p, x, z)]
        # Continue the lower floor tint beneath each well. The 10 mm
        # setback keeps the underside below the lowest stair geometry.
        cap(opening, 4390, 0xaac3ce)
        edge(opening, 8800, 9100, 0x819ba9)
    # 06-S203 has a central rail between the two flights, joining the
    # upper return to the intermediate landing 2.474 m below.
    handrail((8615, 9100, 107510), (10002, 6626, 105168), add, edge)
    arc = sh.line_merge(sh.intersection(hole.boundary, aisle.buffer(3), grid_size=1))
    if arc.geom_type != 'LineString' or not 30000 < arc.length < 34000:
        raise ValueError('Recheck the projection booth and rim of 06-213.')
    if arc.coords[0][0] > arc.coords[-1][0]:
        arc = sh.reverse(arc)
    rim = arc.simplify(5).offset_curve(-36, join_style='mitre')
    for line in [*map(sh.LineString, GUARDS), rim]:
        bar = sh.set_precision(line.buffer(25, cap_style='flat', join_style='mitre'), 1)
        if not slab.covers(bar):
            raise ValueError('Recheck the slab beneath the Building 06 stair guard.')
        cap(bar, 10200, 0x305465)
        edge(bar, 10150, 10200, 0x305465)
        for d in np.linspace(0, line.length, int(np.ceil(line.length / 200)) + 1):
            p = line.interpolate(d)
            x, z = round(p.x), round(p.y)
            edge(sh.box(x - 12, z - 12, x + 13, z + 13), 9100, 10150, 0x517485)


def lecture_hall(level, master, faces, omit, vertices, order, common, plain, rooms, cells,
                 drawing_xy, mesh_writer, lower_faces, frames):
    if level != '3':
        return vertices, order, common, plain
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    add, cap, side, edge = mesh_writer(points, extra)
    _, panel_cap, _, panel_edge = mesh_writer(points, frames['indices'])
    complete_runs(faces, lower_faces, omit, add, side)
    flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
    panels = np.asarray(vertices)[frames['indices']].reshape(-1, 3, 4)
    jambs = horizontal(panels[(panels[:, :, 1] == 9700).all(1)], 9700, [WALL])
    aisle = upper_hall(master, drawing_xy, flat, cap, edge, panel_cap, panel_edge, jambs)
    guards(flat, aisle, add, cap, edge)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
