"""Checks for buffered operating-area timing without downloading LAZ or model weights."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from benchmark_operating_area import (
    GRID,
    block_data,
    dump,
    section_tasks,
    timing_summary,
    validate,
)
from selective_crown_review import candidates
from selective_inventory import _PlotIndex, inventory
from test_selective_crown_review import example


class TimingTest(unittest.TestCase):
    def test_summary_does_not_charge_for_comparison_runs(self):
        with TemporaryDirectory() as d:
            work = Path(d)
            dump(work / "stage.json", {"decode_s": 2})
            dump(work / "normalized.json", {"total_s": 3})
            for name, elapsed in [("primary", 45), ("grid", 4), ("review", 10)]:
                dump(work / (name + ".json"), {"elapsed": elapsed})
            totals = timing_summary(work)
            self.assertEqual(
                totals, {"local_base_s": 9, "local_cpu_review_s": 15, "added_cpu_s": 6}
            )
            dump(work / "sections.json", {"elapsed": 22, "blocks": [{}, {}]})
            totals = timing_summary(work)
            self.assertEqual(totals["local_with_sam_s"], 37)
            self.assertEqual(totals["sam_cores"], 2)

    def test_budget_counts_only_eligible_windows(self):
        tasks = [
            {"i": i, "j": 0, "selected": int(i != 10), "alerts": i} for i in range(11)
        ]
        self.assertEqual(section_tasks(tasks, 0.1), [tasks[9]])
        self.assertEqual(section_tasks(tasks, 0.11), [tasks[9], tasks[8]])
        self.assertEqual(section_tasks(tasks, 1), tasks[:-1])
        self.assertEqual(section_tasks([], 0.1), [])
        with self.assertRaises(ValueError):
            section_tasks(tasks, 1.1)

    def test_neighbours_provide_context_once(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            (root / "bins").mkdir()
            a = np.zeros(6, GRID)
            a["x"] = [7999, 8000, 9999, 10000, 11999, 12000]
            a["y"] = 200
            a["id"] = np.arange(6)
            a["own"] = True
            a[:3].tofile(root / "bins" / "0_0.bin")
            a[3:].tofile(root / "bins" / "1_0.bin")
            emitted = []
            for i in range(2):
                xyz, own, _, offset = block_data(root, {"i": i, "j": 0, "n": 3})
                self.assertEqual(len(xyz), 5)
                self.assertTrue(np.all((xyz[own, 0] >= 20) & (xyz[own, 0] < 120)))
                emitted.extend(offset)
            self.assertEqual(emitted, list(range(6)))

    def test_proposals_ignore_peaks_in_margin(self):
        xyz = example()
        idx = _PlotIndex(xyz, 10)
        labels, records, _ = inventory(xyz, 10, _index=idx)
        alerts, regions = candidates(xyz, 10, labels, records, 4, idx)
        self.assertTrue(alerts)
        suppressed, same = candidates(
            xyz, 10, labels, records, 4, idx, eligible=np.zeros(len(xyz), bool)
        )
        self.assertEqual(suppressed, [])
        np.testing.assert_array_equal(regions, same)
        with self.assertRaises(ValueError):
            candidates(xyz, 10, labels, records, 4, idx, eligible=np.ones(1, bool))

    def test_index_matches_full_scan(self):
        xyz = np.random.default_rng(8476).uniform(0, 40, (20000, 3))
        a, first, _ = inventory(xyz, 40)
        b, second, _ = inventory(xyz, 40, _index=_PlotIndex(xyz, 40))
        self.assertGreater(len(first), 0)
        self.assertEqual(first, second)
        for name in a:
            np.testing.assert_array_equal(a[name], b[name])

    def test_validate_rejects_duplicate_offsets_across_cores(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            dump(root / "stage.json", {"sources": [{"source": 2, "inside": 2}]})
            dump(
                root / "review.json",
                {"blocks": [{"i": i, "j": 0, "n": 1, "selected": 0} for i in range(2)]},
            )
            for mode in ("review", "grid", "primary"):
                folder = root / mode
                folder.mkdir()
                for i in range(2):
                    np.savez(
                        folder / f"{i}_0.npz",
                        src=[0],
                        offset=[0],
                        primary=[1],
                        cpu_review=[1],
                    )
            with self.assertRaisesRegex(AssertionError, "Duplicate"):
                validate(root)
