"""McCaffray split landing, wall return and storage bay in the shipped cutaway."""
import unittest

import numpy as np
import shapely as sh

from circulation_surfaces import WALK
from mccaffray_stairs import DOWN, WALL
from room_walls import horizontal
from vestibules import polygon


class McCaffrayEntry(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from test_floor_build import FloorBuild

        build = FloorBuild()
        cls.addClassCleanup(build.doCleanups)
        build.setUp()
        _, cls.meta = build.cutaway('2')
        faces = build.combined_cutaway('2', 4400)
        cls.flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]

    def test_both_short_runs_and_the_terrace(self):
        wall = horizontal(self.flat, 5010, [WALL])
        for p in [(42700, 122160), (44415, 121710), (44800, 123170), (43180, 123620)]:
            self.assertTrue(sh.contains_xy(wall, *p), p)
        for p in [(46082, 121204), (44023, 123412), (44830, 120520), (43610, 122200)]:
            self.assertGreater(wall.distance(sh.Point(p)), 350, p)
        terrace = horizontal(self.flat, 3000, [*DOWN, 0xc6d8de])
        self.assertTrue(terrace.covers(sh.LineString([(40000, 120340), (44500, 120340)])))
        glazing = horizontal(self.flat, 5022, [0x557e8c])
        for p in [(41000, 117865), (37500, 120950)]:
            self.assertLess(glazing.distance(sh.Point(p)), 25, p)
        lips = horizontal(self.flat, 4425, [WALK])
        for point in [(46065, 121087), (43996, 123360)]:
            self.assertTrue(sh.contains_xy(lips, *point), point)
        # Both upper flights remain open across their centre lines.
        for x, z, run in [(45410, 120780, [3200, 3400, 3600, 3800, 4000, 4200]),
                          (43750, 122500, [3175, 3350, 3525, 3700, 3875, 4050, 4225])]:
            nearby = self.flat[(np.abs(self.flat[:, 0, 0] - x) < 1800) &
                               (np.abs(self.flat[:, 0, 2] - z) < 1800)]
            for h in run:
                self.assertGreater(horizontal(nearby, h, DOWN).difference(wall).area, 0.18e6)

    def test_storage_and_the_closed_triangle_are_distinct(self):
        top = horizontal(self.flat, 5000, [0xf1f2f4])
        y, rings = self.meta['rooms']['03-1051E']
        self.assertEqual(y, 600)
        shape = polygon(rings)
        self.assertTrue(top.buffer(1).covers(shape))
        self.assertTrue(sh.contains_xy(shape, 49176, 115802))
        self.assertFalse(sh.contains_xy(shape, 46540, 119323))
        self.assertTrue(sh.contains_xy(top, 46540, 119323))
