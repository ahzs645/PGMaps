"""Check the cutaway together with the public visitor, without private model files."""
import gzip
import unittest

import shapely as sh
from shapely.ops import substring

from centre_washrooms import BANKS
from circulation_surfaces import WALL
from floor_patches import payload
from floor_tiles import PAGE
from test_mccaffray_doors import surfaces, top
from vestibules import polygon


class WallReturns(unittest.TestCase):
    def test_building_10_both_wings_and_west_stair(self):
        for floor, height in zip('234', (4400, 7400, 10400)):
            with self.subTest(floor=floor):
                shared, panels, _ = surfaces(floor, height)
                walls = top(shared, height + 610, WALL)
                # Three sides round the north-west stair. Check the entire
                # run including every gap between the old masonry piers.
                surround = sh.LineString([(-20710, -150422), (-22714, -143507),
                                          (-25771, -144383), (-23805, -151310)])
                self.assertTrue(walls.buffer(15).covers(surround))
                # The continuous top spans the landing and both flights.
                rim = substring(surround, 1600, -1600)
                self.assertTrue(top(shared, height + 625, WALL).buffer(15).covers(rim))
                lower = {'2': 1000, '3': 4400, '4': 7400}[floor]
                self.assertTrue(sh.contains_xy(top(shared, lower - 10, 0xaac3ce), -23598, -146214))
                # The vestibule returns beside the two washroom banks.
                for ends in [[(2596, -171994), (-649, -172924)], [(26819, -161478), (23128, -160420)]]:
                    self.assertTrue(walls.buffer(15).covers(sh.LineString(ends)))
                if floor == '4':
                    # Passage mode still has an unobstructed stair entrance.
                    opening = sh.LineString([(-21108, -150703), (-21877, -150923)])
                    self.assertGreater(walls.distance(opening), 90)
                    self.assertTrue(top(panels, height + 600, 0x9ecbf1).covers(opening))
                    # 10-4588 front and the privacy partition in 10-4594.
                    for ends in [[(27330, -165900), (29108, -159700)], [(25645, -165573), (23944, -165085)]]:
                        self.assertTrue(walls.buffer(15).covers(sh.LineString(ends)))

    def test_washroom_picks_include_the_cubicles_and_follow_the_raised_finish(self):
        for level, height in zip('1234', (1000, 4400, 7400, 10400)):
            shared, _, _ = surfaces(level, -1000 if level == '1' else height)
            raised = top(shared, height + 600, 0xbce7f1)
            walls = top(shared, height + 610, WALL)
            rooms = payload(gzip.decompress((PAGE / f'floor-details-{level}.bin').read_bytes()))['rooms']
            for number, doors in BANKS[level].items():
                with self.subTest(room=number):
                    room = polygon(rooms[number][1])
                    self.assertTrue(room.is_valid)
                    self.assertAlmostEqual(room.area / 1e6, 22.4 if doors == 4 else 18.6, delta=0.5)
                    self.assertLess(room.difference(raised).area, 6000)
                    self.assertLess(room.intersection(walls).area, 6000)

    def test_teaching_lab_unassigned_bay_keeps_its_floor_inside_the_four_returns(self):
        shared, _, _ = surfaces('4', 10400)
        walls = top(shared, 11010, WALL)
        void = sh.Polygon([(4969, -82399), (5873, -79246), (2506, -78280), (1602, -81434)])
        self.assertTrue(walls.buffer(15).covers(void.boundary))
        self.assertGreater(walls.distance(void.centroid), 1450)
        bay, = [p for p in sh.get_parts(top(shared, 10428, 0xaac3ce)) if p.contains(void.centroid)]
        self.assertAlmostEqual(bay.area / 1e6, 10.60, delta=0.01)

    def test_both_glazed_lift_backs_stop_at_the_returns(self):
        for level, height in zip('1234', (1000, 4400, 7400, 10400)):
            shared, _, _ = surfaces(level, -1000 if level == '1' else height)
            panes = top(shared, height + 622, 0x557e8c)
            for ends in [[(2950, -168813), (4475, -168382)], [(19282, -162351), (21430, -162976)]]:
                self.assertTrue(panes.buffer(10).covers(sh.LineString(ends)), (level, ends))
