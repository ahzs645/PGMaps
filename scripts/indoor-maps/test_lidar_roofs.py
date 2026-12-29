"""Checks for the roofs shaped from LiDAR. No model or survey points required."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_tiles import HEADER, PAGE, decode
from lidar_roofs import BLOCKS, FLAT, UPPERS, Roof, replace


class LidarRoofs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mesh = gzip.decompress((PAGE / 'campus-exterior.bin').read_bytes())
        cls.faces = decode(cls.mesh)[0].astype(int)
        cls.plans = sh.polygons(cls.faces[:, :, [0, 2]] / 1000)
        cls.tree = sh.STRtree(cls.plans)

    def height(self, x, z):
        """The highest surface over a point, in metres."""
        top = -99
        for i in self.tree.query(sh.Point(x, z), predicate='intersects'):
            face = self.faces[i].astype(float)
            if self.plans[i].area > 1e-6:
                m = np.column_stack([face[:, [0, 2]] / 1000, np.ones(3)])
                top = max(top, np.linalg.solve(m, face[:, 1]) @ [x, z, 1] / 1000)
        return top

    def test_the_roofs_stand_at_the_surveyed_heights(self):
        for name, spot, survey in (
                ('10 centre valley', (9.5, -160), 20.3), ('10 west crown', (-10.5, -169), 22.2),
                ('10 main roof', (-20, -178), 17.6), ('08 penthouse', (-2, -95), 21.9),
                ('08 main roof', (8, -96), 18.5), ('04 penthouse', (-34, -40), 22.65),
                ('04 round hall', (-23, -6), 20.4), ('05 crown', (51.8, -7.5), 20.6),
                ('03 ridge', (53.4, 143), 21.4), ('03 plant room', (61, 171), 21.6), ('06', (-60, 125), 13.85),
                ('06 theatre', (-22, 115), 14.9), ('09 north', (55, -97), 6.25), ('09 wave', (57, -82.5), 11.1),
                ('09 south', (60, -74), 7.4), ('04 to 08', (-22, -69), 12.55), ('10 to 08', (-16, -138), 9.33)):
            self.assertAlmostEqual(self.height(*spot), survey, delta=0.3, msg=name)

    def test_a_second_run_changes_nothing(self):
        self.assertTrue((self.faces[:, :, 3] == FLAT).any())
        self.assertEqual(replace(self.mesh), (self.mesh, []))

    def test_none_of_the_replaced_penthouses_is_left(self):
        tops = self.faces[:, :, 1]
        level = np.ptp(tops, axis=1) == 0
        for top in UPPERS.values():
            left = level & (tops[:, 0] == top) & (self.faces[:, 0, 3] != FLAT)
            self.assertFalse(left.any(), top)

    def test_new_roofs_are_surfaces_that_the_ground_cannot_cut(self):
        *_, common, plain = HEADER.unpack_from(self.mesh)
        mine = np.flatnonzero((self.faces[:, :, 3] == FLAT).all(axis=1)) * 3
        self.assertTrue(((mine >= common) & (mine < plain)).all())

    def test_nothing_above_the_ground_pass_stands_at_the_floor_line(self):
        # The page stretches corners at exactly 0 down to the ground.
        *_, common, plain = HEADER.unpack_from(self.mesh)
        self.assertTrue((self.faces[common // 3:plain // 3, :, 1] != 0).all())

    def test_a_profile_and_a_grid_meet_their_own_heights(self):
        for name, _, ring, shape in BLOCKS:
            if not isinstance(shape, dict) or not isinstance(ring, list):
                continue
            pieces = Roof(sh.Polygon(ring), shape).pieces
            covered = sh.union_all([p for p, *_ in pieces], grid_size=0.001)
            self.assertLess(sh.Polygon(ring).difference(covered).area, 0.1, name)
            ends = [h for _, h in shape['profile']] if 'profile' in shape else []
            ends += [h for row in shape.get('grid', []) for h in row]
            if ends:
                found = [t @ [*c, 1] for p, t, _ in pieces for c in sh.get_coordinates(p)]
                self.assertAlmostEqual(max(found), max(ends), delta=1)
                self.assertAlmostEqual(min(found), min(ends), delta=1)

    def test_the_photo_landmarks_follow_the_roofs(self):
        edges = json.loads(gzip.decompress((PAGE / 'campusPhotoEdges.bin').read_bytes()))['edges']
        heights = {row[i] for row in edges if row[0] == 'roofline' and row[1] < 0 for i in (3, 6)}
        self.assertNotIn(UPPERS[19200], heights)
        self.assertTrue({21910, 22670, 20400} <= heights)
        self.assertEqual(len({row[1] for row in edges if row[1] < 0}), sum(row[1] < 0 for row in edges))


if __name__ == '__main__':
    unittest.main()
