"""Offline checks for the December PAVICS release. No production files or network."""

import concurrent.futures
import runpy
import sys
import threading
import time
import types
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
choose = runpy.run_path(str(HERE / "release/decisions.py"))["choose"]
priority = runpy.run_path(str(HERE / "benchmark/tests/priority.py"))


def example():
    # Two reversed transfer blocks, then two orders of the same two areas.
    rows = []
    network = []
    cfg = dict(reader="candidate", transfers=8)
    scheduled = dict(rounds=[], mosaics=[], seconds={"grid": 20, "dense": 18}, settings=cfg)
    for block, area in enumerate([312, 206]):
        sources = [dict(i=area, sheet=str(k), download_bytes=10) for k in range(23)]
        for transfers in ([6, 8] if not block else [8, 6]):
            network.append(
                dict(
                    group=block,
                    transfers=transfers,
                    rows=sources,
                    bytes=230,
                    seconds=100 - transfers,
                    retries=[],
                    sha256=[str(k) for k in range(23)],
                )
            )
        for source in sources:
            rows.append(
                dict(
                    i=area,
                    k=source["sheet"],
                    returns=1,
                    digests={"edge.border": "a", "r.ret": "b"},
                    old=dict(seconds=2, file=1, border=1),
                    new=dict(seconds=1, file=1, border=1),
                )
            )
        for policy in ("grid", "dense"):
            tiles = [dict(sheet=s["sheet"], sha256=s["sheet"]) for s in sources]
            scheduled["rounds"].append(
                dict(
                    id=area,
                    policy=policy,
                    seconds=10 if policy == "grid" else 9,
                    peak_workers=10,
                    experiment=cfg,
                    tiles=tiles,
                )
            )
            scheduled["mosaics"].append(dict(id=area, policy=policy, sha256=str(area)))
    summary = dict(
        old=92, new=46, wins=46, n=46, peak=10, returns=46, new_binary="candidate", old_binary="production"
    )
    return network, dict(rows=rows, summary=summary), scheduled


class Acceptance(unittest.TestCase):
    def test_selection(self):
        net, pairs, sched = example()
        choice = choose(net, pairs, sched)
        self.assertEqual((choice["transfers"], choice["reader"], choice["schedule"]), (8, "new", "dense"))
        # A faster setting with extra resets is not a safe choice for the comparison.
        net[1]["retries"].append("reset")
        with self.assertRaises(AssertionError):
            choose(net, pairs, sched)
        sched["settings"]["transfers"] = 6
        self.assertEqual(choose(net, pairs, sched)["transfers"], 6)

    def test_ties_keep_baseline(self):
        net, pairs, sched = example()
        for r in net:
            r["seconds"] = 1
        for r in pairs["rows"]:
            r["old"]["seconds"] = r["new"]["seconds"]
        pairs["summary"].update(old=46, wins=0)
        sched["settings"].update(reader="production", transfers=6)
        for r in sched["rounds"]:
            r["seconds"] = 10
        sched["seconds"]["dense"] = 20
        choice = choose(net, pairs, sched)
        self.assertEqual((choice["transfers"], choice["reader"], choice["schedule"]), (6, "old", "grid"))

    def test_reject_missing_or_changed_evidence(self):
        for failure in ("input", "border", "tile", "mosaic", "partial", "workers"):
            with self.subTest(failure=failure):
                net, pairs, sched = example()
                if failure == "input":
                    net[-1]["sha256"][0] = "wrong"
                elif failure == "border":
                    pairs["rows"][0]["new"]["border"] = 42
                elif failure == "tile":
                    sched["rounds"][0]["tiles"][0]["sha256"] = "wrong"
                elif failure == "mosaic":
                    sched["mosaics"][0]["sha256"] = "wrong"
                elif failure == "partial":
                    pairs["rows"].pop()
                else:
                    sched["rounds"][0]["peak_workers"] = 11
                with self.assertRaises(AssertionError):
                    choose(net, pairs, sched)


class Schedule(unittest.TestCase):
    def test_order_honours_dependencies_and_bounds_delay(self):
        keys = ["small", "middle", "big"]
        meta = {k: dict(neighbours=[]) for k in keys}
        meta["big"]["neighbours"] = ["border"]
        sizes = {k: dict(download_bytes=i, returns=i) for i, k in enumerate(keys, 1)}
        self.assertEqual(priority["next_read"](keys, sizes, 0), "big")
        self.assertEqual(priority["next_read"](keys, sizes, 3), "small")
        choose_product = priority["next_product"]
        self.assertEqual(choose_product(keys, set(keys), set(keys), meta, sizes, 0), "middle")
        decoded = set([*keys, "border"])
        self.assertEqual(choose_product(keys, set(keys), decoded, meta, sizes, 0), "big")
        self.assertEqual(choose_product(keys, set(keys), decoded, meta, sizes, 3), "small")
        self.assertIsNone(choose_product(keys, set(), decoded, meta, sizes, 0))

    def test_capacity_guard_and_prefetch(self):
        # Load the production pool without importing the private source catalog or GDAL.
        stub = types.ModuleType("checked_mosaic")
        stub.cf = concurrent.futures
        stub.threading = threading
        stub.time = time
        stub.now = lambda: "test"
        modules = {"checked_mosaic": stub, "priority": types.SimpleNamespace(**priority)}
        with patch.dict(sys.modules, modules):
            worker = runpy.run_path(str(HERE / "app/shared_workers.py"))
        cap = worker["Capacity"](list(range(10)))
        gate = threading.Event()
        try:
            cap.put(1, phase="tiles", total=1161)
            self.assertFalse(cap.allow_next({1}, True))
            cap.put(1, phase="mosaic and readback", total=1161)
            cap.put(2, phase="tiles", total=734)
            self.assertTrue(cap.prefetch_only(2))
            self.assertIsNone(cap.submit(2, lambda core: core))
            loads = [cap.submit(2, gate.wait, 10, network=True) for _ in range(worker["TRANSFERS"])]
            self.assertTrue(all(loads))
            self.assertIsNone(cap.submit(2, gate.wait, 10, network=True))
            gate.set()
            self.assertTrue(all(f.result() for f in loads))
            cap.forget(1)
            self.assertIn(cap.submit(2, lambda core: core).result(), range(10))
            for _ in range(5):
                cap.adjust(92, 256, 12, 1e12)
            self.assertEqual(cap.limit, 9)
            cap.adjust(70, 20, 12, 1e12)
            self.assertTrue(cap.hold)
            self.assertIsNone(cap.submit(2, lambda core: core))
            cap.adjust(50, 256, 12, 100e9)
            self.assertTrue(cap.fault)
        finally:
            gate.set()
            cap.close()


if __name__ == "__main__":
    unittest.main()
