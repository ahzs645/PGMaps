"""Room 07-239 against the public visitor drawing. No model or photographs required."""
import json
import unittest

import numpy as np
import shapely as sh

import outdoor_stairs as stairs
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

    def test_the_stage_and_the_bench_share_the_centre_of_the_room(self):
        front = sh.get_coordinates(self.stage) - rr.CENTRE
        along, north = front @ rr.ALONG, front @ rr.NORTH
        # From corner to corner of the curved wall, as far out on both sides.
        self.assertAlmostEqual(along.max(), -along.min(), delta=60)
        self.assertGreater(along.max(), 1700)
        self.assertAlmostEqual(along[north.argmax()], 0, delta=120)
        for area in (self.stage, self.bench):
            middle = np.array(area.centroid.coords[0]) - rr.CENTRE
            self.assertAlmostEqual(middle @ rr.ALONG, 0, delta=40)
        near = np.hypot(*(sh.get_coordinates(self.bench) - rr.CENTRE).T)
        self.assertAlmostEqual(near.min(), rr.BENCH_FRONT, delta=5)

    def test_the_stairs_end_in_one_level_face_at_the_height_of_the_walls(self):
        self.assertLessEqual(self.drawn[:, :, 1].max(), wp.CUT)
        face = self.tops(stairs.SECTION)
        self.assertEqual(list(face), [wp.CUT])
        self.assertEqual(len(wp.parts(face[wp.CUT], 1e4)), 1)
        ring = sh.Point(rr.CENTRE).buffer(3790, 64)
        self.assertLess(face[wp.CUT].intersection(ring).area, 1e3)
        self.assertLess(face[wp.CUT].intersection(sh.union_all(list(self.tops(wp.WALL).values()))).area, 1e3)

    def test_steps_show_once_and_none_stands_over_the_room(self):
        steps = {**self.tops(stairs.TREADS[0]), **self.tops(stairs.TREADS[1])}
        self.assertEqual(sorted(steps), [126, 251, 377, 503])
        whole = sh.union_all(list(steps.values()))
        self.assertAlmostEqual(sum(a.area for a in steps.values()), whole.area, delta=2e4)
        self.assertLess(whole.intersection(sh.Point(rr.CENTRE).buffer(3790, 64)).area, 1)

    def test_a_moved_room_stops_the_build(self):
        away = self.faces.copy()
        away[:, :, 0] += 40000
        with self.assertRaises(ValueError):
            rr.measure(away)


class OutdoorStairs(unittest.TestCase):
    def test_the_others_end_as_high_as_the_walls_and_leave_the_stairs_inside_alone(self):
        tile = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))['1']
        faces = wp.read('1', tile)[2]
        patch, hidden = wp.Patch(), set()
        stairs.draw('1', patch, hidden, faces)
        drawn = np.array([*patch.points])[np.reshape(patch.indices, (-1, 3))]
        self.assertEqual(drawn[:, :, 1].max(), wp.CUT)
        areas = sh.union_all([sh.Polygon(np.multiply(a, 1000)) for a in stairs.AREAS])
        left = np.delete(faces, sorted(hidden), axis=0)
        steps = left[np.isin(left[:, 0, 3], stairs.STEPS) & (left[:, :, 1].max(axis=1) > 30)]
        self.assertFalse(sh.contains_xy(areas, *steps[:, :, [0, 2]].mean(axis=1).T).any())
        # The stair of the Library's lobby is beside the outdoor one, and keeps every step up to Floor 2.
        lobby = sh.box(48300, 21000, 50600, 25600)
        for some in (faces, left):
            top = some[np.isin(some[:, 0, 3], stairs.TREADS) & sh.contains_xy(lobby, *some[:, :, [0, 2]].mean(axis=1).T)]
            self.assertEqual(len(np.unique(top[:, 0, 1])), 15)


if __name__ == '__main__':
    unittest.main()
