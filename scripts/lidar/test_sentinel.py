"""Numerical checks on Sentinel preparation. Run with python scripts/lidar/test_sentinel.py."""

import unittest

import numpy as np

from sentinel import MISSING, indices


class SentinelIndices(unittest.TestCase):
    def setUp(self):
        # Red, near infrared, SWIR 1, SWIR 2, scene classification, coverage.
        self.data = np.tile([1000, 3000, 2000, 5000, 4, 65535], (10, 10, 1)).astype("uint16")

    def test_band_order_and_baseline(self):
        expected = [[[500, 200, -250]]]
        np.testing.assert_array_equal(indices(self.data, 0, 10), expected)
        self.data[:, :, :4] += 1000
        np.testing.assert_array_equal(indices(self.data, 1000, 10), expected)

    def test_support_threshold_and_orientation(self):
        self.data[0, :, 4] = 3
        self.data[1, :, 5] = 0
        np.testing.assert_array_equal(indices(self.data, 0, 10), [[[500, 200, -250]]])
        self.data[2, 0, 4] = 6
        self.assertTrue((indices(self.data, 0, 10) == MISSING).all())
        plots = indices(self.data, 0, 5)
        self.assertTrue((plots[0] == MISSING).all())
        self.assertTrue((plots[1] != MISSING).all())

    def test_invalid_ratios_and_bare_ground(self):
        self.data[:, :, 4] = 5
        self.assertTrue((indices(self.data, 0, 10) != MISSING).all())
        self.assertTrue((indices(self.data, 1200, 10) == MISSING).all())
        self.data[:, :, 1:3] = 0
        self.assertTrue((indices(self.data, 0, 10) == MISSING).all())


if __name__ == "__main__":
    unittest.main()
