"""Northern Sport Centre court stair bays on the visitor's decimetre grid."""
import numpy as np


# The Lower drawing contains one run per bay and a partial stair surface.
# The Upper drawing shows both runs, the dividing wall and the return
# landing. Both outward swings in the brochure (Lower, p. 2) are opposite
# the inner doors at z=48, not at the turn. These are display doors only.
EXTERIOR_DOORS = [(-720, 43, -720, 53), (471, 43, 471, 53)]
STAIR_WALLS = [
    # Keep the perimeter either side of the doors. From z=53 to 85 on
    # the gym side a second, full-width CAD wall is already present.
    (-722, 40, -719, 43), (-722, 53, -719, 54), (-721, 97, -719, 99),
    (470, 40, 474, 43), (470, 85, 474, 97), (471, 97, 474, 99),
    # Continue the spine from the lower half-wall to the near landing.
    (-708, 54, -704, 58), (-708, 58, -705, 74),
    (456, 54, 460, 58), (456, 58, 459, 74),
]


def doorway_walls(plan):
    """The public Lower export has overlapping exterior strokes through both doors."""
    walls = np.reshape(plan['walls'], (-1, 4, 2))
    x0, z0 = walls.min(axis=1).T
    x1, z1 = walls.max(axis=1).T
    through = (z0 < 53) & (z1 > 43)
    west = (x0 >= -722) & (x1 <= -719) & through
    east = (x0 >= 470) & (x1 <= 474) & through
    if west.sum() != 1 or east.sum() != 3:
        raise ValueError('Recheck both exterior stair doorways against the Lower plan.')
    return np.flatnonzero(west | east).tolist()


def court_steps(plan):
    """Replace only the two partial Lower symbols. Preserve all other stairs."""
    def outside_bays(key, stride):
        rows = np.reshape(plan[key], (-1, stride, 2))
        end = (rows[:, :, 0].max(1) <= -693) | (rows[:, :, 0].min(1) >= 445)
        mask = end & (rows[:, :, 1].min(1) >= 42) & (rows[:, :, 1].max(1) <= 97)
        if key == 'treads':
            for x in (-704, 460):
                run = rows[mask & (rows[:, :, 0].min(1) == x)]
                if sorted(run[:, 0, 1]) != [58, 61, 64, 67, 70, 72, 75, 78, 81, 84]:
                    raise ValueError('Check the Lower court stairs against the Upper return flights.')
        return rows[~mask].ravel().tolist()

    # Like the cut walls, the steps use a compressed 600 mm display rise.
    # Each rectangle stores four plan coordinates in dm and a top in mm.
    flights = []
    for a, b, c, d in [(-719, -708, -704, -694), (446, 456, 460, 470)]:
        # Both doorways share the near landing. The half-height platform
        # at the far end connects both runs across the dividing wall.
        # Only the doors mirror. Both Lower plans show the full run on
        # the right and the break on the left, as the Upper rails confirm.
        front = (c, d)
        back = (a, b)
        left, right = (a, d + 1) if a < 0 else (a - 1, d)
        flights.extend([[left, 42, right, 54, 20], [left, 86, right, 97, 300]])
        edges = [54, 58, 61, 64, 67, 70, 72, 75, 78, 81, 86]
        for i, (lo, hi) in enumerate(zip(edges, edges[1:])):
            flights.append([front[0], lo, front[1], hi, (i + 1) * 30])
            flights.append([back[0], lo, back[1], hi, (20 - i) * 30])
    return dict(stairs=outside_bays('stairs', 3), treads=outside_bays('treads', 2), flights=flights)
