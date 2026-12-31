"""Regression checks for the experimental provincial grids."""

from pathlib import Path
import tempfile
import unittest

import numpy as np
from shapely.geometry import box

from faib_sources import POINT
from faib_terrain import ground_tin, terrain
from faib_products import archive_zeros, ground_only, crowns, crop
from faib_metrics import NAMES, return_metrics, tree_metrics, vertical_complexity
from validate_faib import compare


class RegionalTests(unittest.TestCase):
    def test_observed_ground_is_distinct_from_no_returns(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for sheet, values in [
                ("left", [(100, 200, 100, 2, 1), (1200, 100, 100, 2, 1)]),
                ("right", [(1300, 100, 120, 1, 1)]),
            ]:
                (root / sheet).mkdir()
                np.array(values, dtype=POINT).tofile(root / sheet / "0_0.bin")
            np.testing.assert_equal(
                ground_only(root, 0, 0)[-1, :3], [True, False, False]
            )
        stack = np.full((60, 1, 2), np.nan)
        stack[:, 0, 0] = return_metrics(np.array([1.2]), np.array([True]))
        archive_zeros(stack)
        self.assertEqual(stack[18, 0, 0], 0)
        self.assertEqual(stack[25, 0, 0], 1)
        self.assertTrue(np.isnan(stack[44:56]).all())
        self.assertTrue(np.isnan(stack[:, :, 1]).all())

    def test_return_distribution_and_cutoff(self):
        self.assertEqual(len(set(NAMES)), 60)
        self.assertEqual(NAMES[25:28], ["cov_gap", "dns_gap", "chm_p02"])
        self.assertEqual(NAMES[44], "TTall")
        self.assertEqual(NAMES[-1], "chm_vc3")
        self.assertTrue(np.isnan(return_metrics([], [])).all())
        f = np.array([True, True, False, True])
        metrics = return_metrics(np.array([0, 1.36, 1.37, 2]), f)
        self.assertEqual(metrics[0], 0.25)
        self.assertEqual(metrics[17], 4)
        self.assertAlmostEqual(metrics[21], 1.37)
        self.assertAlmostEqual(metrics[25], 2 / 3)
        self.assertEqual(metrics[26], 0.5)
        self.assertAlmostEqual(metrics[35], 1.685)
        self.assertTrue(np.isnan(metrics[44:56]).all())
        low = return_metrics(np.zeros(2), np.zeros(2, bool))
        self.assertTrue(np.isnan(low[25]))
        self.assertEqual(low[26], 1)
        self.assertTrue(np.isnan(low[18:25]).all())
        self.assertAlmostEqual(vertical_complexity(np.array([137, 237]), 100), 1)

    def test_tree_heights_and_no_trees(self):
        self.assertTrue(np.isnan(tree_metrics([])).all())
        t = tree_metrics([4, 6])
        np.testing.assert_allclose(
            t[[0, 1, 3, 4, 6, 9, 11]], [2, 5, 6, 4, 5, 26, np.sqrt(2)]
        )

    def test_ground_across_1km_boundary_and_unsupported_cells(self):
        # Coordinates are stored in millimetres, elevation in centimetres.
        # z = 100 + (x - 1000) crosses both a panel and core boundary.
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            sheet = root / "093G086444"
            sheet.mkdir()

            def put(panel, rows):
                np.array(rows, dtype=POINT).tofile(sheet / (panel + ".bin"))

            put(
                "4_0",
                [
                    (999000, 0, 9900, 2, 1),
                    (999000, 3000, 9900, 2, 1),
                    (999950, 200, 20000, 1, 1),
                ],
            )
            put(
                "5_0",
                [
                    (1003000, 0, 10300, 2, 1),
                    (1003000, 3000, 10300, 2, 1),
                    (1000750, 500, 11075, 1, 1),
                    (1000250, 500, 11050, 1, 0),
                    (1001250, 500, 9900, 1, 1),
                    (1004500, 500, 18000, 1, 1),
                ],
            )
            observed = np.zeros((200, 200), bool)
            bem, chm, h, groups, first, missing = terrain((5, 0), root, 20, observed)
            np.testing.assert_array_equal(observed, ground_only(root, 5, 0))
            self.assertEqual(bem[-1, 0], 100.5)
            np.testing.assert_allclose(chm[-1, :5], [10.25, 0, np.nan, np.nan, np.nan])
            self.assertEqual(missing, 1)
            np.testing.assert_equal(h, [10, 10.25, 0])
            np.testing.assert_equal(groups, [90, 90, 90])
            np.testing.assert_equal(first, [True, False, True])

    def test_coincident_ground_and_degenerate_support(self):
        points = np.array([[0, 0, 1], [0, 0, 3], [0, 1, 2], [1, 0, 2]], float)
        self.assertIsNone(ground_tin(points[:3]))
        self.assertAlmostEqual(float(ground_tin(points)(0, 0)), 2)

    def test_peak_uses_unsmoothed_height_and_excludes_ties(self):
        bem = np.zeros((11, 11))
        chm = np.full_like(bem, 4)
        self.assertFalse(crowns(bem, chm)[0].any())
        chm[4:7, 4:7] = 5
        chm[5, 5] = 4
        peak, steep = crowns(bem, chm)
        self.assertFalse(steep.any())
        np.testing.assert_equal(np.argwhere(peak), [[5, 5]])
        chm[5, 5] = 3.99
        self.assertFalse(crowns(bem, chm)[0].any())

    def test_clipping_grid_and_nodata_comparison(self):
        stack = np.ones((1, 5, 5))
        a, t = crop(stack, 20, 100, 200, box(121, 131, 169, 181))
        self.assertEqual((t.c, t.f), (120, 200))
        self.assertEqual(np.isfinite(a).sum(), 4)
        report = compare(np.array([1, np.nan, 5]), np.array([np.nan, 2, 6]))
        self.assertEqual(
            [report[k] for k in ("only_pg", "only_faib", "shared", "bias")],
            [1, 1, 1, -1],
        )
