"""Teaching Lab checks on the exported visitor geometry, in millimetres."""
import gzip
import unittest

import shapely as sh

from circulation_surfaces import WALK
from floor_patches import payload
from floor_tiles import PAGE
from test_mccaffray_doors import surfaces, top


class TeachingLab(unittest.TestCase):
    def test_lift_has_a_recess_below_the_clear_entrance_on_each_floor(self):
        for level, base, stop in [('1', -1000, 1000), ('2', 4400, 4400), ('3', 7400, 7400), ('4', 10400, 10400)]:
            shared, _, _ = surfaces(level, base)
            self.assertTrue(sh.contains_xy(top(shared, stop-10, 0xaac3ce), -3000, -73900), level)
            walls = top(shared, stop+610, 0xdeded9)
            approach = sh.LineString([(-1258, -74058), (-3000, -73550)])
            self.assertGreater(walls.distance(approach), 430)
            if level != '1':
                self.assertTrue(sh.contains_xy(top(shared, stop+28, 0xaac3ce), 3390, -80230), level)

    def test_deep_reveals_are_filled_and_only_a_narrow_panel_rises(self):
        for level, h, deep, pair in [
            ('2', 4400, [(-4205, -75624)], (3505, -62450)),
            ('3', 7400, [(-2187, -62010), (5279, -77814), (-11137, -73259)], (3510, -62471)),
            ('4', 10400, [], (3494, -62447)),
        ]:
            shared, frames, _ = surfaces(level, h)
            fill = top(shared, h+24, WALK)
            sills = top(shared, h+43, 0x9ecbf1)
            panels = top(frames, h+600, 0x9ecbf1)
            for point in [*deep, pair]:
                centre = sh.Point(point)
                span, = [p for p in sh.get_parts(sills) if p.contains(centre)]
                self.assertTrue(panels.buffer(1).covers(span), point)
                self.assertAlmostEqual(span.boundary.distance(centre), 75, delta=2)
                if point in deep:
                    self.assertGreater(fill.boundary.distance(centre), 430, point)
                    self.assertTrue(fill.contains(centre))

    def test_room_sills_are_separate_from_the_passage_panels(self):
        shared, frames, room_sills = surfaces('2', 4400)
        for point in [(4332, -86170), (42, -96111)]:
            self.assertTrue(sh.contains_xy(top(room_sills, 4443, 0x9ecbf1), *point))
            self.assertFalse(sh.contains_xy(top(frames, 5000, 0x9ecbf1), *point))
        meta = payload(gzip.decompress((PAGE / 'floor-details-2.bin').read_bytes()))
        self.assertEqual(meta['rooms']['08-219'][0], 600)
        self.assertTrue(sh.contains_xy(top(shared, 5000, 0xf1f2f4), -8907, -80053))
