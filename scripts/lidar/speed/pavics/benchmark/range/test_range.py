"""Offline tests for conditional range transfers, backpressure and timing gates."""

import ast
import concurrent.futures
from copy import deepcopy
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest.mock import patch
import urllib.parse
from replay import staged
from range_decision import BLOCKS, COUNTS, METRICS, ORDER, decide, select

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[1]
SOURCES = staged()


def reader():
    tree = ast.parse(SOURCES["production_tiles.py"])
    tree.body = [
        n
        for n in tree.body
        if isinstance(n, ast.FunctionDef) and n.name in ("download_url", "fetch", "transfer", "response_info")
    ]
    ns = dict(
        urllib=urllib,
        subprocess=subprocess,
        time=time,
        re=re,
        shutil=shutil,
        validate_source=lambda _, p, start: p.read_bytes(),
    )
    exec(compile(tree, "production_tiles.py", "exec"), ns)
    return ns


class Recovery(unittest.TestCase):
    def replay(self, fault="", fails=False):
        ns = reader()
        tile = dict(filename="a.laz", sheet="test", laz="https://nrs.objectstore.gov.bc.ca/a.laz")
        prefix, suffix = b"LASF" + b"p" * 496, b"s" * 500
        events, requests = [], []
        ns["event"] = lambda event, **d: events.append((event, d))

        def curl(args, **kwargs):
            target = Path(args[-2])
            hdr = Path(args[args.index("--dump-header") + 1])
            requests.append(args)
            if len(requests) == 1:
                tag = {"weak": 'W/"a"', "missing": "", "control": '"bad tag"'}.get(fault, '"a"')
                target.write_bytes(prefix)
                extra = {
                    "no_length": "",
                    "duplicate": 'Content-Length: 1000\r\nETag: "a"\r\n',
                    "encoded": "Content-Length: 1000\r\nContent-Encoding: gzip\r\n",
                }.get(fault, "Content-Length: 1000\r\n")
                hdr.write_bytes(f"HTTP/1.1 200 OK\r\nETag: {tag}\r\n{extra}\r\n".encode())
                return subprocess.CompletedProcess(args, 56, "200 500", "reset")
            if "--range" in args:
                self.assertEqual(args[args.index("--range") + 1], "500-")
                self.assertIn('If-Match: "a"', args)
                tag = '"b"' if fault == "changed" else '"a"'
                start = 501 if fault == "offset" else 500
                length = 501 if fault == "length" else 500
                code = 412 if fault == "stale" else 200 if fault == "ignored" else 206
                hdr.write_bytes(
                    (
                        f"HTTP/1.1 {code} OK\r\nETag: {tag}\r\nContent-Length: {length}\r\n"
                        f"Content-Range: bytes {start}-999/1000\r\n\r\n"
                    ).encode()
                )
                target.write_bytes(suffix if not fault else b"z" * (499 if fault == "short" else 500))
                return subprocess.CompletedProcess(
                    args, 56 if fault == "reset" else 0, f"{code} {target.stat().st_size}", ""
                )
            if fails:
                raise subprocess.TimeoutExpired(args, 1)
            target.write_bytes(prefix + suffix)
            return subprocess.CompletedProcess(args, 0, "200 1000", "")

        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(subprocess, "run", side_effect=curl),
            patch.object(time, "sleep"),
        ):
            d = Path(tmp)
            (d / "source.laz.part").write_bytes(b"old")
            if fails:
                with self.assertRaises(OSError):
                    ns["fetch"](tile, d)
                self.assertEqual(len(requests), 4)
                self.assertEqual(list(d.iterdir()), [])
                return
            self.assertEqual(ns["fetch"](tile, d), prefix + suffix)
            self.assertEqual({f.name for f in d.iterdir()}, {"source.laz", "download.ok"})
            self.assertEqual(ns["fetch"](tile, d), prefix + suffix)
            self.assertEqual(sum(k == "download_resumed" for k, _ in events), int(not fault))
            self.assertEqual(
                len(requests),
                3 if fault in ("changed", "offset", "ignored", "reset", "short", "stale", "length") else 2,
            )
            if fault:
                self.assertNotIn("--range", requests[-1])

    @unittest.skipUnless(shutil.which("curl"), "requires curl")
    def test_interrupted_body_with_real_curl(self):
        payload = bytes(range(256)) * 2048 + bytes(reversed(range(256))) * 2048
        n = len(payload)
        requests = []

        class TestHandler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_GET(self):
                partial = self.headers.get("Range")
                requests.append((partial, self.headers.get("If-Match")))
                self.send_response(206 if partial else 200)
                if partial:
                    self.send_header("Content-Range", f"bytes {n // 2}-{n - 1}/{n}")
                self.send_header("Content-Length", str(n // 2 if partial else n))
                self.send_header("ETag", '"version-1"')
                self.end_headers()
                self.wfile.write(payload[n // 2 :] if partial else payload[: n // 2])

        with (
            ThreadingHTTPServer(("127.0.0.1", 0), TestHandler) as server,
            tempfile.TemporaryDirectory() as folder,
        ):
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            ns = reader()
            ns["event"] = lambda *args, **kw: None
            try:
                url = f"http://127.0.0.1:{server.server_port}/local"
                with (
                    patch.object(time, "sleep"),
                    patch.dict("os.environ", {"NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}),
                ):
                    path = ns["transfer"]({"sheet": "test"}, Path(folder), url)
                self.assertEqual(path.read_bytes(), payload)
                self.assertEqual(requests, [(None, None), (f"bytes={n // 2}-", '"version-1"')])
            finally:
                server.shutdown()
                thread.join(timeout=2)

    def test_joins_only_an_exact_suffix(self):
        self.replay()

    def test_no_mix_or_stale_body(self):
        for fault in (
            "weak",
            "missing",
            "control",
            "no_length",
            "duplicate",
            "encoded",
            "changed",
            "offset",
            "ignored",
            "reset",
            "short",
            "stale",
            "length",
        ):
            with self.subTest(fault=fault):
                self.replay(fault)

    def test_failure_leaves_no_marker_or_partial(self):
        self.replay("stale", True)


def rows():
    out = []
    for i, block in enumerate(BLOCKS):
        for mode in ORDER[i]:
            n = sum(COUNTS[k] for k in block)
            b = mode in ("eight", "two")
            a = mode in ("adaptive", "two", "recover")
            partial = mode == "recover"
            r = dict.fromkeys(METRICS, 0)
            r.update(
                block=i,
                mode=mode,
                seconds=95 if a else 100,
                tiles_s=89 if a else 92,
                downloads_s=65 if a else 75,
                peak_io=7 if mode == "adaptive" else 6,
                peak=10,
                rss=45,
                saved=n * 500 if partial else 0,
                wire_bytes=0 if b else n * (500 if partial else 1000),
                injected=n if partial else 0,
                resumed=n if partial else 0,
                read_s=80 if a else 90,
                decompress_s=50 if a else 55,
                ground_s=22,
                build={"rs_tile": "z"},
                count=n,
                batch=2_000_000 if mode == "two" else 8_000_000,
                inputs={f"{i}/{k}": dict(bytes=1000, returns=120_000_000, sha256="a" * 64) for k in range(n)},
                products={
                    str(k): dict(chm="b" * 64, tiles={str(x): "c" * 64 for x in range(COUNTS[k])})
                    for k in block
                },
            )
            out.append(r)
    return out


class Gates(unittest.TestCase):
    def test_s3_pairs(self):
        report = json.loads((HERE / "s3-results.json").read_bytes())
        self.assertEqual(hashlib.sha256((HERE / "s3_trial.py").read_bytes()).hexdigest(), report["source"])
        modes = ["https", "s3", "split"]
        samples = report["samples"]
        self.assertEqual([row["mode"] for row in samples], modes + modes[::-1])
        for j in (0, 1):
            block = [r for r in samples if r["block"] == j]
            self.assertEqual(len(block), 3)
            self.assertEqual(len({r["bytes"] for r in block}), 1)
            self.assertTrue(all(r["files"] == 12 and r["seconds"] > 0 and r["bytes"] > 0 for r in block))

    def test_measured_selection(self):
        report = json.loads((HERE / "range-results.json").read_bytes())
        for path, sha in report["sources"].items():
            folder = BASE / "release" if path == "checkpoint.py" else HERE
            self.assertEqual(hashlib.sha256((folder / path).read_bytes()).hexdigest(), sha)
        samples = report["samples"]
        self.assertEqual(
            [(r["block"], r["mode"]) for r in samples], [(j, m) for j, seq in enumerate(ORDER) for m in seq]
        )
        self.assertEqual(report["files"], 100)
        self.assertGreater(report["min_returns"], 100_000_000)
        self.assertEqual(select(samples), report["selected"])

    def test_measured_reader_is_deployed_with_selected_batch(self):
        trial = json.loads((HERE / "range-results.json").read_bytes())
        policy = trial["selected"]
        self.assertTrue(policy["resume"])
        self.assertFalse(policy["adaptive"])
        self.assertEqual(policy["batch"], 2_000_000)
        # No changes to the measured retry or engine paths during activation.
        expected = SOURCES["production_tiles.py"].replace(
            b"READ_BATCH_POINTS = 8000000", f"READ_BATCH_POINTS = {policy['batch']}".encode()
        )
        self.assertEqual((BASE / "app/production_tiles.py").read_bytes(), expected)
        self.assertNotIn(b"ADAPTIVE", (BASE / "app/shared_workers.py").read_bytes())

    def test_independent_timing_gates(self):
        records = rows()
        selection = decide(records)
        self.assertTrue(selection["adaptive"] and selection["resume"])
        self.assertEqual(selection["batch"], 2_000_000)
        records[1]["retries"] = 1
        records[2]["resumed"] -= 6
        records[4]["decompress_s"] = 75
        selection = decide(records)
        self.assertFalse(selection["adaptive"] or selection["resume"])
        self.assertEqual(selection["batch"], 8_000_000)

    def test_bad_results_cannot_pass(self):
        base = rows()
        for fault in ("input", "tile", "chm", "memory", "build", "time", "order", "count", "batch"):
            with self.subTest(fault=fault), self.assertRaises(AssertionError):
                data = deepcopy(base)
                r = data[2]
                if fault == "input":
                    r["inputs"]["0/1"]["sha256"] = "z" * 64
                if fault == "tile":
                    r["products"]["295"]["tiles"]["1"] = "d" * 64
                if fault == "chm":
                    r["products"]["320"]["chm"] = "d" * 64
                if fault == "memory":
                    r["rss"] = 96
                if fault == "time":
                    r["seconds"] = float("nan")
                if fault == "order":
                    data.reverse()
                if fault == "build":
                    r["build"] = {}
                if fault == "count":
                    data.pop()
                if fault == "batch":
                    r["batch"] = 4_000_000
                decide(data)


class Capacity(unittest.TestCase):
    def test_adaptive_extra_slot(self):
        stub = types.ModuleType("checked_mosaic")
        stub.cf, stub.time, stub.threading = concurrent.futures, time, threading
        stub.RAM_BUDGET = 0
        modules = {
            "checked_mosaic": stub,
            "return_store": types.SimpleNamespace(ReturnStore=lambda _: types.SimpleNamespace(reserved=0)),
        }
        with patch.dict(sys.modules, modules):
            ns = {}
            exec(compile(SOURCES["shared_workers.py"], "shared_workers.py", "exec"), ns)
            capacity = ns["Capacity"]
            with patch.dict(capacity.__init__.__globals__, ADAPTIVE=True):
                c = capacity(list(range(10)))
                self.addCleanup(c.close)
                gate = threading.Event()
                self.addCleanup(gate.set)
                jobs = [c.submit(1, gate.wait, 5, network=True) for _ in range(6)]
                self.assertTrue(all(jobs))

                def tick(i, cpu=50):
                    with patch.object(time, "monotonic", return_value=i):
                        c.adjust(cpu, 256, 5, 1e12)

                tick(0)
                tick(9)
                self.assertEqual(c.transfer_limit, 6)
                c.buffered[1] = 2
                tick(10)
                c.buffered[1] = 0
                tick(12)
                tick(21)
                self.assertEqual(c.transfer_limit, 6)
                tick(22)
                self.assertEqual(c.transfer_limit, 7)
                self.assertIsNotNone(c.submit(1, gate.wait, 5, network=True))
                self.assertIsNone(c.submit(1, gate.wait, 5, network=True))
                tick(24, 90)
                self.assertEqual(c.transfer_limit, 6)
                tick(25, 97)
                self.assertTrue(c.hold)
                gate.set()
                self.assertTrue(all(f.result() for f in jobs))


if __name__ == "__main__":
    unittest.main()
