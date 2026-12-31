"""Check the Floor 5 placements against the stair landings below."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from fifth_alignment import DISPLAY, PLACEMENTS, campus_xz, wing
from fifth_plans import DISPLAY as PLANS


class FifthAlignment(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        plans = json.loads(gzip.decompress(PLANS.read_bytes()))
        cls.floors = {b['code']: b['floors'][0] for b in plans['buildings']}

    def test_display_placements_keep_the_same_scale_and_handedness(self):
        self.assertEqual(json.loads(DISPLAY.read_text()), PLACEMENTS)
        for row in PLACEMENTS.values():
            linear = np.reshape(row, (2, 3))[:, :2]
            self.assertGreater(np.linalg.det(linear), 0)
            # Projecting local drawing metres to the map changes the scale slightly.
            np.testing.assert_allclose(np.linalg.svd(linear, compute_uv=False), 1, atol=.002)

    def test_each_primitive_stays_on_one_side_of_the_sheet_division(self):
        floor = self.floors['10']

        def check(points):
            first, *rest = [wing('10', x, z) for x, z in points]
            self.assertTrue(all(side == first for side in rest))
            return first

        for name, size in [('walls', 3), ('stairs', 3), ('strokes', 2), ('treads', 2)]:
            for part in np.reshape(floor[name], (-1, size, 3)):
                check(part[:, [0, 2]])
        for opening in floor['openings']:
            check(np.reshape(opening['span'], (2, 2)))
        for region in floor['regions']:
            room = floor['rooms'][region['room']]
            side = check([room['at'], *np.reshape(region['positions'], (-1, 3))[:, [0, 2]]])
            self.assertEqual(side, '10E' if room['number'] in ('10-5500', '10-S502') else '10W')

    def test_stairs_cover_the_corresponding_fourth_floor_landings(self):
        # Interior samples in the visitor's existing drawing axes. This is
        # a registration check, independent of any vertical route evidence.
        landings = {'04-S501': (-41.22, -56.68), '08-S501': (3.82, -60.24), '08-S502': (-11.28, -107.75),
                    '10-S501': (-22.60, -149.68), '10-S502': (43.78, -156.19)}
        for code, floor in self.floors.items():
            for region in floor['regions']:
                room = floor['rooms'][region['room']]
                if room['name'] != 'Stair':
                    continue
                sample = sh.Point(landings.pop(room['number']))
                points = np.reshape(region['positions'], (-1, 3))
                drawing = [campus_xz(code, x, z) for x, _, z in points]
                outline = sh.union_all(sh.polygons(np.reshape(drawing, (-1, 3, 2))))
                self.assertTrue(outline.contains(sample), room['number'])
        self.assertFalse(landings)


if __name__ == '__main__':
    unittest.main()
