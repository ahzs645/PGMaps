"""The windows between rooms, as strips of glass on the map's cut walls."""
import unittest

import numpy as np
import shapely as sh

import inner_windows as iw
import wall_posts as wp
from test_split_level import added


class InnerWindows(unittest.TestCase):
    def test_a_window_is_split_at_its_posts(self):
        strips = iw.panes(np.array([0., 0.]), np.array([3000., 0.]), [1000])
        self.assertEqual([strip.bounds for strip in strips], [(30, -40, 970, 40), (1030, -40, 2970, 40)])

    def test_a_strip_moves_onto_the_wall_it_stands_beside(self):
        strip = sh.MultiPolygon([sh.box(0, -40, 1000, 40)])
        self.assertAlmostEqual(iw.onto(sh.box(-500, 60, 1500, 200), strip, np.array([0., 1.])).area, 80000, delta=1)
        self.assertEqual(iw.onto(sh.box(-500, 400, 1500, 600), strip, np.array([0., 1.])).area, 0)

    def test_every_floor_shows_its_windows_on_top_of_its_walls(self):
        # The screens of the stairs in Building 06 have no strips: `hallways-06` draws them whole.
        for level, least in {'B': 1, '1': 88, '2': 78, '3': 64, '4': 49}.items():
            faces = added(level)
            glass = faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == iw.GLASS)]
            tops = set(glass[:, 0, 1].tolist())
            walls = set(faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, 0, 3] == wp.WALL)][:, 0, 1].tolist())
            self.assertLessEqual({y - iw.OVER for y in tops}, walls | {wp.BASES[level] + wp.CUT})
            area = wp.plan(glass).buffer(iw.ASIDE + iw.WIDE)
            seen = sum(area.contains(sh.Point((a + b) / 2)) or area.distance(sh.Point((a + b) / 2)) < iw.POST
                       for a, b, _ in iw.shown(level))
            self.assertGreaterEqual(seen, least, level)


if __name__ == '__main__':
    unittest.main()
