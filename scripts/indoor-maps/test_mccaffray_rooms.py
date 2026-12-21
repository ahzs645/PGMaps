"""Check visible McCaffray walls, clear doors and their pick surfaces."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles
from room_walls import horizontal
from vestibules import polygon


class McCaffrayRooms(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tile = gzip.decompress(public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))['3'])
        data = gzip.decompress((PAGE / 'floor-details-3.bin').read_bytes())
        size = int.from_bytes(data[:4], 'little')
        detail = decode(data[4:4 + size])[0][:HEADER.unpack_from(data, 4)[3] // 3]
        meta = payload(data)
        visitor = decode(tile)[0][:HEADER.unpack_from(tile)[4] // 3]
        visitor = visitor[~np.isin(np.arange(len(visitor)) * 3, meta['overhead'])]
        visitor[:, :, 1] += 7400
        faces = np.vstack([visitor, detail])
        cls.flat = faces[(np.ptp(faces[:, :, 1], axis=1) == 0) & (faces[:, :, 2].max(1) > 100000)]
        cls.wall = horizontal(cls.flat, 8010, [0xdeded9])
        cls.rooms = meta['rooms']

    def test_returns_and_door_clearances(self):
        for p in [(55778, 119792), (49299, 115696), (49496, 118447), (58244, 124817),
                  (60628, 127224), (59888, 129810), (60702, 118499), (56204, 115203),
                  (65220, 114944), (61033, 125736), (60676, 126002), (60810, 132708)]:
            self.assertTrue(sh.contains_xy(self.wall, *p), p)
        for p in [(59557, 136847), (56354, 112112), (57618, 119256), (59273, 119764),
                  (68335, 110168), (68658, 111275), (68079, 114112), (66972, 114436),
                  (59475, 127558), (60168, 125317), (51095, 117981), (52158, 117487)]:
            self.assertGreater(self.wall.distance(sh.Point(p)), 395, p)

    def test_select_only_the_visible_top(self):
        for name, colour in [('03-2026', 0xc9b9ed), ('03-2029', 0xf1f2f4)]:
            height, rings, anchor = self.rooms[name]
            self.assertEqual(height, 600)
            area = polygon(rings)
            self.assertTrue(sh.contains_xy(area, *anchor))
            top = horizontal(self.flat, 8000, [colour])
            self.assertTrue(top.buffer(2).covers(area), name)
            self.assertFalse(area.intersects(self.wall.buffer(-2)), name)

        suite = horizontal(self.flat, 7426, [0xdcebf2])
        for name, point in [('03-2038', (60718, 113840)), ('03-2039', (55063, 117819)),
                            ('03-2041', (65924, 112726)), ('03-2052', (50353, 116820))]:
            height, rings = self.rooms[name]
            self.assertEqual(height, 25)
            area = polygon(rings)
            self.assertTrue(sh.contains_xy(area, *point), name)
            self.assertTrue(suite.buffer(2).covers(area), name)
            self.assertFalse(area.intersects(self.wall.buffer(-2)), name)
