"""Checks for the photographed roof heights. No model or photographs required."""
import unittest

import shapely as sh

from photo_edges import slope_edges
from photo_roofs import CORNERS, FACETS, HALL, TOWER, DiningHall, roof_rise, storeys

BLOCKS = {
    '03': sh.box(60, 150, 80, 170), '04': sh.box(-40, -30, -20, -10),
    '05': sh.box(30, -15, 45, 5).difference(sh.box(38, -5, 42, 0)), '08': sh.box(0, -100, 10, -85),
    '10': sh.box(0, -175, 20, -155),
}
FLAT = sh.union_all(list(BLOCKS.values()))
BANDS = {13400: [FLAT], 10400: [FLAT], 7400: [FLAT]}


def dining():
    (west, first, second, third, east) = CORNERS
    outline = sh.Polygon([
        west, (47.87, 68.49), first, (53.5, 65.85), second, (60.6, 65.69), third, (68.04, 68.68),
        (73.58, 75.59), east, (72.05, 84.37), (47.66, 91.47), (45.59, 84.34), (48.96, 83.36),
    ])
    return DiningHall(outline, sh.MultiPolygon([sh.Point(TOWER).buffer(3)]))


class PhotographedRoofs(unittest.TestCase):
    def test_openings_keep_their_height_above_a_moved_floor(self):
        move = storeys(BANDS)
        # Read from the photographs of 04: heads at 11.6 and 16.7 m.
        for sill, head in [(7400, 11600), (10400, 16700)]:
            low, high = move((-30, -10), sill, sill + 2400)
            self.assertEqual(high - low, 2400)
            self.assertLess(abs(high - head), 200)
        self.assertEqual(move((-30, -10), 4450, 6800), (4450, 6800))
        self.assertEqual(move((0, 300), 10400, 12800), (10400, 12800))

    def test_glazing_over_an_opening_rises_with_the_roof_round_it(self):
        self.assertEqual(roof_rise(BANDS, sh.box(38, -5, 42, 0)), 3600)
        self.assertEqual(roof_rise(BANDS, sh.box(200, 0, 210, 10)), 0)

    def test_an_upper_block_keeps_the_models_height_unless_it_was_measured(self):
        for block, upper in (('04', 17000 + 5800), ('10', 22150)):
            self.assertEqual(17000 + roof_rise(BANDS, BLOCKS[block].buffer(-2), True), upper)
        self.assertEqual(13400 + roof_rise(BANDS, BLOCKS['10'].buffer(-2)), 17600)

    def test_facets_meet_the_measured_corners_and_close_every_step(self):
        roof = dining()
        for i, points in enumerate(FACETS):
            for x, z, height in points:
                self.assertLessEqual(abs(roof.height(i, (x, z)) - height), 1)
        self.assertEqual([f.geom_type for f in roof.facets], ['Polygon'] * 4)
        self.assertAlmostEqual(sum(f.area for f in roof.facets), roof.area.area, 3)
        walls = list(roof.walls())
        # The hall can stand above a facet, but no wall is ever flat.
        self.assertTrue(all(sum(tops) != sum(lows) for _, _, lows, tops, _ in walls))
        self.assertEqual({tuple(lows) for *_, lows, _, outside in walls if outside}, {(0, 0)})
        self.assertIn([HALL] * 2, [lows for *_, lows, _, outside in walls if not outside])
        kinds = [kind for kind, *_ in slope_edges(walls)[1]]
        self.assertIn('corner', kinds)

    def test_a_moved_outline_stops_the_build(self):
        with self.assertRaisesRegex(ValueError, 'Measure its roof again'):
            DiningHall(sh.box(45, 60, 75, 90), sh.MultiPolygon([sh.Point(TOWER).buffer(3)]))


if __name__ == '__main__':
    unittest.main()
