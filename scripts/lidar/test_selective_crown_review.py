"""Synthetic checks. No downloaded point clouds, model weights or GPU required."""

import unittest
from unittest.mock import patch

import numpy as np
import selective_inventory
from borfit_reference import prepare
from selective_crown_review import review_inventory, stem_evidence
from score_crown_review import flag_metrics, score
from section_sam import SectionModel
from selective_inventory import inventory


def example():
    x, y = np.meshgrid(np.arange(1, 9, 0.2), np.arange(1, 9, 0.2))
    h = 21 - 0.25 * ((x - 5) ** 2 + (y - 5) ** 2)
    canopy = np.c_[x.ravel(), y.ravel(), h.ravel()]
    heights = np.arange(1.1, 9.4, 0.045)
    stem = np.c_[3.11 + 0.025 * np.sin(heights), 4.82 + 0.02 * np.cos(heights), heights]
    return np.vstack([canopy, stem])


class RejectAll:
    def __init__(self):
        self.calls = []
        self.sheets = 0

    def encode_sheet(self, pixels):
        self.sheets += 1

    def decode(self, box, clicks):
        self.calls.append(len(clicks))
        return -np.ones((256, 256), dtype="f"), 0.1


class ReviewTests(unittest.TestCase):
    def test_hidden_stem_and_alignment(self):
        xyz = example()
        prior = inventory(xyz, 10)[0]["stable"]
        with patch.object(
            selective_inventory, "_grids", wraps=selective_inventory._grids
        ) as grids:
            model = RejectAll()
            labels, flags, decisions, m = review_inventory(xyz, 10, model, budget=1)
        self.assertEqual(grids.call_count, 1)
        np.testing.assert_equal(labels["primary"], prior)
        np.testing.assert_equal(labels["suggested"], prior)
        self.assertEqual(m["selected"], 1)
        self.assertEqual(len(decisions), 1)
        self.assertTrue(np.any(labels["cpu_review"] != prior))
        chosen = next(r for r in flags if r["selected"])
        self.assertEqual(chosen["source"], "lower_layer")
        self.assertGreaterEqual(chosen["evidence"]["longest_run_m"], 6)
        self.assertEqual(len(model.calls), 2)
        self.assertTrue(all(c in (1, 2) for c in model.calls))
        self.assertEqual(model.sheets, 1)
        self.assertEqual(
            labels["proposals"][xyz[:, 2].argmax()], prior[xyz[:, 2].argmax()]
        )

    def test_budget_never_erases_flags_or_changes_primary(self):
        model = RejectAll()
        labels, flags, decisions, _ = review_inventory(example(), 10, model, budget=0)
        self.assertTrue(flags)
        self.assertFalse(decisions)
        self.assertFalse(model.calls)
        self.assertEqual(model.sheets, 0)
        for name in ["cpu_review", "suggested"]:
            np.testing.assert_equal(labels[name], labels["primary"])
        with self.assertRaises(ValueError):
            review_inventory(example(), 10, budget=-1)

    def test_cpu_only_and_empty(self):
        for points in (example(), np.empty((0, 3)), np.array([[0.1, 1, 2.0]])):
            layers, _, _, _ = review_inventory(points, 10)
            self.assertNotIn("suggested", layers)
            self.assertEqual(layers["primary"].shape, (len(points),))

    def test_overhead_branch_without_a_base(self):
        pts = np.array([[x, 0.0, 8.3] for x in np.arange(0.01, 3, 0.1)])
        e = stem_evidence(pts, np.zeros(2), 10, np.array([3.0, 0.0]))
        self.assertTrue(e["branch_warning"])
        self.assertFalse(e["supported"])
        self.assertEqual(e["longest_run_m"], 1)

    def test_lean_is_measured_in_horizontal_metres_per_metre(self):
        z = np.arange(1.1, 9, 1.0)
        pts = np.c_[0.04 * z, 0 * z, z]
        e = stem_evidence(pts, np.zeros(2), 10, np.array([3.0, 0.0]))
        self.assertAlmostEqual(e["lean_m_per_m"], 0.04)
        self.assertAlmostEqual(e["residual_m"], 0)
        self.assertTrue(e["supported"])

    def test_tensor_output_does_not_cross_batch_elements(self):
        class Fake:
            def get_inputs(self):
                return [type("Input", (), {"name": "pixel_values"})]

            def run(self, _, feed):
                return [feed["pixel_values"][:, 0, 0, 0].reshape(-1, 1)]

        obj = SectionModel.__new__(SectionModel)
        obj.encoder = Fake()
        inputs = np.zeros((2, 8, 8, 3), dtype="u1")
        inputs[1] = 255
        a, b = obj.encode_sheets(inputs)
        self.assertLess(a["image_embeddings.0"][0, 0], 0)
        self.assertGreater(b["image_embeddings.0"][0, 0], 0)
        with self.assertRaises(ValueError):
            review_inventory(example(), 10, RejectAll(), pack_size=2, tensor_batch=2)

    def test_reference_uses_full_tree_ids(self):
        class Cloud:
            xyz = np.array(
                [
                    [0.0, 0.0, 50.0],
                    [0.0, 0.0, 51.0],
                    [0.0, 0.0, 58.0],
                    [0.0, 0.0, 65.0],
                    [0.0, 0.0, 68.0],
                ]
            )

            def __getitem__(self, key):
                if key != "Tree":
                    raise KeyError(key)
                return np.array([2, 1, 7, 18, 130], dtype=np.uint64)

        pts, _, tree, ng = prepare(Cloud())
        np.testing.assert_equal(tree, [-1, -1, 7, 18, 130])
        self.assertEqual(ng, 1)
        np.testing.assert_allclose(pts[:, 2], [0, 1, 8, 15, 18], atol=1e-6)

    def test_two_trees_one_id_are_one_merge_and_one_match(self):
        truth = np.repeat([41, 42], 30)
        pred = np.ones(60, dtype=int)
        pts = np.ones((60, 3)) * 8
        q = score(pts, truth, {"primary": pred, "suggested": truth})
        self.assertEqual(q["primary"]["summary"]["matched"], 1)
        self.assertEqual(q["primary"]["summary"]["resolved"], 0)
        self.assertEqual(q["suggested"]["summary"]["resolved"], 1)
        self.assertEqual(
            flag_metrics(q["primary"], [{"original": 1}] * 2)["flagged_merges"], 1
        )
        self.assertRaises(ValueError, score, pts, truth[:-1], {"primary": pred})
