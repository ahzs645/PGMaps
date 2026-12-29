"""Test the visible stair surfaces in the shipped floor packets."""
import unittest

import numpy as np
import shapely as sh

from campus_stairs import DOWN, UP, WALK, WALL
from mccaffray_stairs import RAIL
from room_walls import horizontal


class CampusStairs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from test_floor_build import FloorBuild

        build = FloorBuild()
        cls.addClassCleanup(build.doCleanups)
        build.setUp()
        cls.flat = {}
        for level, y in zip('1234', [-1000, 4400, 7400, 10400]):
            faces = build.combined_cutaway(level, y)
            cls.flat[level] = faces[np.ptp(faces[:, :, 1], axis=1) == 0]

    def flight(self, level, box, elevations, colours):
        flat = self.flat[level]
        rows = flat[sh.contains_xy(box, flat[:, 0, 0], flat[:, 0, 2]) & np.isin(flat[:, 0, 3], colours)]
        steps = [horizontal(rows, y) for y in elevations]
        for y, step in zip(elevations, steps):
            self.assertGreater(step.area, 180000, (level, y))
        for a, b in zip(steps, steps[1:]):
            self.assertLessEqual(a.distance(b), 2, level)
        return steps

    def test_projected_nosings_meet_the_cut(self):
        for level, h, ends in [
                ('2', 4400, [(76575, -89576), (76865, -88579)]),
                ('3', 7400, [(70026, 109076), (71133, 108753)]),
                ('4', 10400, [(51492, 176368), (51822, 177504)])]:
            flat = self.flat[level]
            lip = sh.LineString(ends)
            nose = horizontal(flat, h - 50, DOWN)
            floor = horizontal(flat, h + (25 if level == '4' else 26), [WALK])
            self.assertTrue(nose.buffer(2).covers(lip), level)
            self.assertTrue(floor.buffer(2).covers(lip), level)
        # At 03-S301 the horizontal guard starts at the inner stringer.
        guard = horizontal(self.flat['4'], 11500, [RAIL])
        self.assertLess(guard.distance(sh.Point(51822, 177504)), 2)

    def test_turns_match_on_departure_and_arrival(self):
        for lower, upper, y, turn, bay, point in [
                ('2', '3', 4400, 6150, sh.box(-19200, 35700, -12500, 40000), (-12767, 39060)),
                ('3', '4', 7400, 8900, sh.box(47000, 20500, 51500, 26500), (49050, 20955))]:
            up = self.flight(lower, bay, range(y + 125, turn + 1, 125), UP)
            down = self.flight(upper, bay, range(y + 125, y + 3000, 125), DOWN)
            self.assertGreater(up[-1].area, 3e6)
            for a, b in zip(up, down):
                self.assertTrue(a.equals(b))
            flat = self.flat[lower]
            self.assertGreater(horizontal(flat, y + 1100, [RAIL]).distance(sh.Point(point)), 600)
            self.assertFalse(horizontal(flat, turn + 125, UP).intersects(bay))
        # The outgoing flight above 04-S302 stops at the turn. Its
        # high return would conceal the arriving flight immediately below.
        self.assertFalse(horizontal(self.flat['3'], 9275, UP).intersects(sh.box(-19200, 35700, -12500, 40000)))
        self.assertTrue(sh.contains_xy(horizontal(self.flat['4'], 10426, [WALK]), 50000, 20000))

    def test_agora_service_stair_reaches_its_turn(self):
        bay = sh.box(-18300, 41500, -16000, 45000)
        steps = self.flight('1', bay, range(150, 1651, 150), UP)
        self.assertGreater(steps[-1].area, 1e6)
        wall = horizontal(self.flat['1'], 610, [WALL])
        self.assertTrue(sh.contains_xy(wall, -16500, 42500))
        self.assertGreater(wall.distance(sh.Point(-16978, 41692)), 360)
