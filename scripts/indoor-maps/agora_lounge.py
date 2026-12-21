"""Floor 1 double doors flanking the projecting Multi Purpose Lounge."""
import numpy as np
import shapely as sh

from circulation_surfaces import SIDE, WALL, sections_at
from facade_details import cut_walls, join_returns, openings


# The 1C and 1S sheets show two separate double swings. Only these two
# curtain bays have an opening. The glazing between them remains closed.
HOSTS = {316949: 316942, 311556: 311549}
POSTS = (
    (316429, 316459, 316551, 316593),
    (315717, 315757, 315796, 315889),
    (314371, 314434, 314495, 314532),
    (313199, 313240, 313282, 313323),
    (312873, 313030, 313071, 313105),
    (312124, 312180, 312254, 1753639),
    (311144, 311212, 311290, 311324),
)


def joined(parts):
    # Seal only the millimetre rounding gaps between abutting sections.
    shape = sh.union_all(sh.buffer(sh.set_precision(parts, 0), 2, join_style='mitre'))
    return sh.set_precision(shape.buffer(-2, join_style='mitre').simplify(1), 1)


def agora_lounge(level, master, faces, omit, vertices, order, common, plain, rooms, cells, drawing_xy, mesh_writer):
    if level != '1':
        return vertices, order, common, plain
    points = {tuple(p): i for i, p in enumerate(vertices)}
    extra = []
    _, cap, side, edge = mesh_writer(points, extra)
    detail = np.asarray(vertices)[order[:common]].reshape(-1, 3, 4)
    replaced = np.zeros(len(detail), dtype=bool)
    hidden = np.zeros(len(faces), dtype=bool)
    hidden[np.array(omit, dtype=int) // 3] = True
    prior = hidden.copy()

    axes = openings(master, 0, HOSTS, drawing_xy)
    keys = {key for post in POSTS for key in post}
    keys.update((*HOSTS.values(), 316221, 314838, 313626, 312642))
    parts = sections_at(master, 311, 0, keys, drawing_xy)
    posts = [sh.union_all([parts.pop(k) for k in post]).convex_hull for post in POSTS]
    frame = joined([*parts.values(), *posts])
    # The visitor outline is offset outside the glass. Remove its full
    # thickness, joining the adjoining runs back into the two end posts.
    mask = sh.set_precision(frame.buffer(300, join_style='mitre'), 1)
    sh.prepare(mask)
    old = sh.union_all([
        cut_walls(faces, 1000, mask, hidden, cap, side, 0),
        cut_walls(detail, 0, mask, replaced, cap, side, 0),
    ], grid_size=1)
    frame = join_returns(frame, mask, old)
    for axis in axes:
        cut = axis.buffer(310, cap_style='flat')
        panel = sh.intersection(frame, cut, grid_size=1)
        frame = sh.difference(frame, cut, grid_size=1)
        cap(panel, 610, 0x83b9eb)
        edge(panel, 0, 610, 0x83b9eb)
    cap(frame, 610, WALL)
    edge(frame, 0, 610, SIDE)

    # The C-shaped wall shown on sheet 1C is a gap in the floor finish.
    # Keep the open side facing the lounge free of wall geometry.
    divider = sections_at(master, 311, 0, {1753174, 1753291, 1753324, 1753370,
                                          1753418, 1753501, 1753559}, drawing_xy)
    wall = sh.union_all(list(divider.values()), grid_size=1)
    cap(wall, 610, WALL)
    edge(wall, 0, 610, SIDE)

    omit.extend((3 * np.flatnonzero(hidden & ~prior)).tolist())
    kept = np.reshape(order[:common], (-1, 3))[~replaced].ravel().tolist()
    size = len(kept) + len(extra)
    return list(points), kept + extra + order[common:], size, plain + size - common
