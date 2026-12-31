"""Reviewed display corners of the six offices beside 07-751, in visitor mm."""
from itertools import combinations

import numpy as np
import shapely as sh

from room_walls import horizontal


# Work along the partition through column 1573451. The two rows are
# 07-732/730/728 and 07-708/710/712. Use the adjacent 120 mm partitions
# as the graphic width, preserving the door jambs on the opposite edges.
ORIGIN = np.array([21175, 14065])
AXES = np.array([[1, -0.291], [0.291, 1]]) / np.hypot(1, 0.291)
BAYS = ((-7953, -4286), (-4166, -80), (40, 4118))
TOP, SIDE, BLUE = 0xc9b9ed, 0xab9eca, 0xdcebf2


def _corners(old, left, right, row):
    points = np.array(sh.orient_polygons(old).exterior.coords[:-1])
    # Start on the run facing the hall. This works for either ring start.
    outer = ((points - ORIGIN) @ AXES.T)[:, 1] * row > 2000
    start, = np.flatnonzero(outer & ~np.roll(outer, 1))
    jambs = np.roll(points, -start, axis=0)[:outer.sum()]
    ends = [left, right] if row > 0 else [right, left]
    line = np.column_stack([ends, [row * 60] * 2])
    return sh.Polygon(np.vstack([jambs, np.rint(line @ AXES + ORIGIN)]))


def _walkway(faces):
    # Extend the blue finish to the two straight ends of 07-708 and 07-732.
    # Widen only at the former column, clear of both end thresholds.
    patch = sh.union_all([sh.box(-8078, -2567, -7951, 2500), sh.box(-8325, -320, -7954, 320)])
    patch = sh.set_precision(sh.transform(patch, lambda xy: xy @ AXES + ORIGIN), 1)
    flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
    x, z, u, v = patch.bounds
    near = flat[(flat[:, :, 0].max(1) >= x) & (flat[:, :, 0].min(1) <= u)
                & (flat[:, :, 2].max(1) >= z) & (flat[:, :, 2].min(1) <= v)]
    if (not horizontal(near, 1005, [0xf7f7f5]).covers(patch)
            or not horizontal(near, 1025, [BLUE]).buffer(380).covers(patch)
            or not patch.disjoint(horizontal(near, 1025, [0x9ecbf1, 0xdfb6bd]))):
        raise ValueError('Recheck the walkway and thresholds beside 07-708.')
    return patch, 25, BLUE


def room_corners(faces, rooms, cells, omit, height):
    """Redraw the room tops, sides and picking outlines, leaving route geometry intact."""
    if height != 1000:
        return [], []
    # Keep the true boxed return (walls 745612 and 745642) in the source
    # model. Only the display omits this jog and the two column profiles.
    centres = np.array([[-8013, 0], [-4226, 0], [0, 0], [3880, 0]]) @ AXES + ORIGIN
    allowed = sh.MultiPoint(centres).buffer(600)
    candidates = [(cell, sh.Polygon(np.reshape(cell[4][0], (-1, 2)))) for cell in cells
                  if cell[1] == 1600 and cell[3] == TOP and len(cell[4]) == 1]
    changes = []
    for left, right in BAYS:
        for row in (-1, 1):
            probe = sh.Point(np.array([(left + right) / 2, row * 1200]) @ AXES + ORIGIN)
            (cell, old), = [(cell, old) for cell, old in candidates if old.contains(probe)]
            new = _corners(old, left, right, row)
            if not new.is_valid or not new.contains(sh.Point(cell[0], cell[2])):
                raise ValueError('Recheck the office label and door jambs at 07-751.')
            diff = old.symmetric_difference(new)
            if diff.area > 145000 or not allowed.covers(diff.difference(old.boundary.buffer(6))):
                raise ValueError('Recheck the two rows of offices at 07-751.')
            changes.append((cell, old, new))

    gaps = [a.distance(b) for (_, _, a), (_, _, b) in combinations(changes, 2)]
    if min(gaps) < 118 or sum(gap <= 122 for gap in gaps) != 7:
        raise ValueError('Recheck the seven partitions beside 07-751.')

    # Retire the six meshes together. At the old 07-712/728 pinch their
    # 12 mm picking tolerances overlap, so matching rooms separately can
    # count a side twice or leave old triangles behind.
    source = sh.union_all([old for _, old, _ in changes])
    band = source.buffer(14)
    ids = np.flatnonzero(np.isin(faces[:, 0, 3], [TOP, SIDE]) & (faces[:, :, 1].max(1) == 1600))
    ids = ids[sh.contains_xy(band, faces[ids, :, 0], faces[ids, :, 2]).all(1)]
    tops = faces[ids[faces[ids, 0, 3] == TOP]]
    if (len(ids) != 321 or set(3 * ids).intersection(omit)
            or source.hausdorff_distance(horizontal(tops, 1600)) > 14):
        raise ValueError('Recheck the visitor meshes for 07-708 through 07-732.')
    blue = _walkway(faces)
    omit.extend((3 * ids).tolist())
    for cell, _, new in changes:
        cell[4] = [np.array(new.exterior.coords[:-1]).astype(int).ravel().tolist()]
    return [(new, 600, 0, TOP, SIDE) for _, _, new in changes], [blue]
