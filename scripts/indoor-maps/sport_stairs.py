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
