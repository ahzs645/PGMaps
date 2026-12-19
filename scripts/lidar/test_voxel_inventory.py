"""Synthetic plot checks. No weights, Whitebox runtime or network required."""

import unittest

import numpy as np

from voxel_inventory import apexes, compress, descend, grow, refill


class VoxelInventoryTests(unittest.TestCase):
    def test_centroids_do_not_change_point_order(self):
        p = np.array([[10, 1, 7], [2, 2, 1.9], [0, 0, 2], [10.2, 1, 7.1]])
        vox = compress(p, 0.25)
        np.testing.assert_allclose(vox.centers, [[0, 0, 2], [10.1, 1, 7.05]])
        np.testing.assert_array_equal(vox.expand([7, 11]), [11, -1, 7, 11])
        with self.assertRaises(ValueError):
            vox.expand([7])

    def test_no_supported_apex(self):
        for p in (np.empty((0, 3)), np.array([[3, 2, 0], [4, 2, 4.99]])):
            v = compress(p)
            self.assertEqual(len(apexes(p, 0.5)), 0)
            for labels in (grow(v, []), descend(v)):
                self.assertTrue(np.all(labels == -1))
                self.assertEqual(len(labels), len(p))

    def test_layered_assignment_and_spacing(self):
        p = np.array(
            [
                [1, 2, 10],
                [1.1, 2, 9],
                [2.8, 2, 7],
                [2.9, 2, 6],
                [15, 15, 3],
                [2, 2, 1.2],
            ]
        )
        v = compress(p, 0.25)
        np.testing.assert_array_equal(descend(v), [1, 1, 2, 2, -1, -1])
        np.testing.assert_array_equal(descend(v, 2.0), [1, 1, 1, 1, -1, -1])
        q = np.array([1, 3, 5, 0, 4, 2])
        np.testing.assert_array_equal(descend(compress(p[q], 0.25)), descend(v)[q])

    def test_graph_retains_isolated_unknowns_and_merges_duplicate_seeds(self):
        p = np.array(
            [[0, 0, 10], [0, 0, 10.1], [0, 0, 9], [4, 2, 10], [4, 2, 9], [12, 2, 5]]
        )
        v = compress(p, 0.25)
        np.testing.assert_array_equal(grow(v, [0, 1, 3]), [1, 1, 1, 3, 3, -1])
        np.testing.assert_array_equal(grow(compress(p[:1]), [0]), [1])

    def test_fill_uses_the_highest_seed_in_a_cluster(self):
        raw = np.array([5, 5, 7, 7, 0, -1])
        saved = np.array([1, 2, 1, 2, 2, -1])
        np.testing.assert_array_equal(refill(raw, saved, [0, 1]), [1, 1, 1, 2, 2, -1])
        np.testing.assert_array_equal(raw, [5, 5, 7, 7, 0, -1])

    def test_rejects_invalid_input(self):
        with self.assertRaises(ValueError):
            compress(np.zeros((5, 2)))
        with self.assertRaises(ValueError):
            compress(np.array([[0, 1, np.nan]]))
        with self.assertRaises(ValueError):
            compress(np.zeros((1, 3)), 0)
        v = compress(np.array([[0, 0, 1], [1, 1, 5]]))
        for bad in [[0], [-1], [2], [0.5]]:
            with self.assertRaises(ValueError):
                grow(v, bad)
        with self.assertRaises(ValueError):
            descend(v, np.nan)


if __name__ == "__main__":
    unittest.main()
