"""Separate the Research Lab's lower glazed link from the 04-411 return."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALL, sections_at
from room_walls import horizontal, polygons


def research_bays(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level != '4':
        return vertices, order, common, plain

    # The projection on 04 Res Lab LVL 3N stops below the 4N cut. Its
    # 150 mm glazing and 200 mm end pier survive as two white plates
    # and seven short wall blocks on the fourth visitor sheet.
    link = sections_at(master, 400176, 7400, {1505589, 1505608}, drawing_xy)
    strip = sh.union_all(list(link.values()), grid_size=1)
    # Allow for the half-width of the 190 mm visitor wall plus the
    # 50 mm step between the glazing and the pier. Require whole faces.
    scope = strip.buffer(145)
    x, z, u, v = scope.bounds
    near = np.flatnonzero((faces[:, :, 0].min(1) >= x) & (faces[:, :, 0].max(1) <= u)
                          & (faces[:, :, 2].min(1) >= z) & (faces[:, :, 2].max(1) <= v))
    nearby = faces[near]
    inside = sh.covers(scope, sh.convex_hull(sh.multipoints(nearby[:, :, [0, 2]])))
    plates = near[inside & (nearby[:, 0, 3] == PLATE)]
    blocks = near[inside & (nearby[:, 0, 3] == WALL)]
    # The two legitimate wall ends also lie in the search band. Only
    # remove upright faces belonging to the seven short blocks.
    corners = set(map(tuple, faces[blocks, :, :3].reshape(-1, 3)))
    sides = [i for i in near[inside & (nearby[:, 0, 3] == SIDE)]
             if all(tuple(p) in corners for p in faces[i, :, :3])]
    offsets = 3 * np.concatenate([plates, blocks, sides])
    if (len(blocks) != 28 or len(sides) != 56 or set(offsets).intersection(omit)
            or any(horizontal(faces[plates], y).symmetric_difference(strip).area > 2000 for y in (5, 25))):
        raise ValueError('Recheck the lower link beside 04-411.')
    omit.extend(offsets.tolist())

    # Follow the three continuous 4N sections around the recess and
    # finish the partition to the first jamb of the 04-411 door.
    cuts = sections_at(master, 402367, 10400, {440400, 440401, 440402, 1130260}, drawing_xy)
    divider, = [part for part in sh.get_parts(cuts.pop(1130260)) if part.intersects(cuts[440401])]
    walls = sh.union_all([*cuts.values(), divider], grid_size=1)
    visible = faces[(faces[:, :, 1] == 610).all(1) & ~np.isin(np.arange(len(faces)) * 3, omit)]
    missing = polygons(sh.difference(walls, horizontal(visible, 610, [WALL]), grid_size=1))
    if missing.geom_type != 'Polygon' or not 1.96e6 < missing.area < 1.99e6:
        raise ValueError('Recheck the wall return between 04-403 and 04-411.')
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)
    cap(missing, 11010, WALL)
    edge(missing, 10400, 11010, SIDE)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
