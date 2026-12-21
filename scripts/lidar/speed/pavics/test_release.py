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

    def test_account_cpu_limit(self):
        # Load only the scheduler. The rest of parallel.py needs private queue files.
        stub = types.ModuleType("checked_mosaic")
        stub.cf, stub.threading, stub.time = concurrent.futures, threading, time
        stub.now = lambda: "test"
        stub.RAM_BUDGET = 0
        modules = {"checked_mosaic": stub, "return_store": types.SimpleNamespace(**store)}
        with patch.dict(sys.modules, modules):
            env = runpy.run_path(str(HERE / "app/shared_workers.py"))
        path = HERE / "app/parallel.py"
        tree = ast.parse(path.read_bytes())
        tree.body = [
            node for node in tree.body
            if getattr(node, "name", None) in ("bind_cpus", "cpus", "BudgetedCapacity")
            or (isinstance(node, ast.Assign)
                and getattr(node.targets[0], "id", None) in ("WORKERS", "THREADS", "CPU_CEILING"))
        ]

        class Topology:
            def __init__(self, name):
                self.cpu = int(name.split("/")[-2][3:])

            def __truediv__(self, name):
                return types.SimpleNamespace(read_text=lambda: "0" if name == "physical_package_id" else str(self.cpu % 16))

        masks = {k: set(range(32)) for k in (0, 1)}
        threads = [types.SimpleNamespace(id=k) for k in masks]
        env.update(
            os=types.SimpleNamespace(sched_getaffinity=masks.get, sched_setaffinity=masks.__setitem__),
            Path=Topology,
            psutil=types.SimpleNamespace(
                Process=lambda: types.SimpleNamespace(threads=lambda: threads),
                cpu_percent=lambda **kw: list(range(32)),
            ),
        )
        exec(compile(tree, str(path), "exec"), env)
        pool = env["BudgetedCapacity"]
        with self.assertRaises(ValueError):
            pool(["0,1,2,3", "4,5,6,7"])
        with self.assertRaises(ValueError):
            env["bind_cpus"]([33])
        groups = env["cpus"]()
        self.assertEqual(groups, list(map(str, range(10))))
        self.assertEqual(masks[0], masks[1])
        self.assertEqual(len(masks[0]), 10)
        with patch.dict(sys.modules, modules):
            for bad in (groups * 5, groups[:1], groups[:1] * 10, [*groups[:-1], "12"]):
                with self.assertRaises(ValueError):
                    pool(bad)
            cap = pool(groups)
        gate = threading.Event()
        try:
            cap.put(1, phase="tiles", total=12)
            cap.put(2, phase="tiles", total=12)
            jobs = [cap.submit(i, lambda core: gate.wait(5)) for i in (1, 2) * 5]
            self.assertTrue(all(jobs))
            self.assertIsNone(cap.submit(1, lambda core: core))
            cap.observe_account(0, {(1, 0): 12})
            cap.observe_account(30, {(1, 0): 252, (2, 1): 16})
            cap.observe_account(35, {(1, 0): 292, (2, 1): 36})
            self.assertEqual(cap.limit, 10)  # A short burst within the rolling budget.
            cap.observe_account(60, {(1, 0): 540, (2, 1): 76})
            self.assertEqual(cap.limit, 9)
            self.assertFalse(cap.hold)
            cap.observe_account(120, {(1, 0): 1140, (2, 2): 2})
            self.assertTrue(cap.hold)
            self.assertEqual(cap.view()["account_cores"], 10)
            self.assertIsNone(cap.submit(1, lambda: None, network=True))
            gate.set()
            self.assertTrue(all(job.result() for job in jobs))
            for t in range(180, 187):
                cap.adjust(40, 256, 30, 1e12)
                cap.observe_account(t, {(2, 2): 2})
            self.assertFalse(cap.hold)
            self.assertEqual(cap.limit, 10)
            self.assertIn(cap.submit(1, lambda core: core).result(), groups)
        finally:
            gate.set()
            cap.close()

    def test_sample_includes_reaped_cpu_once(self):
        sample = next(n for n in ast.walk(ast.parse((HERE / "app/parallel.py").read_bytes()))
                      if isinstance(n, ast.ClassDef) and n.name == "BudgetedCapacity")

        class Base:
            def sample(self):
                pass

        # One child exits during enumeration. Its CPU transfers to the parent.
        parent_times = iter([(3, 2, 8, 1), (3, 2, 17, 2), (3, 2, 17, 2), (3, 2, 17, 2)])
        survivor = types.SimpleNamespace(pid=13, cpu_times=lambda: types.SimpleNamespace(user=5, system=3))
        exited = types.SimpleNamespace(pid=14, cpu_times=lambda: types.SimpleNamespace(user=9, system=1))
        lists = iter([[survivor, exited], [survivor]])
        parent = types.SimpleNamespace(pid=12, cpu_times=lambda: next(parent_times), children=lambda: next(lists))
        other = types.SimpleNamespace(pid=15, info=dict(pid=15, create_time=1, uids=types.SimpleNamespace(real=42),
                                                      cpu_times=types.SimpleNamespace(user=7, system=1)))
        psutil = types.SimpleNamespace(Process=lambda: parent, process_iter=lambda _: [parent, survivor, other])
        env = dict(Capacity=Base, psutil=psutil, time=time, os=types.SimpleNamespace(getuid=lambda: 42))
        exec(compile(ast.Module(body=[sample], type_ignores=[]), "parallel.py", "exec"), env)
        cap = object.__new__(env["BudgetedCapacity"])
        samples = []
        cap.observe_account = lambda clock, times: samples.append(times)
        cap.sample()
        self.assertEqual(samples, [{"queue": 32, (15, 1): 8}])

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

    def test_lookahead_and_mosaic_limits(self):
        fake = types.ModuleType("checked_mosaic")
        fake.cf, fake.time, fake.threading = concurrent.futures, time, threading
        fake.now = lambda: "now"
        fake.RAM_BUDGET = 0
        modules = {"checked_mosaic": fake, "return_store": types.SimpleNamespace(**store)}
        with patch.dict(sys.modules, modules):
            worker = runpy.run_path(str(HERE / "app/shared_workers.py"))
            cap = worker["Capacity"](["0,1,2,3"] * 10)
        gate = threading.Event()

        def task(cores):
            return gate.wait(10)

        try:
            # Exercise the candidate limits even if the timing gate kept a smaller window.
            with patch.dict(cap.submit.__globals__, WINDOW=24, LEAD_SECONDS=240, MOSAIC_DECODES=2):
                cap.put(1, phase="tiles", total=33, made=0, decoded=10, downloads=20)
                cap.started[1] = time.monotonic() - 310
                self.assertFalse(cap.allow_next({1}, True))
                cap.put(1, phase="tiles", total=33, made=0, decoded=10, downloads=21)
                self.assertTrue(cap.allow_next({1}, True))
                cap.put(1, phase="tiles", total=100, made=40, decoded=60, downloads=96)
                cap.started[1] = time.monotonic() - 500
                self.assertFalse(cap.allow_next({1}, True))
                cap.put(1, phase="tiles", total=100, made=75, decoded=85, downloads=95)
                self.assertTrue(cap.allow_next({1}, True))
                cap.put(2, phase="tiles", total=90, made=0)
                self.assertFalse(cap.prefetch_only(1))
                self.assertTrue(cap.prefetch_only(2))
                self.assertEqual(cap.window(2, 0), 24)
                self.assertEqual(cap.window(2, 30_000_000_000), 0)
                self.assertEqual(cap.window(1, 1), 12)
                self.assertIsNone(cap.submit(2, task, decoding=True))
                handles = [cap.submit(2, gate.wait, 10, network=True) for _ in range(2)]
                self.assertTrue(all(handles))
                self.assertIsNone(cap.submit(2, gate.wait, 10, network=True))
                cap.put(1, phase="mosaic and readback", total=100)
                cap.adjust(30, 256, 65, 1e12)
                self.assertIsNone(cap.submit(2, task, decoding=True))
                cap.adjust(30, 256, 15, 1e12)
                handles.extend(cap.submit(2, task, decoding=True) for _ in range(2))
                self.assertTrue(all(handles))
                self.assertIsNone(cap.submit(2, task, decoding=True))
                self.assertIsNone(cap.submit(2, task))
                self.assertEqual(cap.view()["active"], 2)
                gate.set()
                self.assertTrue(all(h.result() for h in handles))
                cap.forget(1)
                self.assertFalse(cap.prefetch_only(2))
                self.assertTrue(cap.submit(2, task).result())
                cap.forget(2)
                self.assertFalse(cap.buffered or cap.started)
        finally:
            gate.set()
            cap.close()

    def test_prefetch_large_area(self):
        """Exercise a full 24-slot queue, two parked decoders and the release to normal work."""
        fake = types.ModuleType("checked_mosaic")
        fake.cf, fake.time, fake.threading = concurrent.futures, time, threading
        fake.RAM_BUDGET = 0
        fake.now = lambda: "now"
        fake.valid = lambda *args: False
        fake.log = lambda *args: None
        modules = {"checked_mosaic": fake, "return_store": types.SimpleNamespace(**store)}
        with patch.dict(sys.modules, modules):
            worker = runpy.run_path(str(HERE / "app/shared_workers.py"))
            cap = worker["Capacity"](["0,1,2,3"] * 10)
        size = 1161
        table = {
            str(k): dict(
                grid=(k, 0), sheet=str(k), neighbours=[str(j) for j in (k-1, k+1) if 0 <= j < size]
            )
            for k in range(size)
        }
        ready, parked, resume = threading.Event(), threading.Event(), threading.Event()
        fetched, decoded, written = set(), set(), set()

        def fetch(tile, local):
            with cap.lock:
                fetched.add(tile["sheet"])
                if len(fetched) == 24:
                    ready.set()
            return dict(download_bytes=900_000_000)

        def decode(tile, *args):
            with cap.lock:
                decoded.add(tile["sheet"])
                if len(decoded) == 2:
                    parked.set()
            if not resume.wait(10):
                raise TimeoutError("mosaic did not finish")
            return {}

        def produce(tile, *args):
            with cap.lock:
                self.assertTrue(resume.is_set())
                self.assertTrue(decoded.issuperset(tile["neighbours"]))
                written.add(tile["sheet"])

        def progress(made, **kw):
            cap.put(2, phase="tiles", total=size, made=made, **kw)

        params = dict(WINDOW=24, LEAD_SECONDS=240, MOSAIC_DECODES=2, fetch=fetch, decode=decode, produce=produce)
        with tempfile.TemporaryDirectory() as tmp, patch.dict(cap.submit.__globals__, **params):
            cap.put(1, phase="tiles", total=734, made=730, decoded=734, downloads=734)
            progress(0)
            with concurrent.futures.ThreadPoolExecutor(1) as executor:
                work = Path(tmp) / "scratch"
                job = executor.submit(worker["run_tiles"], 2, table, Path(tmp), work, cap, progress)
                try:
                    self.assertTrue(ready.wait(10))
                    self.assertEqual((len(fetched), len(decoded), len(written)), (24, 0, 0))
                    cap.put(1, phase="mosaic and readback", total=734)
                    self.assertTrue(parked.wait(10))
                    self.assertEqual((len(decoded), len(written)), (2, 0))
                    cap.forget(1)
                    resume.set()
                    job.result(timeout=30)
                    self.assertEqual(cap.peak_window, 24)
                    self.assertEqual(fetched, decoded)
                    self.assertEqual(decoded, written)
                    self.assertEqual(written, set(table))
                finally:
                    cap.fault = "test stopping"
                    resume.set()
                    cap.close()

    def test_thread_count_tracks_affinity(self):
        p = HERE / "app/production_tiles.py"
        tree = ast.parse(p.read_bytes())
        tree.body = [
            n
            for n in tree.body
            if (isinstance(n, ast.FunctionDef) and n.name == "engine")
            or (isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)
                and n.targets[0].id == "READ_BATCH_POINTS")
        ]
        import json

        ns = dict(json=json, subprocess=subprocess, os=os, B="rs_tile")
        exec(compile(tree, str(p), "exec"), ns)
        for cores, threads in [("1,2,3", "3"), ("3,4,5,6", "4")]:
            with patch.object(
                subprocess, "run", return_value=subprocess.CompletedProcess([], 0, "{}", "")
            ) as run:
                ns["engine"](["tile", "out"], cores)
                self.assertEqual(run.call_args.args[0][2], cores)
                self.assertEqual(run.call_args.args[0][-2:], ["--threads", threads])
                self.assertEqual(run.call_args.kwargs["env"]["RAYON_NUM_THREADS"], threads)
                self.assertEqual(run.call_args.kwargs["env"]["READ_BATCH_POINTS"], "2000000")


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
        if isinstance(n, ast.FunctionDef) and n.name in ("download_url", "fetch", "decode", "transfer", "response_info")
    ]
    ns = dict(urllib=urllib, subprocess=subprocess, time=time, Path=Path, CACHE_UTM=True, FUSE_LAZ=True)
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


def ahead_rows():
    rows = []
    for label, seconds in zip(("normal", "ahead", "control", "optimized", "twelve"), (100, 84, 50, 40, 35)):
        cold = label in ("normal", "ahead")
        fast = label in ("optimized", "twelve")
        n = 46 if cold else 33
        products = {"295": dict(tiles={k: "a" * 64 for k in range(33)}, chm="b" * 64)}
        if cold:
            products["320"] = dict(tiles={k: "e" * 64 for k in range(13)}, chm="f" * 64)
        rows.append(
            dict(
                label=label,
                seconds=seconds,
                tiles_s=seconds - 2,
                retries=0,
                inputs={i: "c" * 64 for i in range(n)} if cold else {},
                timings={k: [2, 3] if fast else [3, 4] for k in range(n)},
                products=products,
                io=6,
                advance_s=215,
                lead_seconds=240 if label == "ahead" else 0,
                overlap=2,
                window=24,
                peak=12 if label == "twelve" else 10,
                rss=21,
                build={"x": 1},
                binary="new" if fast else "old",
                pipeline=label == "ahead",
                reader=fast,
                terrain=fast,
                groups=12 if label == "twelve" else 10,
                threads=3 if label == "twelve" else 4,
            )
        )
    return rows


class AheadDecision(unittest.TestCase):
    def test_measured_selection(self):
        fn = runpy.run_path(str(HERE / "benchmark/ahead/choose_ahead.py"))["choose"]
        rows = ahead_rows()
        choice = fn(rows)
        self.assertTrue(choice["pipeline"] and choice["combined"] and choice["layout_12x3"])
        self.assertTrue(choice["reader"]["faster"] and choice["terrain"]["faster"])
        rows[1]["overlap"] = 0
        rows[4]["seconds"] = 40
        rows[3]["timings"][0][0] = 999
        choice = fn(rows)
        self.assertFalse(choice["pipeline"] or choice["layout_12x3"] or choice["reader"]["faster"])
        self.assertTrue(choice["terrain"]["faster"])

    def test_confirmation(self):
        with patch.object(sys, "path", [str(HERE / "benchmark/ahead"), *sys.path]):
            fn = runpy.run_path(str(HERE / "benchmark/ahead/confirm.py"))["accepted"]
        rows = ahead_rows()
        final = dict(rows[1], label="confirm", threads=3, groups=12, reader=True, terrain=True, binary="new")
        self.assertTrue(fn(rows, final))
        rows[1]["advance_s"] = 135
        self.assertTrue(fn(rows, dict(final, lead_seconds=300)))
        with self.assertRaises(AssertionError):
            fn(rows, final)
        rows[1]["advance_s"] = 215
        self.assertFalse(fn(rows, dict(final, seconds=101)))
        self.assertFalse(fn(rows, dict(final, retries=1)))
        for change in [dict(threads=4), dict(inputs={}), dict(terrain=False), dict(advance_s=0)]:
            with self.assertRaises(AssertionError):
                fn(rows, dict(final, **change))

    def test_steady_schedule(self):
        with patch.object(sys, "path", [str(HERE / "benchmark/ahead"), *sys.path]):
            mod = runpy.run_path(str(HERE / "benchmark/ahead/steady.py"))
        rows = ahead_rows()
        for r in rows:
            r["build"]["shared_workers.py"] = mod["original"]
        for r in rows[3:]:
            r["timings"] = {k: [4, 5] for k in range(33)}
        rows[1]["advance_s"] = 135
        layout = dict(rows[1], label="confirm", threads=3, groups=12, lead_seconds=300, retries=2)
        new = dict(
            rows[1],
            label="confirm",
            advance_s=230,
            build={**rows[1]["build"], "shared_workers.py": mod["steady"]},
        )
        self.assertIs(mod["select"](rows, layout, new), new)
        for change in (dict(seconds=105), dict(advance_s=125), dict(retries=1), dict(overlap=0)):
            self.assertIs(mod["select"](rows, layout, dict(new, **change)), rows[1])
        for change in (dict(inputs={}), dict(build={}), dict(products={}), dict(binary="new")):
            with self.assertRaises(AssertionError):
                mod["select"](rows, layout, dict(new, **change))

    def test_reject_bad_evidence(self):
        fn = runpy.run_path(str(HERE / "benchmark/ahead/choose_ahead.py"))["choose"]
        for change in ("hash", "raw", "layout", "memory", "missing"):
            rows = ahead_rows()
            if change == "hash":
                rows[2]["products"]["295"]["tiles"][0] = "d" * 64
            if change == "raw":
                rows[1]["inputs"][1] = "d" * 64
            if change == "layout":
                rows[4]["threads"] = 4
            if change == "memory":
                rows[3]["rss"] = 97
            if change == "missing":
                rows.pop()
            with self.assertRaises(AssertionError):
                fn(rows)


if __name__ == "__main__":
    unittest.main()
