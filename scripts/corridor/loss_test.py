"""Offline checks for the province totals. Run python3 scripts/corridor/loss_test.py."""

import unittest

import numpy as np
from osgeo import osr

from loss import STEP, classify, coordinates, pixel_area


class LossTests(unittest.TestCase):
    def test_canopy_threshold_and_data_mask(self):
        # Omitted, water, missing, canopy below threshold, exactly at threshold,
        # no recorded loss, and loss in the first and final published years.
        matrix = np.array([
            [0, 1, 1, 1, 1, 1, 1, 1],
            [1, 2, 0, 1, 1, 1, 1, 1],
            [98, 60, 98, 29, 30, 31, 99, 100],
            [19, 1, 2, 4, 25, 0, 1, 25],
        ], dtype=np.uint8)
        self.assertEqual(classify(*matrix).tolist(), [0, 0, 0, 1, 1, 2, 3, 27])
        matrix[-1, -1] = 26
        with self.assertRaises(ValueError):
            classify(*matrix)

    def test_native_pixel_area_matches_bc_albers(self):
        # Independent equal-area measurement. Rebase before the shoelace
        # product to avoid cancellation between large easting/northing values.
        albers = osr.CoordinateTransformation(coordinates(4326), coordinates(3005))
        for lat in [48.5, 50, 53.91, 56.5, 60]:
            corners = [(-125, lat), (-125 + STEP, lat),
                       (-125 + STEP, lat - STEP), (-125, lat - STEP)]
            xy = np.array(albers.TransformPoints(corners))[:, :2]
            x, y = (xy - xy[0]).T
            area = abs(x @ np.roll(y, 1) - y @ np.roll(x, 1)) / 20_000
            computed = pixel_area(np.array([lat, lat - STEP]))[0]
            self.assertAlmostEqual(computed, area, places=8)


if __name__ == "__main__":
    unittest.main()
