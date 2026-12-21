"""Check the public floor review against the three registered stair profiles."""
import gzip
import json
import unittest

import numpy as np
import shapely as sh

from fifth_stairs import DISPLAY, FLOOR, RISER, TREADS, packet


def footprint(faces):
    return sh.union_all(sh.polygons(faces[:, :, [0, 2]]))


class FifthStairs(unittest.TestCase):
    def test_only_measured_flights_and_complete_risers(self):
        data = json.loads(gzip.decompress(DISPLAY.read_bytes()))
        expected = {
            # Number of visible steps including the turn, bottom and top tread centres.
            '04-S501': (27, (-40.14, -58.93), (-41.49, -56.22)),
            '08-S502': (19, (-12.49, -108.44), (-13.31, -106.78)),
            '10-S502': (19, (43.10, -154.19), (44.80, -154.06)),
        }
        self.assertEqual(set(data), {'stairs'})
        self.assertCountEqual([s['number'] for s in data['stairs']], expected)
        generated = {s['number']: s for s in packet()['stairs']}
        for stair in data['stairs']:
            name = stair['number']
            count, first, last = expected[name]
            with self.subTest(stair=name):
                self.assertEqual(set(stair), {'number', 'faces'})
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

                landing = triangles[colours == FLOOR]
                self.assertTrue((landing[:, :, 1] == 13.4).all())
                deck = footprint(landing)
                self.assertEqual(len(deck.interiors), 1)
                self.assertLess(deck.intersection(footprint(up)).area, .005)
                # GEOS can choose a different diagonal for the same face.
                rebuilt = np.reshape(generated[name]['faces'], (-1, 3, 4))
                for colour in (*TREADS, FLOOR):
                    self.assertTrue(footprint(triangles[colours == colour]).equals(
                        footprint(rebuilt[rebuilt[:, 0, 3] == colour])))


if __name__ == '__main__':
    unittest.main()
