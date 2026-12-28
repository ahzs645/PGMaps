"""Public floor cutaways at the junction of Research Lab and the glazed link."""
import unittest

import numpy as np
import shapely as sh

from circulation_surfaces import WALL
from floor_details import slab_top


class ResearchBays(unittest.TestCase):
    def test_link_ends_below_04_411_and_the_lab_returns_meet(self):
        from test_floor_build import FloorBuild

        build = FloorBuild()
        self.addCleanup(build.doCleanups)
        build.setUp()
        lower = build.combined_cutaway('3', 7400)
        upper = build.combined_cutaway('4', 10400)
        # Retain the actual third-floor glazing. Check both upright and
        # horizontal triangles for projections above the roof of the link.
        link = sh.LineString([(-34583, -67743), (-33770, -64970)])
        self.assertTrue(slab_top(lower[lower[:, 0, 3] == WALL], 8010).covers(link))
        nearby = upper[(upper[:, :, 0].min(1) < -33500) & (upper[:, :, 0].max(1) > -34800)
                       & (upper[:, :, 2].min(1) < -64750)]
        footprints = sh.convex_hull(sh.multipoints(nearby[:, :, [0, 2]]))
        self.assertFalse(np.any(sh.intersects(link.buffer(150), footprints)))

        wall = slab_top(upper[upper[:, 0, 3] == WALL], 11010)
        recess = sh.LineString([(-38600, -65320), (-35250, -66300), (-34636, -64190), (-27900, -66140)])
        self.assertTrue(wall.covers(recess))
        self.assertTrue(wall.covers(sh.LineString([(-34540, -64115), (-33720, -61290)])))
        self.assertGreater(wall.distance(sh.Point(-33580, -60599)), 500)
