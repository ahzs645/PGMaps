"""Isolated cold and warm replays using the production scheduler and exact reference GeoTIFFs."""

from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os
import shutil
import sys
import threading
import time

from checkpoint import digest, guard, get, store, now, release, root
from choose_ahead import choose

prior = root / "releases/links-pgsyryan"
previous = "3e44eb2a6fca650b5fff8d1b3c3e6a3e5f1441e26b11448533309c600da92963"
sys.path.insert(0, str(release / "app"))
import parallel as q
import production_tiles as pt
import shared_workers as sw


def preflight():
    assert __debug__ and Path.cwd() == root
    assert digest(root / "engine.json") == previous
    base = get(root / "engine.json")
    assert digest(release / "pinned") == base["sha256"]["rs_tile"]
    assert q.B == pt.B == release / "rust/rs_tile" and digest(q.B) != digest(release / "pinned")
    assert sw.fetch is pt.fetch and q.job.check_format(q.fmt) == base["format"]
    assert (sw.WINDOW, sw.LEAD_SECONDS, sw.MOSAIC_DECODES, sw.TRANSFERS) == (24, 240, 2, 6)
    assert pt.CACHE_UTM and pt.DIRECT_RETURNS and not pt.RAM_BUDGET
    build = q.release_hashes()
    assert set(build) == set(base["sha256"])
    for name, h in build.items():
        if name not in ("parallel.py", "production_tiles.py", "shared_workers.py", "rs_tile"):
            assert h == base["sha256"][name]
    return build


def trial(label, shapes, cache, build, settings=None):
    cold = label in ("normal", "ahead", "confirm")
    ids = (295, 320) if cold else (295,)
    settings = settings or {}
    new = label in ("optimized", "twelve")
    layout = settings.get("layout", label == "twelve")
    cores = 3 if layout else 4
    workers = 12 if layout else 10
    reader = settings.get("reader", new)
    terrain = settings.get("terrain", new)
    binary = release / "rust/rs_tile" if reader or terrain else release / "pinned"
    pipeline = settings.get("pipeline", label == "ahead")
    lead_seconds = settings.get("lead_seconds", 240) if pipeline else 0
    refs = {}
    for i in ids:
        d = pt.dest(i)
        job = get(d / "run.json")
        assert job["state"] == "complete" and job["sha256"] == digest(d / "chm.tif")
        by = pt.metadata(pt.plan(i)["tiles"])
        assert len(by) == (33 if i == 295 else 13)
        for k, t in by.items():
            row = get(pt.receipt(d, k))
            assert pt.valid(d, k, t) and row["returns"] > 100_000_000 and row["source"] == "rs_tile"
            assert t["filename"] not in refs and not row["scratch_zone_tag"]
            refs[t["filename"]] = row
    clock = time.monotonic
    stats = dict(overlap=0, window=0, rss=0, advance_s=0, retries=0)
    last_tiles, inputs, markers = {}, {}, {}
    mutex = threading.Lock()

    def note(event, **kw):
        if event == "download_retry":
            stats["retries"] += 1
        print(now(), event, kw, flush=True)

    def fetch(t, local):
        src = local / "source.laz"
        key = t["filename"]
        archive = cache / t["sheet"]
        if not cold:
            os.link(archive, src)
            (local / "download.ok").write_text(key)
        result = pt.fetch(t, local)
        assert result["download_bytes"] == refs[key]["download_bytes"] and not result["scratch_zone_tag"]
        if cold:
            # Keep one temporary link to each OA 295 input for the worker comparison.
            if label == "normal" and local.parent.name == "295":
                os.link(src, archive)
            with mutex:
                assert key not in inputs
                inputs[key] = hashers.submit(hash_stream, src.open("rb"))
                if len(inputs) % 10 == 0:
                    print(now(), label, "downloaded", len(inputs), flush=True)
        return result

    def hash_stream(f):
        import hashlib

        with f:
            return hashlib.file_digest(f, "sha256").hexdigest()

    def run(i):
        result, folder, _ = q.area(i, shapes, cap, build)
        assert folder == tmp / "products" / str(i) and result["state"] == "complete"
        return result

    def track(i, *args):
        if args and args[0] == "tile":
            if args[-3] == args[-1]:
                last_tiles[i] = clock()
            if args[-3] % 5 == 0 or args[-3] == args[-1]:
                print(now(), label, i, *args, flush=True)

    def observe(i, **kwargs):
        if i == 295 and kwargs.get("phase") == "mosaic and readback":
            markers.setdefault("mosaic", clock())
        put(i, **kwargs)

    def submit(i, fn, *args, **kwargs):
        with cap.lock:
            lead = cap.leader(i)
            task = dispatch(i, fn, *args, **kwargs)
            if task is not None and lead:
                if kwargs.get("network"):
                    markers.setdefault("prefetch", clock())
                if kwargs.get("decoding"):
                    assert lead["phase"] == "mosaic and readback"
                    stats["overlap"] += 1
            return task

    with TemporaryDirectory(dir=release) as space, ExitStack() as stack:
        tmp = Path(space)
        for module, name, value in [
            (q, "dest", lambda i: tmp / "products" / str(i)),
            (q, "workroot", tmp / "scratch"),
            (q, "WORKERS", workers),
            (q, "THREADS", cores),
            (sw, "SMALL", 32),
            (sw, "WINDOW", 24 if pipeline else 12),
            (sw, "LEAD_SECONDS", lead_seconds),
            (sw, "MOSAIC_DECODES", 2 if pipeline else 0),
            (sw, "fetch", fetch),
            (sw, "log", track),
            (pt, "event", note),
            (sw, "event", note),
            (pt, "B", binary),
            (pt, "FUSE_LAZ", reader),
            (pt, "SKIP_UNUSED_EDGES", terrain),
        ]:
            stack.enter_context(patch.object(module, name, value))
        groups = q.cpus()
        assert len(groups) == workers and len({x for g in groups for x in g.split(",")}) == workers * cores
        cap = sw.Capacity(groups)
        put, dispatch = cap.put, cap.submit
        cap.put, cap.submit = observe, submit
        cap.sample()
        print(now(), "START", label, groups, flush=True)
        with ThreadPoolExecutor(2) as hashers, ThreadPoolExecutor(2) as areas:
            start = clock()
            jobs = {}
            try:
                while len(jobs) < len(ids) or any(not j.done() for j in jobs.values()):
                    assert not cap.fault and (root / "PAUSE").read_text() == release.name
                    assert clock() - start < 7200
                    running = {i for i, j in jobs.items() if not j.done()}
                    for i, j in jobs.items():
                        if j.done() and i in cap.views:
                            j.result()
                            cap.forget(i)
                    if len(jobs) < len(ids) and not cap.hold and cap.allow_next(running, True):
                        i = ids[len(jobs)]
                        cap.put(i, total=q.specs[i]["tiles"], made=0, phase="checking")
                        jobs[i] = areas.submit(run, i)
                        print(now(), label, "admit", i, flush=True)
                    if running or jobs:
                        pending = [j for j in jobs.values() if not j.done()]
                        if pending:
                            wait(pending, timeout=2)
                    else:
                        time.sleep(2)
                    cap.sample()
                    stats["rss"] = max(stats["rss"], cap.view()["rss_GiB"])
                    stats["window"] = cap.peak_window
                seconds = clock() - start
                results = {i: j.result() for i, j in jobs.items()}
            finally:
                cap.close()
        assert not cap.fault and not cap.returns.files and not list(tmp.rglob("*.laz*"))
        assert len(last_tiles) == len(ids)
        products, timings = {}, {}
        for i, j in results.items():
            d = q.dest(i)
            job = get(pt.dest(i) / "run.json")
            assert j["sha256"] == job["sha256"] == digest(d / "chm.tif")
            assert list(j["verification"]["shape"]) == job["verification"]["shape"]
            for k, v in job["verification"].items():
                if k not in ("shape", "seconds"):
                    assert j["verification"][k] == v
            tiles = {}
            for k, t in pt.metadata(pt.plan(i)["tiles"]).items():
                r = get(pt.receipt(d, k))
                ref = refs[t["filename"]]
                assert pt.valid(d, k, t) and r["engine_release"] == release.name
                for key in ("sha256", "cells", "returns", "neighbour_returns", "signature"):
                    assert r[key] == ref[key], (i, k, key)
                tiles[k] = r["sha256"]
                timings[t["filename"]] = [r["read_s"], r["products_s"]]
            products[str(i)] = dict(tiles=tiles, chm=j["sha256"])
        if cold:
            stats["advance_s"] = round(
                markers.get("mosaic", 0) - markers.get("prefetch", markers["mosaic"]), 3
            )
            assert set(inputs) == set(refs)
        row = dict(
            label=label,
            groups=workers,
            threads=cores,
            seconds=round(seconds, 3),
            tiles_s=round(max(last_tiles.values()) - start, 3),
            **stats,
            peak=cap.peak,
            io=cap.peak_io,
            build=build,
            products=products,
            timings=timings,
            inputs={k: v.result() for k, v in inputs.items()},
            binary=digest(binary),
            reader=reader,
            terrain=terrain,
            pipeline=pipeline,
            lead_seconds=lead_seconds,
        )
        print(
            now(), "MATCHED", label, row["seconds"], row["tiles_s"], cap.peak, cap.peak_io, stats, flush=True
        )
        return row


def main():
    build = preflight()
    shapes = q.polygons()
    cache = release / "cache"
    cache.mkdir(exist_ok=True)
    rows = []
    for label in ("normal", "ahead", "control", "optimized", "twelve"):
        assert shutil.disk_usage(root).free > 500e9
        path = release / (label + ".json")
        if not path.exists():
            if label == "normal":
                assert not list(cache.iterdir())
            if label == "control":
                inputs = rows[0]["inputs"]
                for k, t in pt.metadata(pt.plan(295)["tiles"]).items():
                    assert digest(cache / k) == inputs[t["filename"]]
            store(path, trial(label, shapes, cache, build))
        row = get(path)
        assert row["build"] == build and row["label"] == label
        assert len(list(cache.iterdir())) == 33
        rows.append(row)
    selected = choose(rows)
    for k, t in pt.metadata(pt.plan(295)["tiles"]).items():
        assert digest(cache / k) == rows[0]["inputs"][t["filename"]]
    for k in pt.metadata(pt.plan(295)["tiles"]):
        (cache / k).unlink()
    cache.rmdir()
    store(release / "choices.json", selected)
    print(now(), "CHOICES", selected, flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    if sys.argv[1:] == ["--preflight"]:
        print(preflight()["rs_tile"])
    else:
        deadline = time.monotonic() + 7200
        while get(root / "summary.json")["phase"] != "paused":
            assert (root / "PAUSE").read_text() == release.name and time.monotonic() < deadline
            time.sleep(5)
        with (root / "queue.lock").open("a") as lock:
            guard(lock, baseline=prior)
            main()
