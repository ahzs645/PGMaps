"""Small checks for proposal identity, refitting and review-only changes."""

import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
# Resolve the sibling study helpers in a clean checkout as well as in the offline kit.
_trials = Path(__file__).resolve().parents[1]
for _where in (_trials.parent, _trials / "separation", _trials, _trials / "external"):
    if str(_where) not in sys.path:
        sys.path.insert(0, str(_where))

from bench import tips
from continuity import variants
from generate import checked, digest
from stem_matching import linked

from rank import assign


class TestMethods(unittest.TestCase):
    def setUp(self):
        z = np.linspace(2.0, 10.0, 40)
        a = np.column_stack([z * 0, z * 0, z])
        self.p = np.vstack([a, a + [1.2, 0, 0]])
        self.two = np.repeat([1, 2], 40).astype("i4")

    def test_alignment(self):
        with tempfile.TemporaryDirectory() as t:
            path = Path(t, "x.npz")
            np.savez(path, pred=self.two, sha256=digest(self.p))
            np.testing.assert_array_equal(checked(path, self.p), self.two)
            with self.assertRaises(ValueError):
                checked(path, self.p[::-1])
            np.savez(path, pred=-self.two, sha256=digest(self.p))
            with self.assertRaises(ValueError):
                checked(path, self.p)

    def test_competing_sources(self):
        a = assign(
            self.p,
            {"one": self.two, "other": self.two + 20},
            np.array([0.4, 0.2, 0.7, 0.1]),
        )
        np.testing.assert_array_equal(a["pred"], np.repeat([1, 0], 40))
        self.assertEqual(a["source"], ["background", "other"])
        self.assertEqual(a["proposal_id"], [0, 21])

    def test_two_supported_axes(self):
        rank = np.ones(len(self.p), dtype="i4")
        fill, split = variants(self.p, rank, self.two)
        np.testing.assert_array_equal(rank, 1)
        np.testing.assert_array_equal(fill, rank)
        np.testing.assert_array_equal(split, self.two)
        p = self.p.copy()
        p[40:, 0] = 0.4
        np.testing.assert_array_equal(variants(p, rank, self.two)[1], rank)

    def test_gap_and_distant_outlier(self):
        p = self.p.copy()
        p[10, 0] = 0.1
        p[20, 0] = 2.0
        rank = self.two.copy()
        rank[[10, 20]] = 0
        fill, _ = variants(p, rank, self.two)
        self.assertEqual(fill[10], 1)
        self.assertEqual(fill[20], 0)
        np.testing.assert_array_equal(tips(p, rank), tips(p, fill))

    def test_stem_link_is_unique(self):
        obs = np.array([[0, 0, 6], [0, 0, 9], [0, 0, 15]])
        i, j = linked(obs, np.array([[0, 0, 7], [1, 0, 25]]))
        self.assertEqual(len(i), 1)
        self.assertEqual(j[0], 0)
        self.assertEqual(len(linked(obs, np.empty((0, 3)))[0]), 0)


if __name__ == "__main__":
    unittest.main()
