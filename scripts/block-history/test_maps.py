"""Small offline invariants for the raster and reporting-unit calculations."""

import unittest

import numpy as np

from affine import Affine
from shapely.geometry import box, mapping

from summarise import interior, young_bins
from tenure import agreements, windows_for, net_stock, ownership_classes
from disturbance import expanded, YOUNG_BURN, YOUNG_OTHER, BURN, OTHER


class MapTests(unittest.TestCase):
    def test_release_windows(self):
        windows = [w for y in range(2018, 2025) for w in windows_for(y)]
        self.assertEqual(len(windows), 13)
        self.assertEqual(
            [w["tenure"]["shift"] for w in windows], [6] + [9] * 7 + [12] * 5
        )
        self.assertEqual(
            [w["parcels"]["shift"] if w["parcels"] else None for w in windows],
            [21] * 3 + [22] * 3 + [23] * 2 + [None] * 5,
        )
        self.assertEqual([len(w["severity"]) for w in windows], [0] * 9 + [1] + [2] * 3)
        for w in windows:
            for source in [w["tenure"], w["parcels"], *w["severity"]]:
                if source:
                    self.assertLessEqual(source["observed"], source["available"])
                    self.assertLessEqual(source["available"], w["since"])

    def test_disturbance_scenario(self):
        # A forest burn with surviving old trees, a beetle indication, two
        # young stands, previously harvested, severe old and non-forest.
        vri = np.array([31, 31, 39, 39, 103, 31, 1, 0], dtype="uint8")
        original = vri.copy()
        events = np.array([BURN, OTHER, YOUNG_BURN, YOUNG_OTHER, YOUNG_BURN, 0, 0, 0])
        high = np.array([False] * 4 + [True] * 4)
        alternative = expanded(vri, events, high)
        np.testing.assert_array_equal(original, vri)
        np.testing.assert_array_equal(alternative, [31, 31, 103, 103, 103, 103, 1, 0])
        self.assertEqual(
            np.count_nonzero(alternative & 64) - np.count_nonzero(vri & 64), 3
        )

    def test_severe_burn_creates_interior_edge(self):
        vri = np.full((100, 100), 31, dtype="uint8")
        high = np.zeros_like(vri, dtype=bool)
        high[30:40, 30:40] = True
        scenario = expanded(vri, np.zeros_like(vri), high)
        self.assertTrue(interior(vri, 16)[34, 47])
        core = interior(scenario, 16)
        self.assertFalse(core[34, 47])
        self.assertTrue(core[34, 48])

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
