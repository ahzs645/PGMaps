"""Vertical SAM geometry and policy tests on synthetic points, without a network."""

import json
import unittest

import numpy as np
from section_sam import (
    METHODS,
    _project,
    _unproject,
    _view,
    screen_splits,
    segment_sections,
)
from selective_inventory import inventory


class Sheets:
    def __init__(self, value=-1):
        self.value = value
        self.sheet = None
        self.prompts = []

    def encode_sheet(self, pixels):
        self.sheet = pixels

    def decode(self, box, clicks):
        self.prompts.append((box, len(clicks)))
        return np.full((256, 256), self.value, dtype="f"), 0.9


def scene():
    xyz = np.random.default_rng(0).uniform(0, 10, (5000, 3))
    xyz[:, 2] += 4 * (xyz[:, 0] < 4)
    cache, review, _ = inventory(xyz, 10)
    cache["review"] = json.dumps(review)
    return xyz, cache


class SectionTests(unittest.TestCase):
    def test_projection_turns_depth_into_position(self):
        xyz = np.array([[1, 3, 5], [0, 6, 10], [8, 2, 4]])
        center = np.array([1, 2])
        first, depth = _project(xyz, center, np.array([1, 0]))
        across, other = _project(xyz, center, np.array([0, 1]))
        np.testing.assert_equal(first, [0, -1, 7])
        np.testing.assert_equal(depth, across)
        np.testing.assert_equal(first, -other)

    def test_hidden_returns_are_excluded_at_same_projected_position(self):
        xyz = np.array([[1.0, 3.0, 5.0], [1.0, 6.0, 5.0], [1.0, 3.0, 0.0]])
        target = np.array([True, False, False])
        view = _view(
            xyz,
            target,
            np.array([1.0, 3.0]),
            np.array([1.0, 0.0]),
            5.0,
            np.array([256, 512]),
            ~target,
        )
        np.testing.assert_equal(view["coords"][0], view["coords"][1])
        self.assertEqual(view["pixels"].shape, (512, 256, 3))
        y, x = (view["coords"][0, ::-1] * 0.25).astype(int)
        logits = -np.ones((256, 256))
        logits[y - 1 : y + 2, x - 1 : x + 2] = 1
        np.testing.assert_equal(_unproject(logits, view) > 0, [True, False, False])

    def test_screen_reverts_high_returns_to_each_original_owner(self):
        original = np.array([1, 2, 1, 1, 2, 2, 1, 1])
        ids = np.array([7, 7, 8, 8, 9, 9, 1, 1])
        rows = [
            {"id": 7, "column": False},
            {"id": 8, "column": False},
            {"id": 9, "column": True},
        ]
        xyz = np.zeros((8, 3))
        xyz[:, 2] = [12, 13, 2, 13, 12, 13, 8, 5]
        checked = screen_splits(xyz, original, ids, rows)
        np.testing.assert_equal(checked, [1, 2, 8, 8, 9, 9, 1, 1])
        np.testing.assert_equal(ids, [7, 7, 8, 8, 9, 9, 1, 1])
        with self.assertRaisesRegex(ValueError, "Unknown"):
            screen_splits(xyz, original, ids, rows[1:])
        with self.assertRaisesRegex(ValueError, "Misaligned"):
            screen_splits(xyz, original, ids[:-1], rows)

    def test_no_proposals_skip_model(self):
        points = np.empty((0, 3))
        cache, review, _ = inventory(points, 10)
        cache["review"] = json.dumps(review)
        labels, rows, meta = segment_sections(points, 10, cache, None, dual_only=True)
        self.assertFalse(rows)
        self.assertEqual(meta["sheets"], 0)
        self.assertEqual(len(labels["dual"]), 0)

    def test_dual_only_skips_overhead_and_clicks(self):
        p, cache = scene()
        model = Sheets()
        dual, report, meta = segment_sections(p, 10, cache, model, dual_only=True)
        self.assertEqual(meta["flagged"], 1)
        self.assertEqual(meta["decodes"], 2)
        self.assertEqual(list(dual), ["dual"])
        self.assertIsNone(report[0]["plan_accepted"])
        self.assertEqual([n for _, n in model.prompts], [0, 0])
        self.assertEqual(model.sheet.shape, (1024, 1024, 3))
        with self.assertRaisesRegex(ValueError, "--dual-only"):
            segment_sections(p, 10, cache, model)
        cache["sam_columns"] = cache["stable"].copy()
        result, _, metrics = segment_sections(p, 10, cache, Sheets())
        self.assertEqual(metrics["decodes"], 4)
        self.assertEqual(tuple(result), METHODS)
        for a in result.values():
            np.testing.assert_array_equal(a, cache["stable"])
        np.testing.assert_array_equal(dual["dual"], result["dual"])

    def test_invalid_inputs_fail_before_decoding(self):
        p, cache = scene()
        with self.assertRaisesRegex(ValueError, "finite"):
            segment_sections(np.full_like(p, np.nan), 10, cache, None, dual_only=True)
        with self.assertRaisesRegex(ValueError, "Misaligned"):
            segment_sections(p[:-1], 10, cache, None, dual_only=True)
        cache["stable"][0] = 9999
        with self.assertRaisesRegex(ValueError, "grid differs"):
            segment_sections(p, 10, cache, None, dual_only=True)

    def test_invalid_logits_do_not_allocate_ids(self):
        p, cache = scene()
        with self.assertRaisesRegex(ValueError, "finite"):
            segment_sections(p, 10, cache, Sheets(np.nan), dual_only=True)


if __name__ == "__main__":
    unittest.main()
