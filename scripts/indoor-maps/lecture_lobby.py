"""Conference Centre entrance, lift and link to the Agora, in drawing mm."""
import numpy as np
import shapely as sh

from circulation_surfaces import PLATE, SIDE, WALL, sections_at
from room_walls import horizontal, polygons


def lower_returns(master, faces, omit, drawing_xy):
    # The 06 Conf LVL 2 stair ends at its outside wall. A white strip
    # extends another 2.45 m over the lower flight beside 07-236. Three
    # more pieces lie over the 07-301 glazing on the same lower roof.
    lower = sections_at(master, 311, 0, {1736786, 300134}, drawing_xy)
    ids = np.flatnonzero((faces[:, 0, 3] == PLATE) & np.isin(faces[:, 0, 1], [5, 25]))
    for key, probe, count, area in [
        (1736786, (10223, 95860), 14, 365860),
        (300134, (73311, 77794), 12, 521474),
    ]:
        # Stop at the upper facade. Only whole, paired plate triangles
        # belong to the lower return, never the adjoining post or cap.
        mask = lower[key]
        if key == 1736786:
            mask = sh.Polygon([(9533, 96873), (9661, 96949), (10913, 94847), (10785, 94770)])
        selected = ids[sh.contains_xy(mask.buffer(2), faces[ids, :, 0], faces[ids, :, 2]).all(1)]
        if (not sh.contains_xy(lower[key], *probe) or len(selected) != count
                or set(3 * selected).intersection(omit)
                or any(abs(horizontal(faces[selected], y).area - area) > 100 for y in (5, 25))):
            raise ValueError('Recheck the lower roof returns beside the Conference Centre.')
        omit.extend((3 * selected).tolist())


def lecture_lobby(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level != '2':
        return vertices, order, common, plain

    lower_returns(master, faces, omit, drawing_xy)
    points = {tuple(row): i for i, row in enumerate(vertices)}
    extra = []
    _, cap, _, edge = mesh_writer(points, extra)

    # Match the actual shaft cut in the deck. Keep the elevator threshold
    # and its existing jambs above a recessed base, like the other wells.
    visible = ~np.isin(np.arange(len(faces)) * 3, omit)
    flat = faces[visible & (np.ptp(faces[:, :, 1], axis=1) == 0)
                 & (faces[:, :, 0].min(1) < 13500) & (faces[:, :, 0].max(1) > 4200)
                 & (faces[:, :, 2].min(1) < 109000) & (faces[:, :, 2].max(1) > 95000)]
    deck = horizontal(flat, 5, [PLATE])
    wells = [sh.Polygon(r) for p in sh.get_parts(deck) for r in p.interiors]
    shaft, = [p for p in wells if sh.contains_xy(p, 8391, 101909)]
    stairs, = [p for p in wells if sh.contains_xy(p, 7300, 99000)]
    if not 5.49e6 < shaft.area < 5.51e6 or not 14.25e6 < stairs.area < 14.28e6:
        raise ValueError('Recheck the 06-202 elevator shaft.')
    cap(shaft, 4390, 0xaac3ce)
    edge(shaft, 4390, 4405, 0x819ba9)
    # 06-S201 runs down to the Agora. Line the opening without masking
    # the lower treads that continue under the roof.
    cap(stairs, -10, 0xaac3ce)
    edge(stairs, 0, 4400, 0x819ba9)

    # At 06-S203 the two flights meet at 6.626 m. The deck cut is much
    # lower. Continue just the two outside walls to the underside of the
    # turn, preserving the double doors at the foot of the stairs.
    sections = sections_at(master, 694, 4400, {1327960, 1327961}, drawing_xy)
    enclosure = sh.union_all(list(sections.values()), grid_size=1)
    landing = horizontal(flat, 2226, [0xc8ded2])
    if not 7.2e6 < landing.area < 7.23e6 or not deck.buffer(3).covers(landing):
        raise ValueError('Recheck the intermediate 06-S203 landing.')
    # Keep the existing cut walls up to 610 mm. Only fill their exposed
    # inner reveals below that height.
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    caps = sh.union(horizontal(flat, 610, [WALL]),
                    horizontal(detail[(detail[:, :, 1] == 5010).all(1)], 5010, [WALL]), grid_size=1)
    reveal = polygons(sh.difference(enclosure, caps, grid_size=1))
    edge(reveal, 4400, 5010, SIDE)
    # Bridge the 15–20 mm reveal only along the two landing edges.
    # Finish against the turn, leaving the stair and door clear.
    joint = polygons(sh.intersection(enclosure.buffer(22, join_style='mitre'),
                                     landing.buffer(22, join_style='mitre'), grid_size=1))
    support = polygons(sh.difference(sh.union(enclosure, joint, grid_size=1), landing, grid_size=1))
    if support.boundary.intersection(landing.buffer(2)).length < 4400:
        raise ValueError('Recheck the contact under the Conference Centre stair.')
    edge(support, 5010, 6576, SIDE)
    cap(support, 6576, WALL)
    return list(points), order[:common] + extra + order[common:], common + len(extra), plain + len(extra)
