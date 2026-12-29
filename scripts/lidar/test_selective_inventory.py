"""Unit tests on generated point clouds. No model weights or network required."""

import unittest

import numpy as np
from selective_inventory import _column, _spaced, inventory, review_variants


class NeverCalled:
    def encode(self, xyz, side):
        raise AssertionError("Unflagged plots should skip the image encoder")


class SelectiveInventoryTests(unittest.TestCase):
    def test_empty_and_below_height(self):
        for p in (np.empty((0, 3)), np.array([[0, 0, 0], [2, 3, 4.9], [1, 2, -1]])):
            out, review, meta = inventory(p, 5, NeverCalled())
            self.assertEqual(review, [])
            self.assertEqual(meta["prompted"], 0)
            for labels in out.values():
                self.assertTrue(np.all(labels == -1))
                self.assertEqual(len(labels), len(p))

    def test_one_clear_crown_uses_no_prompts(self):
        p = np.array([[0, 0, 0], [2, 1, 9], [2.2, 1.3, 7], [2.1, 1.2, 1]])
        out, review, meta = inventory(p, 5, NeverCalled())
        np.testing.assert_equal(out["stable"], [-1, 1, 1, -1])
        self.assertEqual(meta["seeds"], 1)
        self.assertFalse(review)
        for t in out.values():
            np.testing.assert_array_equal(t, out["stable"])

    def test_invalid_or_unbuffered_input(self):
        for p in ([[5, 1, 1]], [[1, 1, np.nan]], [[-0.1, 1, 1]], [[1, 2]]):
            with self.assertRaises(ValueError):
                inventory(p, 5)
        with self.assertRaises(ValueError):
            inventory([[0, 1, 2]], 5, radius=3)

    def test_spacing_matches_naive_filter(self):
        rng = np.random.default_rng(17)
        xyh = rng.uniform(0, 30, size=(500, 3))
        order = np.argsort(-xyh[:, 2], kind="stable")
        keep = []
        for k in order:
            if (
                not keep
                or np.linalg.norm(xyh[keep, :2] - xyh[k, :2], axis=1).min() >= 1.1
            ):
                keep.append(k)
        np.testing.assert_equal(_spaced(xyh, order, 1.1), keep)

    def test_column_needs_continuity_and_density_contrast(self):
        pts = np.array([[3.0, 3.0, z + 0.1] for z in range(2, 12)])
        check = _column(pts, [3.0, 3.0, 15.0])
        self.assertEqual(check["occupied"], 10)
        self.assertIsNone(_column(pts[:6], [3.0, 3.0, 15.0]))
        uniform = np.array(
            [
                [x, y, h]
                for x in np.arange(1.25, 4.8, 0.1)
                for y in np.arange(1.25, 4.8, 0.1)
                for h in range(2, 12)
            ]
        )
        self.assertIsNone(_column(uniform, [3.0, 3.0, 15.0]))

    def test_prompt_gating_and_rejection(self):
        class Reject:
            def __init__(self):
                self.images = 0
                self.boxes = 0

            def encode(self, xyz, side):
                self.images += 1

            def mask(self, box, points):
                self.boxes += 1
                return np.full(len(points), -1.0)

        pts = np.random.default_rng(0).uniform(0, 10, (5000, 3))
        pts[:, 2] += 4 * (pts[:, 0] < 4)
        predictor = Reject()
        out, review, meta = inventory(pts, 10, predictor)
        self.assertEqual(predictor.images, 1)
        self.assertGreater(predictor.boxes, 0)
        self.assertLess(predictor.boxes, meta["possible_prompts"])
        self.assertEqual(predictor.boxes, len(review))
        self.assertEqual(meta["passed"], 0)
        np.testing.assert_array_equal(out["stable"], out["sam_columns"])
        np.testing.assert_array_equal(out["cpu_columns"], out["fallback"])

    def test_invalid_mask_fails_closed(self):
        class Invalid:
            def encode(self, xyz, side):
                pass

            def mask(self, box, points):
                return np.full(len(points), np.nan)

        pts = np.random.default_rng(0).uniform(0, 10, (5000, 3))
        pts[:, 2] += 4 * (pts[:, 0] < 4)
        with self.assertRaisesRegex(ValueError, "finite logit"):
            inventory(pts, 10, Invalid())

    def test_fallback_protects_the_winning_mask(self):
        inp = {
            "stable": np.array([1, 1, 2, 2, -1]),
            "cpu_columns": np.array([5, 5, 6, 6, -1]),
            "sam_columns": np.array([1, 6, 6, 2, -1]),
        }
        rr = [
            {"id": 5, "accepted": False, "column": None},
            {"id": 6, "accepted": True, "column": {"occupied": 9}},
        ]
        r = review_variants(inp, rr)
        np.testing.assert_equal(r["supported"], [1, 1, 6, 6, -1])
        np.testing.assert_equal(r["fallback"], [5, 6, 6, 2, -1])
        np.testing.assert_equal(inp["stable"], [1, 1, 2, 2, -1])


if __name__ == "__main__":
    unittest.main()
