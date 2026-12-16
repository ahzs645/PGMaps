"""Offline integrity and decision checks. No inventory or private data needed."""

from copy import deepcopy
import hashlib
import json
from pathlib import Path
import unittest

from points_decision import BLOCKS, COUNTS, FIELDS, FLAGS, aggregate, order, select

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[1]


def paired(mode="both"):
    result = []
    for j, m in order(mode):
        names = {i: [f"sheet-{i}-{k}" for k in range(COUNTS[i])] for i in BLOCKS[j]}
        d = 100 if m == "control" else 90
        meta = dict.fromkeys(FIELDS, d)
        meta["guarded"] = bool(FLAGS[m][0])
        workers = 10 if j == 0 and (mode == "both" or m == "control") else 2
        result.append(
            dict(
                mode=m,
                block=j,
                seconds=d,
                tiles_s=d - 2,
                groups=[",".join(str(4 * k + t) for t in range(4)) for k in range(workers)],
                products={
                    str(i): dict(chm="c" * 64, tiles={k: "d" * 64 for k in keys}) for i, keys in names.items()
                },
                inputs="a" * 64,
                build={"rs_tile": "old" if m == "control" else "new"},
                binaries=["old", "new"],
                flags=list(FLAGS[m]),
                peak=workers,
                account_peak=8.5,
                account_mean=7.4,
                rss=44,
                cpu=75,
                throttled=2,
                samples=45,
                hashes={
                    k: dict.fromkeys(("r.ret", "edge.border", "bem.f32", "chm.f32"), "e" * 64)
                    for keys in names.values()
                    for k in keys
                },
                times={k: dict(meta) for keys in names.values() for k in keys},
            )
        )
    return result


class Backlog(unittest.TestCase):
    def test_header_limits_and_extended_counts(self):
        import struct
        from sample_backlog import parse_header

        head = bytearray(375)
        head[:4] = b"LASF"
        head[24:26] = bytes((1, 2))
        struct.pack_into("<H", head, 94, 227)
        struct.pack_into("<I", head, 107, 987)
        content_range = "bytes 0-374/999"
        self.assertEqual(parse_header(head, content_range), (987, 999))
        head[25] = 4
        struct.pack_into("<H", head, 94, 375)
        struct.pack_into("<Q", head, 247, 2**33)
        self.assertEqual(parse_header(head, content_range), (2**33, 999))
        for malformed, span in [
            (head[:-1], content_range),
            (head, "bytes 1-375/999"),
            (bytes(375), content_range),
        ]:
            with self.assertRaises(ValueError):
                parse_header(malformed, span)

    def test_weight_groups_and_exclude_receipts(self):
        from sample_backlog import backlog, sample
        from tempfile import TemporaryDirectory

        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "plans").mkdir()
            (p / "queue.json").write_text(json.dumps([dict(id=i) for i in (1, 2, 3)]))
            for i, n in [(2, 1), (3, 42)]:
                tiles = [dict(sheet=str(k), laz=i) for k in range(n)]
                (p / f"plans/{i}.json").write_text(json.dumps(dict(tiles=tiles)))
            cp = dict(complete={"1": {}}, partial={"3": {"0": "done"}})
            result = sample(backlog(p, cp), fetch=lambda i: (i, i * 10))
        self.assertEqual((result["areas"], result["entries"], result["samples"]), (2, 42, 3))
        self.assertEqual(result["estimated_points"], 2 + 3 * 41)
        self.assertEqual(result["estimated_bytes"], 1250)


class Points(unittest.TestCase):
    def test_reject_bad_evidence(self):
        rows = paired()
        for fault in (
            "r.ret",
            "edge.border",
            "chm.f32",
            "bem.f32",
            "tile",
            "mosaic",
            "partial",
            "clock",
            "cpu",
            "flags",
            "binary",
            "memory",
            "guard",
            "inputs",
            "order",
        ):
            with self.subTest(fault=fault), self.assertRaises(AssertionError):
                bad = deepcopy(rows)
                v = bad[1]
                k = next(iter(v["times"]))
                if fault == "tile":
                    v["products"]["295"]["tiles"][k] = "b" * 64
                elif fault == "mosaic":
                    v["products"]["295"]["chm"] = "b" * 64
                elif fault == "partial":
                    del v["times"][k]
                elif fault == "clock":
                    v["times"][k]["parse"] = float("nan")
                elif fault == "cpu":
                    v["groups"][1] = v["groups"][0]
                elif fault == "flags":
                    v["flags"] = [0, 0]
                elif fault == "binary":
                    v["build"]["rs_tile"] = "other"
                elif fault == "memory":
                    v["rss"] = 99
                elif fault == "guard":
                    v["times"][k]["guarded"] = False
                elif fault == "inputs":
                    v["inputs"] = "f" * 64
                elif fault == "order":
                    bad.reverse()
                else:
                    v["hashes"][k][fault] = "1" * 64
                aggregate(bad, "both")

    def test_independent_stage_decisions(self):
        for mode in ("both", "parse", "canopy"):
            series = aggregate(paired(mode), mode)
            self.assertTrue(select(series, mode)["eligible"])
            for field in ("tiles_s", "seconds"):
                data = deepcopy(series)
                for n in (1, 3):
                    data[n][field] = 100
                self.assertFalse(select(data, mode)["eligible"])
        for metric in ("parse", "read", "ground", "heights", "product"):
            series = aggregate(paired(), "both")
            for row in series[1::2]:
                row["wins"][metric] = 0
            result = select(series, "both")
            self.assertFalse(result["eligible"])
            self.assertEqual(
                result["passed"],
                ["canopy"] if metric in ("parse", "read") else ["parse"],
            )

    def test_old_timing_cannot_hide_a_regression(self):
        series = aggregate(paired(), "both")
        series[3]["seconds"] = 122
        choice = select(series, "both")
        times = choice["totals"]["seconds"]
        self.assertEqual(times["limited"]["files"], 96)
        self.assertLess(times["candidate"], times["control"])
        self.assertFalse(choice["eligible"])
        rows = paired()
        rows[2]["groups"] = rows[3]["groups"] = rows[0]["groups"]
        with self.assertRaises(AssertionError):
            aggregate(rows, "both")

    def test_measured_result(self):
        summary = json.loads((HERE / "points-results.json").read_bytes())
        self.assertEqual((summary["files"], summary["areas"]), (129, 5))
        self.assertGreater(summary["min_returns"], 100_000_000)
        self.assertEqual(
            summary["previous"],
            "83999a8a69708c49a134252b75dd65de65d39bfa142e4ba87d52656c00ec784f",
        )
        for name, sha in summary["builds"]["scripts"].items():
            self.assertEqual(hashlib.sha256((HERE / name).read_bytes()).hexdigest(), sha)
        self.assertEqual(
            summary["builds"]["controller"],
            json.loads((BASE / "benchmark/budget/previous-engine.json").read_bytes())["sha256"]["parallel.py"],
        )
        for item in summary["comparisons"]:
            for row in item["samples"]:
                if row["block"] > 0:
                    self.assertLessEqual(row["account_mean"], 10)
                    self.assertEqual(row["workers"], 2)
            decision = item["decision"]
            self.assertEqual(select(item["samples"], decision["mode"]), decision)
        choice = summary["comparisons"][-1]["decision"]
        self.assertEqual(summary["mode"], choice["mode"] if choice["eligible"] else "control")
        self.assertEqual(tuple(summary["switches"].values()), FLAGS[summary["mode"]])


if __name__ == "__main__":
    unittest.main()
