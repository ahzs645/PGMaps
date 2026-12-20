"""Small offline invariants for the raster and reporting-unit calculations."""

import unittest

import numpy as np

from summarise import interior, young_bins


class MapTests(unittest.TestCase):
    def test_age_edges_and_core(self):
        grid = np.zeros((70, 90), dtype="uint8")
        grid[:, 2:40] = 15
        grid[:, 43:48] = 31
        grid[:, 55:80] = 31
        grid[:, 2] = 33
        young_limit = interior(grid, 8)
        self.assertFalse(young_limit[20, 10])
        self.assertTrue(young_limit[20, 11])
        self.assertFalse(young_limit[20, 45])
        old_limit = interior(grid, 16)
        self.assertFalse(old_limit[20, 30])
        self.assertTrue(old_limit[20, 61])

    def test_merge_then_split(self):
        grid = np.zeros((100, 120), dtype="uint8")
        zones = np.ones_like(grid)
        zones[:, 50:] = 2
        # Two 30 ha components separated by 100 m. Only their original
        # hectares are apportioned after joining into the 51 to 100 ha class.
        grid[20:40, 24:48] = 65
        grid[20:40, 52:76] = 65
        # Exactly 50 ha belongs to neither printed class.
        grid[60:80, 10:50] = 65
        totals = young_bins(grid, zones, 3) / 16
        np.testing.assert_array_equal(totals[1], [0, 30, 0, 0, 50])
        np.testing.assert_array_equal(totals[2], [0, 30, 0, 0, 0])


if __name__ == "__main__":
    unittest.main()
