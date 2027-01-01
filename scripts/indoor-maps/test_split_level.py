"""Building 06's Floor 3 stands 1.7 m above the campus one. Its outside walls have to reach it."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

import split_level
import wall_posts as wp
from floor_tiles import PAGE


def added(level):
    """The triangles `wall_posts.py` adds to a floor, in absolute millimetres."""
    raw = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
    posts = json.loads(raw[4 + int.from_bytes(raw[:4], 'little'):])['posts']
    points = np.cumsum(np.array(posts['points']), axis=1).T
    return points[np.cumsum(posts['indices']).reshape(-1, 3)]


class SplitLevel(unittest.TestCase):
    def box(self, low, high, colour, at=0):
        a, b, c, d = (0, low, at, colour), (5000, low, at, colour), (0, high, at, colour), (5000, high, at, colour)
        return [[a, b, c], [c, b, d]]

    def test_cuts_the_wall_to_the_band_and_keeps_windows(self):
        shell = np.array(self.box(7400, 10400, 0x96abb4) + self.box(7425, 8850, 0x305465) + self.box(4400, 7400, 0x8a9da9)
                         + self.box(7400, 10400, 0x96abb4, at=9000))
        found = list(split_level.band(shell, sh.LineString([(0, 0), (5000, 0)]), 7400, 9100))
        self.assertEqual([row[1:] for row in found], [(7400, 9100, split_level.BELOW), (7425, 8850, 0x305465)])

    def test_joins_a_slab_and_its_finish(self):
        def plate(y, size):
            a, b, c, d = (0, y, 0), (size, y, 0), (0, y, size), (size, y, size)
            return [[(*p, wp.PLATE) for p in t] for t in ((a, b, c), (c, b, d))]
        faces = np.array(plate(9105, 12000) + plate(9125, 11000) + plate(7405, 20000))
        (top, area), = split_level.higher(faces, 7400)
        self.assertEqual((top, area.area), (9105, 144e6))

    def test_the_wall_of_06_reaches_its_floor(self):
        faces = added('3')
        band = faces[(faces[:, 0, 3] == split_level.BELOW) & (faces[:, :, 1].min(axis=1) == 7400) & (faces[:, :, 1].max(axis=1) > 9000)]
        lines = sh.union_all([sh.LineString(np.unique(f[:, [0, 2]], axis=0)) for f in band])
        # The long side past 06-305 to 06-307, and the end wall of stair 06-S201.
        for side in ([(916, 126030), (6851, 116064)], [(8199, 100142), (10034, 97060)]):
            line = sh.LineString(side)
            self.assertGreater(line.intersection(lines.buffer(20)).length, .95 * line.length)


if __name__ == '__main__':
    unittest.main()
