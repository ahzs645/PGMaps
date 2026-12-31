"""Structural triage at the original return level."""

import unittest
from collections import defaultdict

import numpy as np

from assess_inventory import assigned, correspondence, screened
from assess_trees import group_points
from canopy_points import pack
from tree_structure import assess


class TreeStructureTests(unittest.TestCase):
    def setUp(self):
        self.cloud = np.zeros((200, 3))
        self.cloud[:, 2] = np.linspace(4, 14, 200)

    def test_missing_sparse_and_invalid(self):
        for points in (np.empty((0, 3)), np.zeros((60, 3))):
            row = assess(points, 20)
            self.assertEqual(row["status"], "Insufficient")
            self.assertIsNone(row["max_m"])
            self.assertIsNone(row["main_pct"])
        self.assertEqual(assess(self.cloud[:49], 6)["status"], "Insufficient")
        self.assertEqual(assess(self.cloud, 14)["status"], "Supported")
        with self.assertRaises(ValueError):
            assess([[0, 0, np.nan]], 20)

    def test_las_class_and_withheld_screen(self):
        h = np.array([25.0, 17.0, 34.0, 30.0, 28.0, 24.0])
        c = np.array([1, 4, 7, 18, 12, 257])
        self.assertEqual(
            screened(h, c), dict(noise_n=2, excluded_n=4, screened_max_m=25.0)
        )
        self.assertIsNone(screened(h[2:], c[2:])["screened_max_m"])

    def test_spike_does_not_define_upper_crown(self):
        row = assess(np.vstack([self.cloud, [0, 0, 45], [0, 0, 1]]), 14)
        self.assertEqual(row["status"], "Review")
        self.assertEqual(row["canopy_n"], 201)
        self.assertLess(row["p99_m"], 14)
        self.assertGreater(row["main_pct"], 99)
        self.assertEqual(row["flags"], "peak|offset")

    def test_two_lobes_edge_and_clipping(self):
        pair = np.vstack([self.cloud, self.cloud + [3, 0, 0]])
        row = assess(pair, 14, edge=True)
        self.assertEqual(row["top_groups"], 2)
        self.assertEqual(row["main_pct"], 50)
        self.assertEqual(row["width_long_m"], 3)
        self.assertEqual(row["flags"], "edge|fragmented|two_tops")
        close = np.vstack([self.cloud, self.cloud + [0.4, 0.4, 0]])
        self.assertEqual(assess(close, 14)["status"], "Supported")
        self.assertEqual(
            assess(close, 14, nearest=1.8, roof=True)["flags"], "near|roof"
        )

    def test_ids_overlap_and_sparse_detection(self):
        labels = np.array([-1, 0, 0, 0, 1, 2])
        self.assertEqual(
            correspondence(np.arange(5), labels, {0: 4, 1: 1}), (0, 0.5, 2)
        )
        self.assertEqual(correspondence([], labels, {}), (None, None, None))
        self.assertEqual(correspondence([0], labels, {0: 3}), (None, 0, 0))
        pts = np.zeros((6, 11))
        pts[:, 5] = labels
        obj = {"properties": dict(method="sat", label=0, point_count=3, local_id="x")}
        np.testing.assert_array_equal(assigned(obj, pts), [1, 2, 3])
        obj["properties"]["point_count"] = 4
        with self.assertRaises(ValueError):
            assigned(obj, pts)

    def test_regional_pack_and_grid_membership(self):
        x = np.array([0, 199990, 200, 300])
        packed = pack(x, x, np.array([2, 24.126, 1.999, np.nan]))
        np.testing.assert_array_equal(packed, [[0, 0, 200], [19999, 19999, 2413]])
        with self.assertRaises(ValueError):
            pack(x + 1, x, np.ones(4) * 10)
        groups = defaultdict(list)
        grid = np.array([[2, 0], [-1, 1]])
        group_points(
            groups, grid, x, x, x, np.array([1, 0, -1, 1]), np.array([1, 0, 0, 0])
        )
        self.assertEqual(set(groups), {1, 2})
        np.testing.assert_array_equal(groups[1][0], [[0, 0, 0]])
        np.testing.assert_array_equal(groups[2][0], [[199990] * 3])


if __name__ == "__main__":
    unittest.main()
