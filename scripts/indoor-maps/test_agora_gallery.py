"""Upper Agora theatre entries in the public Floor 2 cutaway."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_patches import payload
from floor_tiles import HEADER, PAGE, decode
from room_walls import horizontal


class UpperAgora(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        packet = gzip.decompress((PAGE / 'floor-details-2.bin').read_bytes())
        meta = payload(packet)
        mesh = packet[4:4 + int.from_bytes(packet[:4], 'little')]
        _, n, _, common, plain = HEADER.unpack_from(mesh)
        points = np.frombuffer(mesh, '<i4', 4 * n, HEADER.size).reshape(4, n).T
        panels = points[meta['passageDoors']['indices']].reshape(-1, 3, 4)
        cls.panels = panels[np.ptp(panels[:, :, 1], axis=1) == 0]
        faces = decode(mesh)[0]
        common_faces = faces[:common // 3]
        cls.caps = faces[common // 3:plain // 3]
        cls.sides = common_faces[np.ptp(common_faces[:, :, 1], axis=1) > 0]
        cls.rows = faces[plain // 3:]
        cls.flat = common_faces[np.ptp(common_faces[:, :, 1], axis=1) == 0]

    def test_seating_keeps_the_teaching_colour_out_of_the_gallery_and_stair(self):
        seating = horizontal(self.flat, 0, [0xffce7c])
        lower = horizontal(self.flat, 0, [0xaac3ce])
        gallery = horizontal(self.flat, 3000, [0xdcebf2])
        self.assertEqual(len(sh.get_parts(seating)), 2)
        self.assertLess(seating.intersection(lower).area, 1)
        self.assertLess(seating.intersection(gallery).area, 1000)
        for x, z in [(-12680, 53400), (-12000, 55900), (-2800, 87350), (-3600, 84800)]:
            self.assertTrue(sh.contains_xy(seating, x, z))
        for x, z in [(-10630, 68320), (-19000, 61000)]:
            self.assertTrue(sh.contains_xy(lower, x, z))
        flat = self.rows[np.ptp(self.rows[:, :, 1], axis=1) == 0]
        self.assertEqual(set(flat[:, 0, 3]), {0xffce7c, 0xf7af52, 0xf8b65f, 0xf9bd6a,
                                              0xfbc373, 0xfcc97c, 0xfdcf84, 0xfed58b})
        self.assertTrue((self.rows[np.ptp(self.rows[:, :, 1], axis=1) > 0, 0, 3] == 0xdab069).all())

    def test_double_thresholds_and_clear_gallery_access(self):
        sills = horizontal(self.flat, 3043, [0x9ecbf1])
        panels = horizontal(self.panels, 3600, [0x9ecbf1])
        walls = horizontal(self.flat, 3610, [0xdeded9])
        deck = horizontal(self.flat, 3000, [0xdcebf2])
        for number, outer, inner in [
            ('07-277', (-15455, 63074), (-16052, 61024)),
            ('07-279', (-5320, 60124), (-5928, 58078)),
            ('07-274', (-10370, 80580), (-9794, 82690)),
            ('07-272', (-212, 77624), (360, 79734)),
        ]:
            for centre in [outer, inner]:
                self.assertTrue(sh.contains_xy(sills, *centre), number)
                self.assertTrue(sh.contains_xy(panels, *centre), number)
            line = sh.LineString([outer, inner])
            self.assertTrue(deck.covers(line), number)
            self.assertGreater(walls.distance(line), 455, number)
        for x, z in [(-14222, 61987), (-9252, 80937), (-487, 56256), (5765, 78284)]:
            self.assertTrue(sh.contains_xy(panels, x, z))

    def test_rear_aisles_reach_the_vestibules_without_covering_the_lounge(self):
        aisles = horizontal(self.flat, 3000, [0xffce7c])
        lounge = horizontal(self.flat, 3000, [0xdcebf2])
        self.assertEqual(len(sh.get_parts(aisles)), 2)
        self.assertLess(aisles.intersection(lounge).area, 1)
        self.assertAlmostEqual(aisles.area / 1e6, 41.45, delta=0.02)
        for centre in [(-8233, 58142), (-7131, 82592)]:
            self.assertTrue(sh.contains_xy(aisles, *centre))
        for centre in [(-15455, 63074), (-5320, 60124), (-10370, 80580), (-212, 77624)]:
            self.assertTrue(sh.contains_xy(lounge, *centre))

    def test_upper_entry_route_clears_the_guards_and_follows_both_flights(self):
        entries = json.loads((PAGE / 'approaches.json').read_bytes())['candidates']
        entry, = [e for e in entries if e['room'] == '07-276']
        points = np.array([[entry['x'], entry['z'], entry['height']], *entry['descent']['stairs']]) * 1000
        barriers = self.flat[np.isin(self.flat[:, 0, 3], [0xdeded9, 0x305465])]
        obstacles = sh.union_all(sh.polygons(barriers[:, :, [0, 2]]), grid_size=1)
        self.assertGreater(sh.LineString(points[:, :2]).distance(obstacles), 700)
        runs = [(a, b) for a, b in zip(points, points[1:]) if a[2] != b[2]]
        self.assertEqual([(a[2], b[2]) for a, b in runs], [(4400, 3000), (3000, 0)])
        tops = self.flat[np.isin(self.flat[:, 0, 3], [0x90b6ae, 0xbcd7d0])]
        for a, b in runs:
            line = sh.LineString([a[:2], b[:2]])
            hit = tops[sh.intersects(sh.polygons(tops[:, :, [0, 2]]), line)]
            self.assertGreaterEqual(len(np.unique(hit[:, 0, 1])), 10)
            self.assertTrue(np.all((hit[:, 0, 1] <= a[2]) & (hit[:, 0, 1] >= b[2])))

    def test_hall_stairs_and_seats_share_the_same_edges_on_both_floors(self):
        def bank(flat):
            steps = flat[np.isin(flat[:, 0, 3], [0x90b6ae, 0xbcd7d0])]
            xy = steps[:, :, [0, 2]]
            footprint = sh.Polygon([(-8378, 66900), (-13274, 68326), (-11267, 75222), (-6371, 73796)])
            selected = sh.contains_xy(footprint, *xy.mean(axis=1).T)
            return steps[selected]

        lower = gzip.decompress((PAGE / 'floor-details-1.bin').read_bytes())
        faces = decode(lower[4:])[0][:HEADER.unpack_from(lower, 4)[3] // 3]
        first = bank(faces[np.ptp(faces[:, :, 1], axis=1) == 0])
        second = bank(self.flat)
        np.testing.assert_array_equal(first, second)
        # Two 1.475 m walking lanes and the 4.232 m seating bank.
        treads = sh.polygons(first[:, :, [0, 2]])
        plan = sh.union_all(treads)
        self.assertEqual(plan.geom_type, 'Polygon')
        self.assertFalse(plan.interiors)
        self.assertAlmostEqual(plan.area / 1e6, 7.182 * 5.1, delta=0.01)
        self.assertAlmostEqual(plan.area, sh.area(treads).sum(), delta=1)
        self.assertEqual(len(np.unique(first[:, 0, 1])), 17 + 6)

    def test_flat_mode_meets_both_rear_aisles_at_door_height(self):
        seating = horizontal(self.flat, 0, [0xffce7c])
        caps = horizontal(self.caps, 3000, [0xffce7c])
        aisles = horizontal(self.flat, 3000, [0xffce7c])
        self.assertLess(seating.boundary.hausdorff_distance(caps.boundary), 1)
        self.assertLess(caps.intersection(aisles).area, 1)
        self.assertEqual(len(sh.get_parts(sh.union(caps, aisles, grid_size=1))), 2)

    def test_tilt_sees_theatre_sides_and_a_separate_stairwell(self):
        boundary = horizontal(self.flat, 0, [0xffce7c]).boundary
        for height in [100, 1500, 2790, 2950, 3700]:
            y = self.sides[:, :, 1]
            band = self.sides[(y.min(axis=1) < height) & (y.max(axis=1) > height)]
            warm = sh.union_all(sh.linestrings(band[band[:, 0, 3] == 0xdab069][:, :, [0, 2]]))
            blue = sh.union_all(sh.linestrings(band[band[:, 0, 3] == 0x819ba9][:, :, [0, 2]]))
            if height < 3000:
                self.assertTrue(warm.buffer(2).covers(boundary))
            else:
                # Above the gallery, only the 60.3 m against the high deck continues.
                self.assertAlmostEqual(boundary.intersection(warm.buffer(2)).length, 60300, delta=5)
            self.assertLess(blue.distance(sh.Point(-20370, 63666)), 2)

    def test_upper_entry_and_lift(self):
        panels = horizontal(self.panels, 5000, [0x9ecbf1])
        walls = horizontal(self.flat, 5010, [0xdeded9])
        for x, z in [(-19374, 74997), (-20049, 72679), (-21508, 75598), (-22183, 73280),
                     (-32, 53059), (-872, 52730), (7860, 80767)]:
            self.assertTrue(sh.contains_xy(panels, x, z))
            self.assertGreater(walls.distance(sh.Point(x, z)), 500)
        bay = horizontal(self.flat, 4438, [0xf1f2f4])
        self.assertTrue(sh.contains_xy(bay, -15404, 77540))
        self.assertTrue(sh.contains_xy(walls, -16535, 77100))
        self.assertGreater(walls.distance(sh.Point(-16320, 77878)), 440)
        landings = horizontal(self.flat, 4428, [0xdcebf2])
        for centre in [(-20784, 74122), (-18632, 73392), (-1021, 54201), (6717, 80422)]:
            self.assertTrue(sh.contains_xy(landings, *centre))

    def test_gallery_partitions_leave_stair_treads_clear(self):
        gallery = horizontal(self.flat, 3000, [0xdcebf2])
        posts = horizontal(self.flat, 4110, [0xdeded9])
        for x, z in [(-10834, 65003), (-7478, 76512), (-5085, 63309), (-1733, 74840)]:
            self.assertTrue(sh.contains_xy(posts, x, z))
        steps = self.flat[np.isin(self.flat[:, 0, 3], [0xbcd7d0, 0x90b6ae])]
        treads = sh.polygons(steps[:, :, [0, 2]])
        nearby = treads[sh.intersects(treads, gallery.buffer(5000))]
        self.assertGreater(len(nearby), 50)
        for height in [3610, 5010]:
            walls = horizontal(self.flat, height, [0xdeded9])
            self.assertEqual(walls.intersection(sh.union_all(nearby)).area, 0)
