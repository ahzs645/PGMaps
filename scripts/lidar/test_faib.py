import unittest

import numpy as np

from audit_faib import compare_heights, density, point_normalized_chm, steep_buffer


class FaibDiagnosticTests(unittest.TestCase):
    def test_steep_buffer_is_euclidean_and_inclusive_at_four_metres(self):
        slope = np.full((6, 6), 70.0)
        slope[1, 1] = np.nan
        self.assertFalse(steep_buffer(slope).any())
        slope[0, 0] = 71
        flagged = steep_buffer(slope)
        self.assertTrue(flagged[0, 4])
        self.assertFalse(flagged[3, 3])

    def test_density_includes_empty_cells_and_respects_the_sheet_mask(self):
        mask = np.array([[False, True], [True, False]])
        result = density(np.array([1, 0, 8, 90]), mask, 8)
        self.assertEqual(result["zero_cells"], 1)
        self.assertEqual(result["below_threshold_percent"], 50)
        self.assertEqual(result["mean_last_returns_per_m2"], 4)

    def test_normalize_each_return_before_taking_the_maximum(self):
        # Buffered ground defines z = 100 + x. The highest absolute return
        # is lower above ground than the other return in its cell.
        points = np.array([
            [-1, -1, 99, 2], [-1, 2, 99, 2], [3, 2, 103, 2], [3, -1, 103, 2],
            [0.75, 0.5, 110.75, 1], [0.25, 0.5, 110.5, 1],
            [1.25, 0.5, 99, 1], [2.1, 0.5, 102.1, 2], [4.5, 0.5, 180, 1],
            [-0.1, 0.4, 180, 1], [0.5, 0, 180, 1],
        ])
        actual = point_normalized_chm(points, (0, 0, 5, 1))
        np.testing.assert_allclose(actual, [[10.25, 0, np.nan, np.nan, np.nan]])

    def test_differences_only_compare_common_support(self):
        current = np.array([1, 1, np.nan, 20])
        pilot = np.array([2, 0.5, 10, np.nan])
        stats = compare_heights(current, pilot)
        self.assertEqual(stats["common_cells"], 2)
        self.assertEqual(stats["absolute_difference_over_0_5m_cells"], 1)
        self.assertEqual(stats["mean_pilot_minus_current_m"], 0.25)
