"""Run with python -B benchmark/smt/test_smt.py. No private inputs required."""

from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest

from smt_decision import BLOCKS, COUNTS, ORDER, choose, placement, quiet


def rows():
    out = []
    for block, order in enumerate(ORDER):
        for n in order:
            seconds = {40: 100, 48: 91, 56: 94}[n]
            out.append(
                dict(
                    block=block,
                    threads=n,
                    seconds=seconds,
                    tiles_s=seconds - 5,
                    build={"rs_tile": "a" * 64},
                    inputs="b" * 64,
                    rss=46,
                    groups=placement({k: (k, k + 40) for k in range(40)}, [20] * 80, n),
                    cores=40,
                    quiet=[51] * 6,
                    peak=n // 4,
                    rust_peak=n // 4,
                    full_samples=20,
                    holds=0,
                    throttled_samples=0,
                    products={
                        str(i): dict(chm="c" * 64, tiles={str(j): "d" * 64 for j in range(COUNTS[i])})
                        for i in BLOCKS[block]
                    },
                )
            )
    return out


class ThreadComparison(unittest.TestCase):
    def test_recorded_measurements(self):
        # Replay the numeric decision offline. The production output hashes
        # and the identity checks that produced this summary stay on PAVICS.
        here = Path(__file__).resolve().parent
        result = json.loads((here / "smt-results.json").read_bytes())
        self.assertEqual(
            set(result["sources"]),
            {"cache_smt.py", "smt_decision.py", "smt_trial.py", "resume_smt.py"},
        )
        for name, expected in result["sources"].items():
            self.assertEqual(hashlib.sha256((here / name).read_bytes()).hexdigest(), expected)
        self.assertEqual(
            result["previous"], "e37425dbee7aa51d88561f3d93c4868f59274cc0703f2b70c33ebf25072875ae"
        )
        self.assertEqual(result["files"], sum(COUNTS.values()))
        self.assertGreater(result["min_returns"], 100_000_000)
        data = rows()
        for row, sample in zip(data, result["samples"], strict=True):
            self.assertEqual((row["block"] + 1, row["threads"]), (sample["block"], sample["threads"]))
            self.assertTrue(0 <= sample["baseline_cpu_percent"] <= 55)
            self.assertTrue(0 < sample["full_samples"] <= sample["samples"])
            self.assertTrue(0 <= sample["throttled_samples"] <= sample["samples"])
            self.assertTrue(0 < sample["min_workers"] <= sample["threads"] // 4)
            row.update({k: v for k, v in sample.items() if k != "block"})
        self.assertEqual(choose(data), result["selected"])

    def test_physical_first(self):
        usage = [0, 70] * 40
        topology = {k: (k, k + 40) for k in range(40)}
        for n in (40, 48, 56):
            groups = placement(topology, usage, n)
            cpus = [int(s) for g in groups for s in g.split(",")]
            self.assertEqual(len(cpus), n)
            self.assertEqual(len(set(cpus)), n)
            self.assertEqual({c % 40 for c in cpus[:40]}, set(range(40)))
            self.assertTrue(all(usage[c] == 0 for c in cpus[40:]))
        with self.assertRaises(ValueError):
            placement({**topology, 2: (0, 40)}, usage, 56)
        with self.assertRaises(ValueError):
            placement(topology, usage, 64)

    def test_quiet_window(self):
        self.assertTrue(quiet([55] * 6))
        for samples in ([30] * 5, [56] * 6, [40] * 5 + [61], [-1] * 6):
            self.assertFalse(quiet(samples))

    def test_both_groups_must_improve(self):
        data = rows()
        self.assertEqual(choose(data)["threads"], 48)
        data[1]["tiles_s"] = 95
        data[1]["seconds"] = 96
        self.assertEqual(choose(data)["threads"], 56)
        data[3]["seconds"] = 101
        self.assertEqual(choose(data)["threads"], 40)

    def test_did_not_reach_target(self):
        data = rows()
        data[1]["rust_peak"] = 10
        data[2]["full_samples"] = 0
        self.assertEqual(choose(data)["threads"], 40)

    def test_refuse_inconsistent_evidence(self):
        base = rows()
        for kind in ("input", "tile", "mosaic", "build", "memory", "load", "affinity", "order", "short"):
            with self.subTest(kind=kind):
                data = deepcopy(base)
                item = data[1]
                if kind == "input":
                    item["inputs"] = "0" * 64
                if kind == "tile":
                    item["products"]["295"]["tiles"]["0"] = "0" * 64
                if kind == "mosaic":
                    item["products"]["320"]["chm"] = "0" * 64
                if kind == "build":
                    item["build"] = {}
                if kind == "memory":
                    item["rss"] = 96
                if kind == "load":
                    item["quiet"][0] = 70
                if kind == "affinity":
                    item["groups"][1] = item["groups"][0]
                if kind == "order":
                    data.reverse()
                if kind == "short":
                    data.pop()
                with self.assertRaises(AssertionError):
                    choose(data)


if __name__ == "__main__":
    unittest.main()
