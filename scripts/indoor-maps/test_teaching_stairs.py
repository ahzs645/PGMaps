"""Teaching Lab stair cutaways on the combined visitor and detail meshes."""
import json
import unittest

import numpy as np
import shapely as sh

from circulation_surfaces import WALK
from floor_tiles import PAGE, public_tiles
from mccaffray_stairs import DOWN, RAIL, UP, WALL
from room_walls import horizontal
from test_mccaffray_stairs import combined, stairs


class TeachingStairs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
        cls.floors = {k: combined(tiles[k], k, h) for k, h in [('1', -1000), ('2', 4400),
                                                               ('3', 7400), ('4', 10400)]}

    def test_upper_runs_match_on_both_floors_and_leave_the_descent_visible(self):
        for centre, area in [((6660, -59600), 7.9e6), ((-20500, -129550), 2.8e6)]:
            up = stairs(self.floors['3'], *centre, UP)
            down = stairs(self.floors['4'], *centre, DOWN)
            self.assertEqual(len(np.unique(up[:, 0, 1])), 13)
            self.assertEqual(len(np.unique(down[:, 0, 1])), 25)
            self.assertEqual(down[:, 0, 1].max(), 10285)
            self.assertGreater(horizontal(up, 8900).area, area)
            for y in np.unique(up[:, 0, 1]):
                self.assertTrue(horizontal(up, y).equals(horizontal(down, y)), (centre, y))
            self.assertTrue(horizontal(up, 8900).buffer(2).intersects(horizontal(up, 8785)))

    def test_native_runs_still_reach_each_landing(self):
        for centre, levels in [((6660, -59600), '123'), ((-13900, -107760), '1234'),
                               ((-15700, -140520), '12'), ((-20500, -129550), '23')]:
            for a, b in zip(levels, levels[1:]):
                up = stairs(self.floors[a], *centre, UP)
                down = stairs(self.floors[b], *centre, DOWN)
                top = {'2': 4400, '3': 7400, '4': 10400}[b]
                self.assertGreaterEqual(len(np.unique(up[:, 0, 1])), 12, (centre, a))
                self.assertLess(top - down[:, 0, 1].max(), 100, (centre, b))

    def test_open_slots_show_the_floor_below_and_landings_keep_their_finish(self):
        for k, h, bottom in [('2', 4400, 1000), ('3', 7400, 4400), ('4', 10400, 7400)]:
            flat = self.floors[k]
            backing = horizontal(flat, bottom, [0xaac3ce])
            for pt in [(6822, -59062), (-13797, -107401)]:
                self.assertTrue(backing.contains(sh.Point(pt)), (k, pt))
            landings = horizontal(flat, h + 28, [WALK])
            for pt in [(-11051, -107629), (-17300, -129683)]:
                self.assertTrue(landings.contains(sh.Point(pt)), (k, pt))
            # The northern stair starts here on a continuous Floor 2 slab.
            base = landings if k == '2' else backing
            self.assertTrue(base.contains(sh.Point(-20018, -129359)), k)
            if k != '2':
                sill = sh.Point(-16496, -129665) if k == '3' else sh.Point(-16512, -129724)
                self.assertTrue(horizontal(flat, h + 25, [0x9ecbf1]).contains(sill), k)
                self.assertGreater(landings.distance(sill), 105, k)

    def test_stair_mouths_open_and_exterior_returns_closed(self):
        for k, h in [('2', 4400), ('3', 7400), ('4', 10400)]:
            walls = horizontal(self.floors[k], h + 610, [WALL])
            for point in [(-13981, -108706), (-12926, -106162)]:
                self.assertTrue(walls.contains(sh.Point(point)), (k, point))
            if k == '3':
                for point in [(10491, -56601), (4099, -56995), (9502, -55671)]:
                    self.assertTrue(walls.contains(sh.Point(point)), point)
                barrier = walls.union(horizontal(self.floors[k], h + 1100, [RAIL]))
                for point in [(4932, -58495), (5408, -60434), (-18588, -130528), (-18184, -129138)]:
                    self.assertGreater(barrier.distance(sh.Point(point)), 350, point)
            elif k == '2':
                door = sh.Point(-18027, -131684)
                self.assertGreater(walls.distance(door), 420)
                self.assertTrue(horizontal(self.floors[k], h + 610, [0x83b9eb]).contains(door))
                self.assertTrue(walls.contains(sh.Point(-19393, -128124)))
            else:
                self.assertTrue(walls.contains(sh.Point(-19370, -128044)))


if __name__ == '__main__':
    unittest.main()
