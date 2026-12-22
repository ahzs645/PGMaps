"""McCaffray north atrium, in drawing millimetres. CJMH 0–3 are map floors 1–4."""
import numpy as np
import shapely as sh

from circulation_surfaces import LEVELS, SIDE, WALL, sections_at
from room_walls import polygons


# Low cuts checked against each corresponding CJMH plan. Sheet 2 is
# handled with its shared office floors in mccaffray_rooms. On sheet 1
# there is a double swing at 03-1051. The mechanical room on sheet 0
# has an angled return.
SECTIONS = {
    '1': {691754, 695191, 696749, 699351, 699783, 699906, 700050, 700125, 700240, 700266,
          700313, 700747, 700843, 701481, 701559, 701637, 701859, 711614, 738656, 738670,
          1688713, 1699280},
    '2': {482184, 482608, 482838, 645201, 645297, 645369, 645471, 645721, 645855, 646362,
          655390, 655394, 656174, 656528, 709323, 709357, 709361, 709369, 709373, 709377,
          709816, 710021, 734444},
    '4': {1069177, 1069181, 1069185, 1069189, 1069221, 1069242, 1069246, 1069250, 1069254,
          1069258, 1069262, 1069266, 1069270, 1069304, 1069308, 1069312, 1069321, 1070581,
          1070627, 1070675, 1071495, 1071518, 1071539, 1127588, 1127604, 1127608, 1127612,
          1127616, 1127620, 1127624, 2478967},
}


def mccaffray_atrium(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level not in SECTIONS:
        return vertices, order, common, plain
    lid, height = LEVELS[level]
    cuts = sections_at(master, lid, height, SECTIONS[level], drawing_xy)
    if level == '4':
        # CJMH 3 shows the 03-3046B end panel meeting 03-3039. Continue
        # its 150 mm width through the 188 mm break in the model. There
        # is no swing here and no public route through the glazing.
        end = sh.Polygon([(54213, 120331), (54399, 120277), (54440, 120421), (54254, 120475)])
        if not (end.intersects(cuts[1070627]) and end.intersects(cuts[1069304])):
            raise ValueError('Recheck the end of 03-3046B.')
        cuts[1070627] = sh.union(cuts[1070627], end, grid_size=1)
    material = sh.union_all(list(cuts.values()), grid_size=1)
    sh.prepare(material)

    # Keep the native jambs at the two pairs of unconnected doors
    # (1127624). Elsewhere the optional visitor sill can be wider than
    # the leaf. Leave it a 2 mm reveal for rounding on the drawing grid.
    keep = []
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    hidden = np.zeros(len(faces), dtype=bool)
    hidden[np.asarray(omit, dtype=int) // 3] = True
    for source, base in ((faces[~hidden], 1000 if level == '1' else 0), (detail, height)):
        top = source[:, 0, 1] - base
        sills = (top == 25) & (source[:, 0, 3] == 0x9ecbf1) & (source[:, :, 1] == base + 25).all(1)
        plates = sh.polygons(source[sills][:, :, [0, 2]])
        keep.extend(sh.buffer(plates[sh.intersects(material, plates)], 2, join_style='mitre'))
        visible = np.isin(top, (600, 610))
        flat = source[visible & (np.ptp(source[:, :, 1], axis=1) == 0)]
        caps = sh.polygons(flat[:, :, [0, 2]])
        keep.extend(caps[sh.intersects(material, caps)])
    exposed = polygons(sh.difference(material, sh.union_all(keep, grid_size=1), grid_size=1))
    # Skip narrow registration slivers where a room top abuts the cut.
    walls = sh.union_all([p for p in sh.get_parts(exposed) if not p.buffer(-12).is_empty], grid_size=1)
    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    cap(walls, height + 610, WALL)
    edge(walls, height, height + 610, SIDE)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
