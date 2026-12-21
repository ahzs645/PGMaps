"""Check stair widths, landings and guards against the displayed cutaways."""
import unittest

import numpy as np
import shapely as sh

from centre_stairs import EAST, WEST
from floor_details import slab_top


def near(faces, centre, radius=3750):
    # Keep long deck triangles that cross the landing.
    xy = faces[:, :, [0, 2]] - centre
    return faces[((xy.min(1) < radius) & (xy.max(1) > -radius)).all(1)]


class CentreStairs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from test_floor_build import FloorBuild
        build = FloorBuild()
        cls.addClassCleanup(build.doCleanups)
        build.setUp()
        cls.faces = {k: build.combined_cutaway(k, h) for k, h in zip('1234', [-1000, 4400, 7400, 10400])}

    def test_north_returns_meet_the_landings_across_the_full_1400_mm(self):
        base = near(self.faces['1'], WEST[0])
        first = slab_top(base[np.isin(base[:, 0, 3], [0xbdd5c9, 0xc8ded2])], 4211)
        self.assertAlmostEqual(first.area, 1400 * 300, delta=3000)
        for level, y in zip('234', [4400, 7400, 10400]):
            for ends, rise in [(WEST, 189 if level == '2' else 167), (EAST, 170 if level == '2' else 150)]:
                f = near(self.faces[level], ends[0])
                lip = sh.LineString(ends)
                tread = slab_top(f[np.isin(f[:, 0, 3], [0x90b6ae, 0xbcd7d0])], y - rise)
                self.assertAlmostEqual(tread.area, 1400 * 300, delta=3000)
                self.assertGreater(tread.buffer(1).intersection(lip).length, 1395)
                deck = slab_top(f[f[:, 0, 3] == 0xdcebf2], y + 25)
                self.assertTrue(deck.buffer(1).covers(lip))
                riser = f[(f[:, 0, 3] == 0x628d87) & (f[:, :, 1].max(1) == y + 25)]
                self.assertEqual(len(riser), 2)
                self.assertEqual(riser[:, :, 1].min(), y - 50)

    def test_south_landing_extensions_have_a_full_width_riser(self):
        for level, y in zip('234', [4400, 7400, 10400]):
            for centre, first_rise in [((22000, -191400), 170), ((-1000, -186200), 162)]:
                f = near(self.faces[level], centre)
                riser = f[(f[:, 0, 3] == 0x628d87) & (f[:, :, 1].max(1) == y + 25)]
                endpoints = np.unique(riser[:, :, [0, 2]].reshape(-1, 2), axis=0)
                self.assertEqual(len(endpoints), 2)
                lip = sh.LineString(endpoints)
                rise = first_rise if level == '2' else 150
                last = slab_top(f[np.isin(f[:, 0, 3], [0x90b6ae, 0xbcd7d0])], y - rise)
                # The nosing extends another 12 mm beyond the full tread.
                self.assertGreater(last.buffer(15).intersection(lip).length, 1395)

    def test_south_west_turn_joins_both_runs_and_keeps_the_approach_open(self):
        for level, last, guard in [('3', 9050, 8500), ('4', 10250, 11500)]:
            f = near(self.faces[level], (-1000, -186200))
            treads = f[np.isin(f[:, 0, 3], [0xbdd5c9, 0xc8ded2, 0x90b6ae, 0xbcd7d0])
                       & (f[:, :, 1].min(1) >= 7550)]
            steps = [slab_top(treads, y) for y in range(7550, last + 1, 150)]
            self.assertEqual(treads[:, :, 1].max(), last)
            for a, b in zip(steps, steps[1:]):
                self.assertLess(a.distance(b), 2)
            self.assertGreater(steps[10].area, 4.5e6)
            rail = slab_top(f[f[:, 0, 3] == 0x305465], guard)
            start = sh.Point(-2216, -185360)
            if level == '3':
                self.assertGreater(rail.distance(start), 600)
            else:
                self.assertLess(rail.distance(start), 2)
                self.assertFalse(rail.intersects(steps[-1].buffer(-100)))

    def test_south_west_exterior_and_vestibule_enclose_the_flight(self):
        f = near(self.faces['4'], (-1000, -186000), 4600)
        walls = slab_top(f[f[:, 0, 3] == 0xdeded9], 11010)
        for point in [(-2707, -186641), (392, -185766), (-118, -189848), (-3529, -183548),
                      (-2202, -182654), (-2214, -188975), (1135, -188029)]:
            self.assertTrue(sh.contains_xy(walls, *point), point)
        door = slab_top(f[f[:, 0, 3] == 0x9ecbf1], 10425)
        self.assertTrue(sh.contains_xy(door, -1451, -182442))
        self.assertFalse(walls.intersects(door.buffer(-2)))
        lining = f[(f[:, 0, 3] == 0x819ba9) & (f[:, :, 1].min(1) == 7390)
                   & (f[:, :, 1].max(1) == 10405)]
        edges = lining[:, :, [0, 2]][lining[:, :, 1] == 10405]
        ring = sh.MultiPoint(edges).convex_hull
        self.assertTrue(sh.contains_xy(ring, -1000, -186200))
        self.assertGreater(ring.area, 12.6e6)
