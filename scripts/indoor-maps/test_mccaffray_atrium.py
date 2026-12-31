"""Public cutaway regression checks for the north end of McCaffray Hall."""
import unittest

import shapely as sh

from circulation_surfaces import WALL
from floor_details import slab_top


class McCaffrayAtrium(unittest.TestCase):
    def walls(self, level, base, height):
        from test_floor_build import FloorBuild

        build = FloorBuild()
        self.addCleanup(build.doCleanups)
        build.setUp()
        faces = build.combined_cutaway(level, base)
        return slab_top(faces[faces[:, 0, 3] == WALL], height + 610)

    def test_gallery_glazing_closes_the_end_but_keeps_the_office_doors(self):
        wall = self.walls('4', 10400, 10400)
        # 03-3046B ends at glass. The final 188 mm must reach 03-3039.
        end = sh.LineString([(52550, 120893), (54398, 120355)])
        self.assertTrue(wall.buffer(2).covers(end))
        for point in [(52227, 119483), (53674, 117589), (56351, 117886),
                      (54298, 119735), (55004, 122214), (55791, 124917)]:
            self.assertTrue(wall.contains(sh.Point(point)), point)
        # 03-3046C/D, the copy room and offices 03-3039/38.
        for door in [(51709, 117702), (51367, 116528), (53240, 116100),
                     (59708, 120963), (60047, 122128)]:
            self.assertGreater(wall.distance(sh.Point(door)), 500, door)
        approach = sh.LineString([(52642, 117490), (52859, 118248), (52294, 118406)])
        self.assertGreater(approach.distance(wall), 290)

    def test_lower_plans_retain_distinct_openings(self):
        # 03-1051 double doors and 03-032 mechanical room, respectively.
        for level, base, height, door, width, points in [
            ('2', 4400, 4400, (54686, 121164), 925, [(51745, 120682), (55457, 123810), (57612, 121635)]),
            ('1', -1000, 0, (55460, 123734), 525, [(52528, 120900), (53874, 122049), (55795, 124884)]),
        ]:
            wall = self.walls(level, base, height)
            self.assertGreater(wall.distance(sh.Point(door)), width, level)
            for point in points:
                self.assertTrue(wall.contains(sh.Point(point)), (level, point))
