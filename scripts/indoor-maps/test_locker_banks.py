"""Check the NUGSS overlay against the public Floor 1 drawing and paths."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from circulation_surfaces import WALK
from floor_tiles import PAGE
from test_mccaffray_doors import surfaces, top


class LockerBanks(unittest.TestCase):
    def test_rows_stay_on_the_corridor_clear_of_doors_rooms_and_paths(self):
        banks = json.loads((PAGE / 'locker-banks.json').read_bytes())
        paths = json.loads(gzip.decompress((PAGE / 'indoor-paths.bin').read_bytes()))['paths']
        # Both sheets are on the main Floor 1 slab (native level 311).
        lines = [sh.LineString(np.reshape(mm, (-1, 3))[:, :2])
                 for start, end, mm in paths if start == end == 311]
        self.assertTrue(lines)
        shared, frames, sills = surfaces('1', -1000)
        walk = top(shared, 25, WALK)
        faces = np.vstack([shared, frames, sills])
        flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
        obstacles = flat[np.isin(flat[:, 0, 1], [43, 600, 610])]
        occupied = sh.STRtree([*lines, *sh.polygons(obstacles[:, :, [0, 2]])])
        rows = []
        for bank in banks:
            with self.subTest(bank=bank['range']):
                self.assertEqual((bank['floor'], bank['height']), ('1', 1))
                line = sh.LineString(np.array([bank['a'], bank['b']]) * 1000)
                row = line.buffer(150, cap_style='flat')
                self.assertLess(row.difference(walk).area, 0.001 * row.area)
                self.assertEqual(len(occupied.query(row, predicate='intersects')), 0)
                self.assertFalse(any(row.intersects(other) for other in rows))
                rows.append(row)
