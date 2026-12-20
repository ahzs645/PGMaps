"""Reviewed, display-only straight runs on Floor 1. Dimensions in drawing mm."""
import numpy as np
import shapely as sh

from room_recesses import material_index


def meet(points, start, end):
    """Replace a stepped return with the intersection of its two long sides."""
    first, = np.flatnonzero((points == start).all(1))
    p = np.roll(points, -first, axis=0)
    last, = np.flatnonzero((p == end).all(1))
    a, b = p[0] - p[-1], p[last] - p[last + 1]
    if not 2 <= last <= 3 or abs(a @ b) > .04 * np.linalg.norm(a) * np.linalg.norm(b):
        raise ValueError(f'Recheck the corner at {start}.')
    t, _ = np.linalg.solve(np.column_stack([a, -b]), p[last] - p[0])
    return np.vstack([np.rint(p[0] + t * a), p[last + 1:]]).astype(int)


def reviewed_front(name, points, walls):
    """Update both sides of the lab divider together, keeping the door reveals."""
    original = sh.Polygon(points)
    holes = []
    if name == '10-1003':
        points = meet(points, (-5366, -164493), (-5839, -164961))
        result = meet(points, (-14423, -167386), (-14486, -164872))
    elif name == '10-1310':
        # The clipped post at the west edge of the atrium sits in a
        # corner pocket. Both adjacent walls continue past its centre.
        result = meet(points, (4824, -164130), (4526, -165278))
    elif name == '10-1032':
        result = meet(points, (-14636, -164783), (-14539, -167418))
    elif name == '10-1034':
        # Two rectangular column pockets along the PT lab frontage.
        remove = {(-21009, -162712), (-20791, -163429), (-19375, -168473), (-19157, -169190),
                  (-22155, -158238), (-22325, -157636), (-21719, -157452), (-21545, -158066)}
        result = points[[tuple(p) not in remove for p in points]]
        if len(result) != len(points) - len(remove):
            raise ValueError('Recheck the PT lab recesses.')
    elif name == '10-1040':
        # Continue the doorway line across the end of the PT lab. Keep
        # the 120 mm room separator and the office's internal divider.
        i, = np.flatnonzero((points == (-22303, -158155)).all(1))
        run = np.roll(points, -i, axis=0)
        if tuple(run[-9]) != (-21841, -156973) or tuple(run[-4]) != (-22178, -156808):
            raise ValueError('Recheck the end of the PT lab.')
        result = np.vstack([(-21066, -157806), run[1:-9], (-21340, -156832)])
        holes.append(run[-7:-3])
    elif name in ('08-103', '08-104', '08-130'):
        # Match the adjacent 150 mm dividers. The opposing edges of the
        # washrooms were 500 mm from the offices, the other partition 300 mm.
        a, b, offset = {
            '08-103': ((8164, -67424), (6763, -72237), (336, -98)),
            '08-104': ((6721, -72381), (5321, -77192), (336, -98)),
            '08-130': ((304, -81263), (7176, -83263), (42, 144)),
        }[name]
        result = points.copy()
        i, = np.flatnonzero((points == a).all(1) & (np.roll(points, -1, axis=0) == b).all(1))
        result[[i, (i + 1) % len(result)]] += offset
    else:
        return None
    new = sh.Polygon(result, holes)
    if name == '08-103':
        # The actual wall return beside 08-146 takes precedence.
        for height, wall in walls:
            if height == 1000 and new.intersects(wall):
                new = sh.difference(new, wall.buffer(1, join_style='mitre'), grid_size=1)
    if not new.is_valid or new.symmetric_difference(original).area > 1800000:
        raise ValueError(f'Recheck the room front of {name}.')
    return new


def column_footprints(master, drawing_xy):
    """Use the native cut to identify the atrium posts and lab corner.
    The finish pass still clips to exposed slab beside the existing walk.
    """
    columns, _, _ = material_index(master, 1000, drawing_xy)
    atrium = sh.box(-1000, -179000, 20000, -149000)
    corner = sh.Point(-5450, -165000)
    lab_edge = sh.MultiPoint([(-7095, -159146), (-8668, -153604)])
    for p in columns.geometries:
        if atrium.covers(p) and 138000 < p.area < 143000:
            yield p.buffer(3, join_style='mitre')
        elif p.intersects(lab_edge):
            # Columns cut by the two long fronts have a thin exposed
            # remainder even after the room top has been straightened.
            yield p.buffer(4, join_style='mitre')
        elif p.distance(corner) < 300:
            # The post wraps the lab corner with two 150 mm wall reveals.
            yield p.buffer(152, join_style='mitre')
