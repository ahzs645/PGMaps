"""Small offline invariants for the raster and reporting-unit calculations."""

import unittest

import numpy as np

from affine import Affine
from shapely.geometry import box, mapping

from summarise import interior, young_bins
from tenure import agreements, masks_for, net_stock, ownership_classes


class MapTests(unittest.TestCase):
    def test_release_windows(self):
        self.assertEqual(
            [[m["shift"] for m in masks_for(y)] for y in range(2018, 2025)],
            [[6, 9], [9], [9], [9], [9, 12], [12], [12]],
        )

    def test_ownership_codes(self):
        codes = [40, 41, 52, 80, 81, 72, 77, 79, 78, 60, 99, 0, 91]
        np.testing.assert_array_equal(
            ownership_classes()[codes], [1, 1, 1, 1, 1, 2, 3, 4, 0, 0, 0, 5, 5]
        )

    def test_dated_amendments(self):
        def feature(
            file, left, right, start="2018-01-01", stamp="2018-01-02", end=None
        ):
            return dict(
                properties=dict(
                    FOREST_FILE_ID=file,
                    EFFECTIVE_DATE=start,
                    WHEN_UPDATED=stamp,
                    RETIREMENT_DATE=end,
                ),
                geometry=mapping(box(left, 0, right, 1)),
            )

        sources = {
            "": [
                feature("A", 0, 4),
                feature("B", 1, 2),
                feature("C", 4, 5, end="2020-01-01"),
            ],
            "_ADDITION": [
                feature("A", 5, 6),
                feature("B", 6, 7, stamp=None),
                feature("D", 7, 8),
                feature("B", 8, 9, start="2020-01-02"),
            ],
            "_DELETION": [
                feature("A", 0, 2),
                feature("A", 2, 3, start="2017-01-01"),
                feature("A", 3, 4, stamp="2020-01-02"),
            ],
        }

        def read(day):
            return agreements(sources, day, (1, 9), Affine(1, 0, 0, 0, -1, 1))[
                0
            ].tolist()

        self.assertEqual(read("2019-12-31"), [0, 2, 2, 2, 2, 2, 0, 0, 0])
        self.assertEqual(read("2020-01-01"), [0, 2, 2, 2, 0, 2, 0, 0, 0])
        self.assertEqual(read("2020-01-02"), [0, 2, 2, 0, 0, 2, 0, 0, 2])

    def test_net_unknown_is_retained_and_gross_must_reconcile(self):
        hist = np.zeros((6, 128), dtype=int)
        hist[:, 31] = 16
        hist[5, 3] = 16
        stock = dict(age=141, base=7, old=6, unknown=1, interior=6)
        core = np.full((6, 2), 16)
        result = net_stock(stock, hist, core)
        self.assertEqual(result["excluded"], [1, 1, 1, 1])
        self.assertEqual(result["unresolved"], 2)
        self.assertEqual(result["base"], 3)
        self.assertEqual(result["unknown"], 1)
        self.assertEqual(result["interior"], 2)
        with self.assertRaises(AssertionError):
            net_stock(dict(stock, base=8), hist, core)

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
