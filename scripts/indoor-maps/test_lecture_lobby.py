"""The Conference Centre cutaway should stop at the roof of the lower level."""
import unittest

import shapely as sh

from circulation_surfaces import PLATE, WALL
from floor_details import slab_top


class LectureLobby(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from test_floor_build import FloorBuild

        build = FloorBuild()
        cls.addClassCleanup(build.doCleanups)
        build.setUp()
        faces = build.combined_cutaway('2', 4400)
        x, z = faces[:, :, 0], faces[:, :, 2]
        lobby = (x.max(1) > 4000) & (x.min(1) < 14000) & (z.max(1) > 93000) & (z.min(1) < 111000)
        link = (x.max(1) > 71000) & (x.min(1) < 75000) & (z.max(1) > 75000) & (z.min(1) < 80000)
        cls.faces = faces[lobby | link]

    def test_only_lower_glazing_projects_past_the_cut(self):
        # The projection over the lower flight and three pieces above
        # 07-301 must disappear at both heights, including the backing.
        plates = self.faces[self.faces[:, 0, 3] == PLATE]
        for height in (4405, 4425):
            top = slab_top(plates, height)
            for point in [(10223, 95860), (72926, 76473), (73311, 77794), (73697, 79122)]:
                self.assertFalse(top.contains(sh.Point(point)), (point, height))
        walls = slab_top(self.faces[self.faces[:, 0, 3] == WALL], 5010)
        self.assertTrue(walls.contains(sh.Point(9620, 96780)))

    def test_landing_has_two_supports_and_lift_has_a_recessed_base(self):
        support = slab_top(self.faces[self.faces[:, 0, 3] == WALL], 6576)
        turn = slab_top(self.faces[self.faces[:, 0, 3] == 0xc8ded2], 6626)
        for point in [(11508, 103500), (11960, 105052)]:
            self.assertLess(turn.distance(sh.Point(point)), 3)
            self.assertLess(support.distance(sh.Point(point)), 3)
        lift = slab_top(self.faces[self.faces[:, 0, 3] == 0xaac3ce], 4390)
        self.assertTrue(lift.contains(sh.Point(8391, 101909)))
        # Retain the 06-201 exterior pair and the descending 06-S201 stair.
        self.assertGreater(support.distance(sh.Point(9585, 109537)), 1500)
        self.assertTrue(slab_top(self.faces, 5010).contains(sh.Point(9585, 109537)))
        self.assertTrue(slab_top(self.faces, 4267).contains(sh.Point(5456, 101714)))
