"""Offline checks for the December PAVICS release. No production files or network."""

import ast
import concurrent.futures
import os
import struct
import subprocess
import urllib.parse
import tempfile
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
choose_axes = runpy.run_path(str(HERE / "benchmark/axes/choose_axes.py"))["choose"]
resources = types.SimpleNamespace(virtual_memory=lambda: types.SimpleNamespace(available=256 * 2**30))
with patch.dict(sys.modules, {"psutil": resources}):
    store = runpy.run_path(str(HERE / "app/return_store.py"))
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
        stub.RAM_BUDGET = 16 * 2**30
        modules = {
            "checked_mosaic": stub,
            "priority": types.SimpleNamespace(**priority),
            "return_store": types.SimpleNamespace(**store),
        }
        with patch.dict(sys.modules, modules):
            worker = runpy.run_path(str(HERE / "app/shared_workers.py"))
        with patch.dict(sys.modules, modules):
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


class ScratchFiles(unittest.TestCase):
    def test_reservation_from_las_header(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "source.laz"
            head = bytearray(375)
            head[:4] = b"LASF"
            struct.pack_into("<H", head, 94, 227)
            struct.pack_into("<I", head, 107, 99)
            p.write_bytes(head)
            self.assertEqual(store["return_size"](p), 32 + 13 * 99)
            struct.pack_into("<H", head, 94, 375)
            struct.pack_into("<Q", head, 247, 2**33)
            p.write_bytes(head)
            self.assertEqual(store["return_size"](p), 32 + 13 * 2**33)
            p.write_bytes(b"LASF")
            self.assertEqual(store["return_size"](p), 0)

    def test_capacity_and_failed_area_cleanup(self):
        cache = store["ReturnStore"](100)
        one, two, three = map(Path, ["a/1/r.ret", "b/2/r.ret", "b/3/r.ret"])
        with tempfile.TemporaryFile() as f, patch.dict(
            cache.allocate.__globals__, anonymous_fd=lambda: os.dup(f.fileno())
        ):
            self.assertTrue(cache.allocate(one, 55))
            self.assertTrue(cache.allocate(two, 45))
            self.assertFalse(cache.allocate(three, 1))
            self.assertEqual(cache.handle(three), (three, ()))
            old = cache.handle(one)[1][0]
            cache.release_area(Path("a"))
            with self.assertRaises(OSError):
                os.fstat(old)
            self.assertEqual(cache.reserved, 45)
            os.fstat(cache.handle(two)[1][0])
            cache.discard(two)
            self.assertEqual(cache.reserved, 0)
            self.assertEqual(cache.peak, 100)
            with patch.object(
                resources, "virtual_memory", return_value=types.SimpleNamespace(available=2**30)
            ):
                self.assertFalse(cache.allocate(one, 1))
        with patch.dict(cache.allocate.__globals__, anonymous_fd=lambda: None):
            self.assertFalse(cache.allocate(one, 1))


def dense_example():
    inputs, rows, tiles = [], [], []
    for i, n in [(543, 30), (364, 12), (402, 17)]:
        for k in range(n):
            source = dict(i=i, key=str(k), returns=180_000_000)
            inputs.append(dict(**source, download_bytes=800_000_000))
            old = dict(load=4, file=k, border=k, timings=dict(parse_s=10, total_s=19, dump_returns_s=4))
            new = dict(
                load=1,
                file=k,
                border=k,
                timings=dict(parse_s=4, total_s=10, dump_returns_s=2, utm_table_s=1),
            )
            rows.append(
                dict(
                    **source,
                    first="new" if len(rows) % 2 else "old",
                    new_binary="b",
                    old_binary="a",
                    old=old,
                    new=new,
                    disk_load=2,
                    ram_sha256="a" * 64,
                    edge_sha256="b" * 64,
                )
            )
        for name in ("deflate", "plain", "plain", "deflate"):
            t = 10 if name == "deflate" else 7
            tiles.append(dict(i=i, method=name, tiles=n, sha256=str(i), elapsed=t + 1, assembly=t))
    return inputs, dict(rows=rows, peak_workers=10, peak_gib=65, peak_scratch=100), dict(rows=tiles)


class AxisDecisions(unittest.TestCase):
    def test_independent_choices(self):
        sources, pairs, areas = dense_example()
        decision = choose_axes(sources, pairs, areas)
        self.assertTrue(all(decision[k] for k in ("cache_utm", "direct", "ram", "plain")))
        for r in pairs["rows"]:
            r["new"]["timings"]["utm_table_s"] = 7
            r["new"]["timings"]["dump_returns_s"] = 5.5
        for a in areas["rows"]:
            a["elapsed"] = 12
        decision = choose_axes(sources, pairs, areas)
        self.assertFalse(decision["cache_utm"])
        self.assertTrue(decision["direct"])
        self.assertFalse(decision["ram"])
        self.assertFalse(decision["plain"])

    def test_incomplete_or_invalid_evidence(self):
        for failure in ("size", "mosaic", "border", "cpu", "nan"):
            with self.subTest(failure=failure):
                inputs, pairs, areas = dense_example()
                if failure == "size":
                    inputs.pop()
                elif failure == "mosaic":
                    areas["rows"][0]["sha256"] = "wrong"
                elif failure == "border":
                    pairs["rows"][0]["new"]["border"] = 1234
                elif failure == "cpu":
                    pairs["peak_workers"] = 11
                else:
                    pairs["rows"][0]["old"]["timings"]["total_s"] = float("nan")
                with self.assertRaises(AssertionError):
                    choose_axes(inputs, pairs, areas)


def tile_functions():
    # Isolate the production download and cleanup paths from GDAL and the private inventory.
    p = HERE / "app/production_tiles.py"
    tree = ast.parse(p.read_bytes())
    tree.body = [
        n
        for n in tree.body
        if isinstance(n, ast.FunctionDef) and n.name in ("download_url", "fetch", "decode")
    ]
    ns = dict(urllib=urllib, subprocess=subprocess, time=time, Path=Path, CACHE_UTM=True)
    exec(compile(tree, str(p), "exec"), ns)
    return ns


class Downloads(unittest.TestCase):
    def test_curl_url_and_unchanged_marker(self):
        ns = tile_functions()
        ns["validate_source"] = lambda t, p, start: p.stat().st_size
        prefix = "https://nrs.objectstore.gov.bc.ca/a%20b/"
        for name in ("tile.laz", "tile (2).laz", "tile%20(2).laz", "a+b (2).laz"):
            tile = dict(filename=name, laz=prefix + name)
            with self.subTest(name=name), tempfile.TemporaryDirectory() as f:
                d = Path(f)

                def receive(cmd, **kw):
                    self.assertEqual(cmd[-1], prefix + name.replace(" ", "%20"))
                    Path(cmd[-2]).write_bytes(bytes(375))
                    return subprocess.CompletedProcess(cmd, 0, "200 375", "")

                with patch.object(subprocess, "run", side_effect=receive) as call:
                    self.assertEqual(ns["fetch"](tile, d), 375)
                    self.assertEqual(ns["fetch"](tile, d), 375)
                    call.assert_called_once()
                self.assertEqual(tile, dict(filename=name, laz=prefix + name))
                self.assertEqual((d / "download.ok").read_text(), name)
                self.assertFalse((d / "source.laz.part").exists())
        for url in ("https://other.example/a (2).laz", prefix.replace("https:", "http:")):
            with self.assertRaises(AssertionError):
                ns["download_url"](url)

    def test_delete_raw_only_after_checked_decode(self):
        ns = tile_functions()
        ns["ar"] = types.SimpleNamespace(border_boxes=lambda *a: "")
        ns["engine"] = lambda *a: dict(returns_kept=2, timings_s=dict(total_s=1))
        disk = types.SimpleNamespace(budget=0, handle=lambda key: (key, ()))
        tile = dict(filename="tile (2).laz", sheet="tile", grid=[0, 0, 1, 1])
        with (
            tempfile.TemporaryDirectory() as f,
            patch.dict(sys.modules, {"return_store": types.SimpleNamespace(**store)}),
        ):
            work = Path(f)
            d = work / "tile"
            d.mkdir()
            raw, mark = d / "source.laz", d / "download.ok"
            raw.write_bytes(b"LASF")
            mark.write_text(tile["filename"])
            (d / "r.ret").write_bytes(bytes(32))
            args = (tile, {}, work, True, disk, "0")
            with self.assertRaises(AssertionError):
                ns["decode"](*args)
            self.assertTrue(raw.exists() and mark.exists())
            (d / "r.ret").write_bytes(bytes(32 + 13 * 2))
            self.assertEqual(ns["decode"](*args)["returns"], 2)
            self.assertFalse(raw.exists() or mark.exists())
            self.assertTrue((d / "r.ret").exists())


transfers = runpy.run_path(str(HERE / "benchmark/links/transfer_decision.py"))


def transfer_example():
    rows = []
    for j, ids in enumerate(transfers["BLOCKS"]):
        for n in transfers["ORDER"][j]:
            products, inputs = {}, {}
            for i in ids:
                tiles = {str(k): "a" * 64 for k in range(transfers["COUNTS"][i])}
                products[str(i)] = dict(chm="b" * 64, tiles=tiles)
                for k in tiles:
                    inputs[f"{i}-{k}"] = dict(sha256="c" * 64, returns=120_000_000, bytes=800_000_000)
            rows.append(
                dict(
                    limit=n,
                    block=j,
                    peak_io=n,
                    peak=10,
                    rss=40,
                    retries=0,
                    seconds=120 - n,
                    downloads_s=80 - n,
                    tiles_s=100 - n,
                    build={"rs_tile": "d" * 64},
                    products=products,
                    inputs=inputs,
                )
            )
    return rows


class TransferDecisions(unittest.TestCase):
    def test_only_faster_and_no_more_retries(self):
        select = transfers["choose"]
        self.assertEqual(select(transfer_example())["transfers"], 10)
        for field in ("seconds", "tiles_s", "downloads_s", "retries"):
            with self.subTest(field=field):
                rows = transfer_example()
                rows[1][field] += 8
                self.assertEqual(select(rows)["transfers"], 6)

    def test_incomplete_or_changed_pairs(self):
        for case in ("round", "input", "tile", "chm", "peak", "order", "returns"):
            with self.subTest(case=case):
                rows = transfer_example()
                row = rows[1]
                if case == "round":
                    rows.pop()
                elif case == "input":
                    row["inputs"]["295-0"]["sha256"] = "d" * 64
                elif case == "tile":
                    row["products"]["295"]["tiles"]["0"] = "d" * 64
                elif case == "chm":
                    row["products"]["295"]["chm"] = "d" * 64
                elif case == "peak":
                    row["peak_io"] = 6
                elif case == "order":
                    rows.reverse()
                elif case == "returns":
                    for r in rows[:2]:
                        r["inputs"]["295-0"]["returns"] = 99
                with self.assertRaises(AssertionError):
                    transfers["choose"](rows)


if __name__ == "__main__":
    unittest.main()
