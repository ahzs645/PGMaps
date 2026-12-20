"""Display-only joins from floor review dac2af1e4331978b.

Bind each approval to its floor, room keys, centre in visitor mm and exact
normalised recess polygon. Never apply a nearby match to a changed drawing.
The raw source, door thresholds and navigation remain independent.
"""
from hashlib import sha256

import numpy as np
import shapely as sh

from room_recesses import recesses


# Keys refer to the visitor drawing before model-number aliases are added.
# Two labels on the same polygon still share one physical block.
APPROVED = {
    '1': {
        (67550, 103744): ('07-507', 'a7fd825a1c73'),
        (-5182, 52545): ('07-213', '84c7e2c407fc'),
        (-11187, -38940): ('07-172', '13c05430db2d'),
        (-9793, -34148): ('07-172', 'ab1417bab6f7'),
        (-5602, -19754): ('cell-157', '33a271ecda9f'),  # 07-170
        (24632, -176616): ('10-1506', 'd2680ede1bf1'),
        (34311, -193036): ('10-1524', '1ac9fc77858c'),
        (36222, -186232): ('10-1532', 'eb971c2c00ca'),
        (18040, -177798): ('10-1504', 'b3449c0cf4d3'),
        (4257, -177764): ('10-1008', '1981c7f5e6e1'),
    },
    '2': {
        (70535, -75119): ('09-330 09-340', '92b27438062c'),
        (64301, -73304): ('09-330 09-340', '5af8ed12814c'),
    },
    '4': {
        (42919, -163234): ('10-4574', '5ebcfeb96695'),
        (54988, -2762): ('cell-34', '9f105b09b04e'),  # 05-484, finish across a glazed post
    },
}
PRINTING_CENTRE = (28023, 103475)


def fingerprint(item):
    return sha256(item.patch.normalize().wkb).hexdigest()[:12]


def reviewed_partition(item, owners, reason, expected):
    if (expected != (' '.join(sorted(owners)), fingerprint(item))
            or reason not in (None, 'No single column matches the recess', 'Check the opposite face',
                              'Cannot separate the room mesh from neighbouring faces')):
        raise ValueError(f'Recheck approved partition at {item.corner}: {owners}, {reason}.')


def printing_join(office, rings):
    """One native region carries three Printing Office numbers and one cap.

    Match the reviewed display recess but remove the arc on the full-resolution
    exterior. Keep every other vertex, the internal partitions and door holes.
    """
    outer, *holes = [np.reshape(r, (-1, 2)) for r in rings]
    matches = [r for r in recesses(sh.Polygon(outer, holes)) if r.corner == PRINTING_CENTRE]
    if len(matches) != 1 or fingerprint(matches[0]) != '903f999b4073':
        raise ValueError('Recheck the Printing Office partition.')
    cut = matches[0]
    points = np.asarray(office.exterior.coords[:-1])
    near = np.linalg.norm(points - PRINTING_CENTRE, axis=1) < 240
    ends = near & ~(np.roll(near, -1) & np.roll(near, 1))
    if set(map(tuple, points[ends])) != set(cut.chord.coords):
        raise ValueError('The Printing Office wall returns moved.')
    result = sh.Polygon(points[~near | ends], office.interiors)
    if (not result.is_valid or not result.covers(office)
            or not cut.patch.buffer(13).covers(result.difference(office))):
        raise ValueError('The Printing Office join extends beyond its post.')
    # Do not simplify the entire office again. A new starting vertex can
    # otherwise change unrelated corners of the existing selection outline.
    interior = set(cut.patch.exterior.coords[1:-2])
    pick = outer[[tuple(p) not in interior for p in outer]]
    if not sh.Polygon(pick, holes).difference(sh.Polygon(outer, holes)).equals(cut.patch):
        raise ValueError('Recheck Printing Office selection.')
    return result, [pick.ravel().tolist(), *rings[1:]]
