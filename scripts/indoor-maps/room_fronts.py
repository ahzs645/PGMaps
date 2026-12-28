"""Reviewed, display-only straight runs on Floor 1. Dimensions in drawing mm."""
import numpy as np
import shapely as sh


def meet(points, start, end):
    """Replace a stepped return with the intersection of its two long sides."""
    first, = np.flatnonzero((points == start).all(1))
    p = np.roll(points, -first, axis=0)
    last, = np.flatnonzero((p == end).all(1))
    a, b = p[0] - p[-1], p[last] - p[last + 1]
    if not 1 <= last <= 3 or abs(a @ b) > .04 * np.linalg.norm(a) * np.linalg.norm(b):
        raise ValueError(f'Recheck the corner at {start}.')
    t, _ = np.linalg.solve(np.column_stack([a, -b]), p[last] - p[0])
    return np.vstack([np.rint(p[0] + t * a), p[last + 1:]]).astype(int)


# The 400 mm post interrupts both faces of the 140 mm partition.
# Keep its original vertices for source review, but join each pair of
# aligned wall ends independently. The two rooms keep their own IDs.
OFFICE_FACES = {
    '03-011': [(41253, 154149), (41233, 154082), (41185, 154096), (41290, 154456),
               (40906, 154568), (40802, 154208), (40754, 154222), (40773, 154289)],
    '03-015': [(40734, 154155), (40754, 154222), (40802, 154208), (40795, 154184),
               (41178, 154072), (41185, 154096), (41233, 154082), (41214, 154015)],
}


def office_divider(rooms):
    ends = []
    for name, run in OFFICE_FACES.items():
        y, rings = rooms[name][:2]
        segment = sh.LineString([run[0], run[-1]])
        if y != 1600 or not sh.LinearRing(np.reshape(rings[0], (-1, 2))).covers(segment):
            raise ValueError(f'Recheck the wall beside {name}.')
        ends.extend(segment.coords)
    strip = sh.Polygon(ends)
    if not strip.is_valid or not 69000 < strip.area < 71000:
        raise ValueError('Recheck the 140 mm divider between 03-011 and 03-015.')
    # Mask the old floor-level paint under the post returns.
    return strip, 26, 0xf7f7f5


def reviewed_front(name, points, walls):
    """Update both sides of the lab divider together, keeping the door reveals."""
    original = sh.Polygon(points)
    holes = []
    if name in OFFICE_FACES:
        run = OFFICE_FACES[name]
        i, = np.flatnonzero((points == run[0]).all(1))
        p = np.roll(points, -i, axis=0)
        if not np.array_equal(p[:len(run)], run):
            raise ValueError(f'Recheck the column returns in {name}.')
        return sh.Polygon(np.vstack([p[0], p[len(run)-1:]]))
    if name in ('07-172', 'cell-157'):
        # 07-172 and 07-170 share a five-post run and a thin, doubled-back
        # edge. The visitor assigns the entire outer strip to 07-172.
        # Split it at the existing divider, keeping the 150 mm separator,
        # all three door plates, and the splayed end beside 04-122.
        if name == '07-172':
            i, = np.flatnonzero((points == (-19808, -39273)).all(1))
            j, = np.flatnonzero((points == (-13221, -22807)).all(1))
            result = np.vstack([points[:i+1], (-14874, -22326), points[j:]])
            # Leave the two previously approved straight joins and every
            # jamb intact. Match the middle box to its two collinear flanks.
            remove = {(-8408, -28925), (-8569, -29721), (-10779, -38229)}
            result = result[[tuple(q) not in remove for q in result]]
            result = meet(result, (-7147, -24601), (-6973, -24974))
            result = meet(result, (-12333, -43387), (-12679, -43552))
        else:
            i, = np.flatnonzero((points == (-11448, -12571)).all(1))
            j, = np.flatnonzero((points == (-13208, -22655)).all(1))
            result = np.vstack([(-14833, -22182), (-12571, -14414), (-13762, -13138), points[i:j+1]])
            result = meet(result, (-4418, -15143), (-4183, -15390))
            result = meet(result, (-6750, -24208), (-7091, -24409))
        new = sh.Polygon(result)
        if not new.is_valid or not 8500000 < new.area - original.area < 12100000:
            raise ValueError(f'Recheck the west seminar wall at {name}.')
        return new
    # The three rooms across the hall from 07-160/162/153 have the same
    # round posts on their outside faces. Retain the angled return at 07-772.
    if name == 'cell-97':
        i, = np.flatnonzero((points == (8038, -2610)).all(1))
        j, = np.flatnonzero((points == (8047, -3145)).all(1))
        result = points[i:j+1]
    elif name == 'cell-94':
        i, = np.flatnonzero((points == (10831, 6984)).all(1))
        j, = np.flatnonzero((points == (10664, 6411)).all(1))
        result = points[i:j+1]
    elif name == 'cell-93':
        i, = np.flatnonzero((points == (12356, 11368)).all(1))
        j, = np.flatnonzero((points == (12059, 11203)).all(1))
        result = meet(points[i:j+1], (12059, 11203), (12356, 11368))
    elif name == '10-1003':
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
