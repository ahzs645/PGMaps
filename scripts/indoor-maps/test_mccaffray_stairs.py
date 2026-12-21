"""Check the McCaffray stairs on the combined visitor and cutaway meshes."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles
from mccaffray_stairs import DOWN, RAIL, UP, WALL
from room_walls import horizontal


def combined(tile, level, base):
    data = gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes())
    length = int.from_bytes(data[:4], 'little')
    details = decode(data[4:4 + length])[0][:HEADER.unpack_from(data, 4)[3] // 3]
    raw = gzip.decompress(tile)
    visitor = decode(raw)[0][:HEADER.unpack_from(raw)[4] // 3]
    visitor = visitor[~np.isin(np.arange(len(visitor)) * 3, payload(data)['overhead'])]
    visitor[:, :, 1] += base
    faces = np.vstack([visitor, details])
    return faces[np.ptp(faces[:, :, 1], axis=1) == 0]


def stairs(flat, x, z, colours):
    rows = flat[np.isin(flat[:, 0, 3], colours)]
    centres = rows[:, :, [0, 2]].mean(1)
    return rows[(np.abs(centres - (x, z)) < 4500).all(1)]


class McCaffrayStairs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
        cls.floors = {k: combined(tiles[k], k, h) for k, h in [('2', 4400), ('3', 7400), ('4', 10400)]}

    def test_arrivals_have_no_wall_or_guard_across_the_opening(self):
        # Pass across each former obstruction normal to the slab edge.
        for level, h, openings in [
            ('2', 4400, [(46082, 121204), (44023, 123412)]),
            ('3', 7400, [(52100, 176890), (52510, 178300), (44579, 129908), (44535, 131181)]),
            ('4', 10400, [(44580, 129907), (70575, 108923), (51690, 177100)]),
        ]:
            flat = self.floors[level]
            barrier = horizontal(flat, h + 610, [WALL]).union(horizontal(flat, h + 1100, [RAIL]))
            for point in openings:
                self.assertGreater(barrier.distance(sh.Point(point)), 340, (level, point))

    def test_split_landing_and_complete_southern_returns(self):
        landing = horizontal(stairs(self.floors['2'], 44000, 120300, DOWN), 3000)
        self.assertTrue(landing.covers(sh.Point(44060, 120260).buffer(500)))
        for level, top in [('2', 7169), ('3', 10400)]:
            south = stairs(self.floors[level], 51000, 178000, UP)
            self.assertEqual(south[:, 0, 1].max(), top)

    def test_both_upper_wells_have_matching_runs_and_turning_landings(self):
        for x, z, count in [(43500, 131000, 15), (69200, 107600, 21)]:
            up = stairs(self.floors['3'], x, z, UP)
            down = stairs(self.floors['4'], x, z, DOWN)
            self.assertEqual(len(np.unique(up[:, 0, 1])), count)
            np.testing.assert_equal(up[:, :, :3], down[:, :, :3])
            self.assertGreater(horizontal(up, 7400 + (1313 if count == 15 else 1364)).area, 3e6)

    def test_gallery_ends_and_landing_guards(self):
        for level, h in [('3', 7400), ('4', 10400)]:
            walls = horizontal(self.floors[level], h + 610, [WALL])
            for p in [(47570, 133500), (55550, 131180)]:
                self.assertTrue(walls.contains(sh.Point(p)), (level, p))
        rail = horizontal(self.floors['4'], 11500, [RAIL])
        for p, q in [((44794, 130604), (45186, 131948)), ((68518, 108876), (69843, 108490)),
                     ((69843, 108490), (70024, 109083))]:
            self.assertTrue(rail.buffer(1).covers(sh.LineString([p, q])), (p, q))
