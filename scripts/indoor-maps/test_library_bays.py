"""Check the Library cutaway with the published visitor and detail tiles."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode, public_tiles
from room_walls import horizontal


class LibraryBays(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tile = gzip.decompress(public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))['1'])
        data = gzip.decompress((PAGE / 'floor-details-1.bin').read_bytes())
        size = int.from_bytes(data[:4], 'little')
        detail = decode(data[4:4 + size])[0][:HEADER.unpack_from(data, 4)[3] // 3]
        visitor = decode(tile)[0][:HEADER.unpack_from(tile)[4] // 3]
        visitor = visitor[~np.isin(np.arange(len(visitor)) * 3, payload(data)['overhead'])]
        visitor[:, :, 1] -= 1000
        faces = np.vstack([visitor, detail])
        flat = faces[np.ptp(faces[:, :, 1], axis=1) == 0]
        cls.wall = horizontal(flat, 610, [0xdeded9])
        cls.bays = horizontal(flat, 600, [0xcecfd0])
        cls.rooms = horizontal(flat, 600, [0xf1f2f4])
        cls.sills = horizontal(flat, 25, [0x9ecbf1])

    def test_project_room_and_support_room_keep_separate_doors(self):
        rooms = sh.get_parts(self.rooms)
        for anchor, area in [((34797, 16033), 38.56), ((29617, 16661), 6.42)]:
            room, = rooms[sh.contains_xy(rooms, *anchor)]
            self.assertAlmostEqual(room.area / 1e6, area, delta=0.01)
        # 05-135C to 05-135A, 05-135B and the stair vestibule, then
        # 05-116 to the corridor. Do not paint the thresholds as rooms.
        for centre in [(36398, 11284), (37901, 11094), (38537, 12338), (28739, 17648)]:
            self.assertTrue(sh.contains_xy(self.sills, *centre), centre)
            self.assertGreater(self.rooms.distance(sh.Point(centre)), 80)
            self.assertGreater(self.wall.distance(sh.Point(centre)), 500)

    def test_enclosed_bays_and_office_returns(self):
        for point in [(52521, -32193), (65092, -33339)]:
            self.assertTrue(sh.contains_xy(self.bays, *point), point)
        # Four facade boxes, the double partition at the column and the
        # short returns on the angled wall and the lift approach.
        for point in [(69285, -36791), (73611, -35570), (77937, -34348), (81682, -32538),
                      (66414, -32286), (64920, -38150), (48659, -34431)]:
            self.assertTrue(sh.contains_xy(self.wall, *point), point)

    def test_lift_jambs_and_threshold(self):
        threshold = sh.LineString([(52462, -34467), (53501, -34174)])
        self.assertGreater(threshold.distance(self.wall.union(self.bays)), 525)
        self.assertLess(threshold.distance(self.wall), 540)
        # Across both leaves on the bay side of the shaft.
        self.assertTrue(self.wall.covers(sh.LineString([(53595, -33034), (53508, -32725)])))
