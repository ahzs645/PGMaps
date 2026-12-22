"""Room 07-239 against the public visitor drawing. No model or photographs required."""
import json
import unittest

import numpy as np
import shapely as sh

import round_room as rr
import wall_posts as wp
from floor_tiles import PAGE, public_tiles


class RoundRoom(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tile = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))['1']
        _, cls.meta, cls.faces, *_ = wp.read('1', tile)
        cls.patch, cls.hidden = wp.Patch(), set()
        cls.room, cls.ways, cls.bench, cls.stage = rr.draw(cls.patch, cls.hidden, cls.faces, cls.meta)
        points = np.array([*cls.patch.points])
        cls.drawn = points[np.reshape(cls.patch.indices, (-1, 3))]

    def tops(self, colour):
        found = self.drawn[(self.drawn[:, 0, 3] == colour) & (np.ptp(self.drawn[:, :, 1], axis=1) == 0)]
        return {int(y): wp.plan(found[found[:, 0, 1] == y]) for y in np.unique(found[:, 0, 1])}

    def test_the_wall_and_the_steps_share_one_centre(self):
        radius = rr.measure(self.faces)[-1]
        self.assertAlmostEqual(radius, 3800, delta=15)

    def test_the_room_is_whole_and_holds_its_furniture(self):
        self.assertAlmostEqual(self.room.area / 1e6, 28.9, delta=.3)
        self.assertTrue(self.room.buffer(5).covers(sh.union_all([self.bench, self.stage])))
        self.assertLess(self.bench.intersection(self.stage).area, 1)
        self.assertFalse(any(way.intersection(self.room).area > 1e3 for way in self.ways))

    def test_nothing_is_left_below_the_new_floor(self):
        self.assertGreaterEqual(self.drawn[:, :, 1].min(), rr.FLOOR)
        left = np.delete(np.arange(len(self.faces)), sorted(self.hidden))
        low = self.faces[left]
        low = low[low[:, :, 1].min(axis=1) < -30]
        self.assertFalse(sh.contains_xy(self.room, *low[:, :, [0, 2]].mean(axis=1).T).any())

    def test_steps_show_once_and_never_cut_through_the_ceiling(self):
        steps = {**self.tops(rr.TREADS[0])}
        for y, area in self.tops(rr.TREADS[1]).items():
            steps[y] = area
        self.assertAlmostEqual(sum(a.area for a in steps.values()), sh.union_all(list(steps.values())).area, delta=2e4)
        for y, area in steps.items():
            radii = np.hypot(*(sh.get_coordinates(area) - rr.CENTRE).T)
            self.assertGreater(y, rr.soffit(max(radii.min(), rr.KEPT_FROM)) if radii.min() < 3790 else 0)

    def test_the_ceiling_is_one_smooth_slope(self):
        under = self.drawn[self.drawn[:, 0, 3] == rr.SMOOTH]
        sloping = under[(np.ptp(under[:, :, 0], axis=1) > 0) & (sh.area(sh.polygons(under[:, :, [0, 2]].astype(float))) > 100)]
        self.assertGreater(len(sloping), 20)
        points = sloping.reshape(-1, 4)
        expected = [rr.soffit(r) for r in np.hypot(*(points[:, [0, 2]] - rr.CENTRE).T)]
        self.assertLess(np.abs(points[:, 1] - expected).max(), 3)

    def test_a_moved_room_stops_the_build(self):
        away = self.faces.copy()
        away[:, :, 0] += 40000
        with self.assertRaises(ValueError):
            rr.measure(away)


if __name__ == '__main__':
    unittest.main()
