"""Public cutaway checks at the 9.1 m Conference Centre split level."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles
from room_walls import horizontal


class UpperConferenceCentre(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        raw = gzip.decompress((PAGE / 'floor-details-3.bin').read_bytes())
        meta = payload(raw)
        mesh = raw[4:4 + int.from_bytes(raw[:4], 'little')]
        _, n, _, common, _ = HEADER.unpack_from(mesh)
        vertices = np.frombuffer(mesh, '<i4', 4 * n, HEADER.size).reshape(4, n).T
        panels = vertices[meta['passageDoors']['indices']].reshape(-1, 3, 4)
        cls.panels = horizontal(panels[(panels[:, :, 1] == 9700).all(1)], 9700, [0x9ecbf1])
        tile = gzip.decompress(public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))['3'])
        source = decode(tile)[0][:HEADER.unpack_from(tile)[3] // 3]
        source = source[~np.isin(3 * np.arange(len(source)), meta['overhead'])]
        source[:, :, 1] += 7400
        faces = np.vstack([source, decode(mesh)[0][:common // 3]])
        cls.flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
        cls.rails = horizontal(cls.flat, 10200, [0x305465])
        cls.walls = horizontal(cls.flat, 9710, [0xdeded9])

    def test_three_descents_reach_their_lower_floor_without_an_intermediate_cut(self):
        steps = self.flat[np.isin(self.flat[:, 0, 3], [0xc8ded2, 0xbdd5c9])]
        for name, limits, low, high, rises in [
            ('06-S204', (-10100, 112900, -5450, 120850), 4400, 8926, 26),
            ('06-S205', (-31400, 122400, -23400, 127200), 4600, 8927, 25),
            ('06-S306', (-55000, 121850, -46500, 126300), 4400, 8943, 29),
        ]:
            inside = sh.contains_xy(sh.box(*limits), steps[:, :, 0].mean(1), steps[:, :, 2].mean(1))
            levels = np.unique(steps[inside, 0, 1])
            self.assertEqual((levels[0], levels[-1], len(levels)), (low, high, rises + 1), name)
            self.assertLess(np.diff(levels).max(), 180, name)
            self.assertNotIn(7400, levels, name)

    def test_open_stair_heads_and_guarded_returns(self):
        for landing, far_edge in [
            ((7850, 107080), (9332, 107943)),      # 06-S203
            ((-6251, 113210), (-9175, 120415)),   # 06-S204
            ((-30960, 123278), (-24118, 126356)),  # 06-S205
            ((-54650, 123006), (-47911, 124881)),  # 06-S306
        ]:
            point = sh.Point(landing)
            self.assertGreater(self.rails.distance(point), 600)
            self.assertGreater(self.walls.distance(point), 600)
            self.assertTrue(self.rails.covers(sh.Point(far_edge)))
        # The high aisle follows the rear curve, stopping at the actual void.
        self.assertTrue(self.rails.covers(sh.Point(-15500, 108820)))
        self.assertTrue(sh.contains_xy(horizontal(self.flat, 9128, [0xdcebf2]), -16000, 107380))

    def test_each_vestibule_has_two_doors_and_a_partition(self):
        sills = horizontal(self.flat, 9143, [0x9ecbf1])
        for room, entry, inside, partition in [
            ('06-308', (-2994, 110254), (-5645, 108968), (-5676, 111000)),
            ('06-313', (-18547, 106808), (-20131, 107166), (-19898, 108116)),
            ('06-318', (-35536, 123217), (-34574, 120478), (-33610, 123100)),
        ]:
            self.assertTrue(sh.contains_xy(self.walls, *partition), room)
            for centre in [entry, inside]:
                self.assertTrue(sh.contains_xy(self.panels, *centre), room)
                self.assertTrue(sh.contains_xy(sills, *centre), room)
                self.assertGreater(self.walls.distance(sh.Point(centre)), 420, room)
        # The adjoining landing has its own door, clear of the guard.
        self.assertTrue(sh.contains_xy(self.panels, -33287, 123852))
        self.assertGreater(self.rails.distance(sh.Point(-33287, 123852)), 1000)
