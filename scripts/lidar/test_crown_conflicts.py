"""Regression checks for upper-canopy screening and event scoring."""

import unittest

import numpy as np
from benchmark_conflicts import events, marked_events, score
from crown_conflicts import assignments, find_peaks, screen


def top(x=12, y=20):
    a, b = np.mgrid[-0.875:1:0.25, -0.875:1:0.25].reshape(2, -1)
    return np.c_[x + a, y + b, 20 - a**2 - b**2]


class ConflictTests(unittest.TestCase):
    def test_merge_or_two_isolated_crowns(self):
        cloud = np.vstack([top(), top(18)])
        original = cloud.copy()
        peaks = find_peaks(cloud)
        labels = np.zeros(len(cloud), dtype=int)
        self.assertEqual(
            screen(peaks, labels)[0], {"peaks": 2, "span_m": 6.0, "peers": []}
        )
        labels[len(top()) :] = 2**40
        self.assertEqual(events(screen(peaks, labels)), (set(), set()))
        np.testing.assert_array_equal(original, cloud)
        self.assertEqual(len(np.unique(peaks.rows)), len(peaks.rows))

    def test_split_symmetric_and_unassigned_votes_count(self):
        peaks = find_peaks(top())
        # 64 votes. 39 dominate. 11 clear the 16 percent threshold.
        labels = np.repeat([0, 21, -1], [39, 11, 14])
        result = screen(peaks, labels)
        self.assertEqual(result[0]["peaks"], 1)
        self.assertEqual(
            result[0]["peers"], [{"label": 21, "own": 39, "other": 11, "total": 64}]
        )
        self.assertEqual(
            result[21]["peers"], [{"label": 0, "own": 11, "other": 39, "total": 64}]
        )
        self.assertEqual(events(result), (set(), {(0, 21)}))
        labels[38] = labels[49] = -1
        self.assertEqual(
            screen(peaks, labels)[0], {"peaks": 0, "span_m": None, "peers": []}
        )

    def test_repeat_evidence_keeps_strongest_pair_once(self):
        peaks = find_peaks(np.vstack([top(), top(19)]))
        labels = np.repeat([0, 1, 0, 1], [42, 22, 32, 32])
        result = screen(peaks, labels)
        self.assertEqual(
            result[1]["peers"], [{"label": 0, "own": 32, "other": 32, "total": 64}]
        )

    def test_ambiguous_boundary_never_counts_twice(self):
        a = np.arange(6)
        b = np.arange(4, 9)
        expected = np.array([0, 0, 0, 0, -2, -2, 1, 1, 1, -1])
        for parts in [[(0, a), (1, b)], [(1, b), (0, a)]]:
            np.testing.assert_array_equal(assignments(10, parts), expected)
        with self.assertRaises(ValueError):
            assignments(6, [(0, b)])

    def test_abstain_on_missing_sparse_edge_and_low_returns(self):
        for xyz in (np.empty((0, 3)), top()[:20], top(1)[:32], top() - [0, 0, 15]):
            self.assertEqual(screen(find_peaks(xyz), np.zeros(len(xyz), dtype=int)), {})
        self.assertEqual(screen(find_peaks(top()), np.full(64, -1)), {})

    def test_source_correspondence(self):
        for cloud in ([[0, 0, np.nan]], [[51, 0, 18]], [[0, 1]]):
            with self.assertRaises(ValueError):
                find_peaks(cloud)
        for bad in (np.zeros(63, dtype=int), np.ones(64), np.ones((64, 1), dtype=int)):
            with self.assertRaises(ValueError):
                screen(find_peaks(top()), bad)

    def test_marked_events_require_exact_pairs_and_keep_outside_separate(self):
        ref = np.repeat([0, 1, -1], [5, 5, 1])
        labels = np.array([0, 0, 0, 2, 1, 0, 0, -1, -1, -1, 8])
        covered, merged, pairs = marked_events(ref, labels)
        self.assertEqual(merged, {0})
        self.assertEqual(pairs, {(0, 1), (0, 2), (1, 2)})
        self.assertEqual(score(pairs, {(0, 1), (1, 8)}, covered), [1, 3, 0, 1])
        self.assertEqual(score(merged, {0, 1, 8}, covered), [1, 1, 1, 1])
