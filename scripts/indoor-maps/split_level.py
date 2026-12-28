"""The outside walls between two floors, where a building's floor lies above the campus one.

The map cuts every building at the campus height of the floor on show. Building 06's Floor 3 is
1.7 m higher than that, so its outside walls and windows ended below its floor and left a pale band
along the whole side. The band goes with the floor, in the colour of the storey under it.
"""
import gzip

import numpy as np
import shapely as sh

import wall_posts as wp
from floor_tiles import PAGE, decode

STEP = 1000  # a floor at least this far above the campus one
WALLS = (0x758c9c, 0x7895a5, 0x8a9da9, 0x96abb4)
WINDOWS = (0x305465, 0x9ccbd2, 0x4e8794)
BELOW = 0x8a9da9
REACH = 600  # from the edge of the floor to the outside of its wall


def higher(faces, base):
    """The floors that lie above the campus one, as (height, area)."""
    flat = (np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == wp.PLATE)
    heights = faces[:, 0, 1]
    found = np.unique(heights[flat & (heights >= base + STEP)])
    # The slab and the thin finish on it are one floor.
    for some in np.split(found, np.flatnonzero(np.diff(found) > 100) + 1) if len(found) else ():
        area = wp.union([wp.plan(faces[flat & (heights == top)]) for top in some])
        if area.area > 100e6:
            yield int(some[0]), area


def band(shell, edge, low, high):
    """The upright faces of the shell along `edge`, as (line, foot, top, colour), cut to the band."""
    upright = (np.ptp(shell[:, :, 1], axis=1) > 0) & np.isin(shell[:, 0, 3], WALLS + WINDOWS)
    near = upright & (shell[:, :, 1].min(1) < high) & (shell[:, :, 1].max(1) > low)
    zone, seen = edge.buffer(REACH), set()
    for face in shell[near]:
        ends = np.unique(face[:, [0, 2]], axis=0)
        if len(ends) != 2:
            continue
        line = sh.LineString(ends)
        if line.intersection(zone).length < .5 * line.length:
            continue
        foot, top = max(low, int(face[:, 1].min())), min(high, int(face[:, 1].max()))
        colour = int(face[0, 3])
        key = (*map(int, ends.ravel()), foot, top, BELOW if colour in WALLS else colour)
        if key not in seen:
            seen.add(key)
            yield line, *key[4:]


def draw(level, patch, faces, folder=PAGE):
    base = wp.BASES[level]
    if level in ('B', '1'):
        return 0  # The ground, not a floor, is under these.
    shell = None
    count = 0
    for top, area in higher(faces, base):
        if shell is None:
            shell = decode(gzip.decompress((folder / 'campus-exterior.bin').read_bytes()))[0]
        for line, foot, head, colour in band(shell, area.boundary, base, top):
            patch.side(line, foot, head, colour)
            count += 1
    return count
