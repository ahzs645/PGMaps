"""Check the registered and reconstructed profiles in the Floor 5 review."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from floor_tiles import PAGE, public_tiles
from room_walls import horizontal
from test_mccaffray_stairs import combined
from fifth_stairs import DISPLAY, FLOOR, POST, RAIL, RISER, STRINGER, TREADS, WALL, packet


def footprint(faces):
    return sh.union_all(sh.polygons(faces[:, :, [0, 2]]))


class FifthStairs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(gzip.decompress(DISPLAY.read_bytes()))
        cls.stairs = cls.data['stairs']

    def test_registered_and_reconstructed_flights(self):
        expected = {
            # Number of visible steps including the turn, bottom and top tread centres.
            '04-S501': (27, (-40.14, -58.93), (-41.49, -56.22)),
            '08-S501': (27, (5.01, -58.46), (4.92, -60.54)),
            '08-S502': (19, (-12.49, -108.44), (-13.31, -106.78)),
            '10-S501': (23, (-22.14, -148.43), (-23.71, -148.76)),
            '10-S502': (19, (43.10, -154.19), (44.80, -154.06)),
        }
        self.assertEqual(set(self.data), {'stairs'})
        self.assertCountEqual([s['number'] for s in self.stairs], expected)
        self.assertEqual({s['number'] for s in self.stairs if s['inferred']}, {'08-S501', '10-S501'})
        generated = {s['number']: s for s in packet()['stairs']}
        for stair in self.stairs:
            name = stair['number']
            count, first, last = expected[name]
            with self.subTest(stair=name):
                self.assertEqual(set(stair), {'number', 'faces', 'inferred', 'boundary'})
                triangles = np.reshape(stair['faces'], (-1, 3, 4))
                colours = triangles[:, 0, 3]
                up = triangles[np.isin(colours, TREADS)]
                heights = np.round(np.linspace(10.4, 13.4, count + 2), 3)
                np.testing.assert_equal(np.unique(up[:, :, 1]), heights[1:-1])
                sides = triangles[colours == RISER, :, 1]
                self.assertEqual(set(zip(sides.min(1), sides.max(1))), set(zip(heights, heights[1:])))
                for y, centre in [(heights[1], first), (heights[-2], last)]:
                    actual = footprint(up[up[:, 0, 1] == y]).centroid
                    self.assertLess(actual.distance(sh.Point(centre)), .01)

                # GEOS can choose a different diagonal for the same face.
                rebuilt = np.reshape(generated[name]['faces'], (-1, 3, 4))
                for colour in (*TREADS, FLOOR):
                    self.assertTrue(footprint(triangles[colours == colour]).equals(
                        footprint(rebuilt[rebuilt[:, 0, 3] == colour])))

    def test_steps_meet_both_landings_and_every_other_step(self):
        for stair in self.stairs:
            with self.subTest(stair=stair['number']):
                triangles = np.reshape(stair['faces'], (-1, 3, 4))
                colours = triangles[:, 0, 3]
                horizontal = triangles[np.isin(colours, [*TREADS, FLOOR])]
                heights = np.unique(horizontal[:, 0, 1])
                steps = [footprint(horizontal[horizontal[:, 0, 1] == y]) for y in heights]
                for a, b in zip(steps, steps[1:]):
                    # The registered triangles are rounded to the nearest mm.
                    contact = a.boundary.intersection(b.boundary.buffer(.002))
                    self.assertGreater(contact.length, 1)
                lower, *run, deck = steps
                self.assertEqual(len(deck.interiors), 1)
                self.assertLess(deck.intersection(sh.union_all(run)).area, .005)
                well = sh.Polygon(np.reshape(stair['boundary'], (-1, 2)))
                self.assertLess(well.symmetric_difference(sh.union_all([lower, *run])).area, .005)
                self.assertTrue((triangles[colours == STRINGER, :, 1].min(1) == 10.4).all())
                self.assertEqual(triangles[colours == POST, :, 1].min(), heights[1])
                self.assertLessEqual(triangles[colours == RAIL, :, 1].max(), 14)

    def test_first_riser_meets_the_actual_fourth_floor_across_its_width(self):
        tiles = public_tiles(json.loads((PAGE / 'visitor.json').read_bytes()))
        lower = combined(tiles['4'], '4', 10400)
        walk = lower[(lower[:, 0, 3] == 0xdcebf2) & (lower[:, 0, 1] == 10425)]
        for stair in self.stairs:
            with self.subTest(stair=stair['number']):
                triangles = np.reshape(stair['faces'], (-1, 3, 4))
                steps = triangles[np.isin(triangles[:, 0, 3], TREADS)]
                levels = np.unique(steps[:, 0, 1])
                first, second = [footprint(steps[steps[:, 0, 1] == y]) for y in levels[:2]]
                points = np.array(first.exterior.coords)
                sides = [sh.LineString([a, b]) for a, b in zip(points, points[1:])]
                lip = max(sides, key=lambda e: e.centroid.distance(second))
                self.assertGreater(lip.length, 1)
                x, z = np.array(lip.centroid.coords[0]) * 1000
                near = walk[(walk[:, :, 0].min(1) < x+2000) & (walk[:, :, 0].max(1) > x-2000)
                            & (walk[:, :, 2].min(1) < z+2000) & (walk[:, :, 2].max(1) > z-2000)]
                deck = horizontal(near, 10425)
                contact = sh.LineString(np.array(lip.coords) * 1000)
                self.assertTrue(deck.buffer(2).covers(contact), contact)

    def test_side_enclosure_keeps_one_lower_opening(self):
        widths = {'04-S501': 1.29, '08-S501': 1.83, '08-S502': 1.07, '10-S501': 1.07, '10-S502': 1.07}
        for stair in self.stairs:
            with self.subTest(stair=stair['number']):
                triangles = np.reshape(stair['faces'], (-1, 3, 4))
                walls = triangles[triangles[:, 0, 3] == WALL, :, :3]
                well = sh.Polygon(np.reshape(stair['boundary'], (-1, 2)))
                # At the top all sides close. At the base only the passage is open.
                for y, gap in [(13.4, 0), (10.4, widths[stair['number']])]:
                    spans = [sh.LineString(w[w[:, 1] == y][:, [0, 2]]) for w in walls
                             if (w[:, 1] == y).sum() == 2]
                    self.assertAlmostEqual(sh.union_all(spans).length, well.length-gap, delta=.005)


if __name__ == '__main__':
    unittest.main()
