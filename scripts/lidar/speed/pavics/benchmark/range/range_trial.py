"""Compare real downloads, matched partial transfers and cached Rust stages under the queue lock."""

from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import ExitStack
import importlib.util
import os
from pathlib import Path
import shutil
from statistics import mean
import subprocess
import sys
from tempfile import TemporaryDirectory
import threading
import time
from types import SimpleNamespace
from unittest.mock import patch

from checkpoint import backup, digest, get, guard, now, release, root, store
from range_decision import BLOCKS, COUNTS, ORDER, decide

from range_checkpoint import baseline, previous

sys.path.insert(0, str(release / "app"))
import parallel as q
import shared_workers as sw
import production_tiles as pt

spec = importlib.util.spec_from_file_location("old_tiles", baseline / "app/production_tiles.py")
old = importlib.util.module_from_spec(spec)
spec.loader.exec_module(old)
clock = time.monotonic


def refs():
    assert Path.cwd() == root and digest(root / "engine.json") == previous
    pinned = get(root / "engine.json")
    assert q.APP == release / "app" and q.B == release / "rust/rs_tile" and not q.match
    assert (q.WORKERS, q.THREADS, sw.TRANSFERS) == (10, 4, 6)
    assert q.job.check_format(q.fmt) == pinned["format"]
    assert q.release_hashes() == {
        **pinned["sha256"],
        **{n: digest(release / "app" / n) for n in ("production_tiles.py", "shared_workers.py")},
    }
    assert digest(Path(old.__file__)) == pinned["sha256"]["production_tiles.py"]
    assert not os.getenv("READ_BATCH_POINTS") and shutil.disk_usage(root).free > 500e9
    catalog = {}
    for i, count in COUNTS.items():
        d = pt.dest(i)
        run = get(d / "run.json")
        assert run["state"] == "complete" and digest(d / "chm.tif") == run["sha256"]
        by = pt.metadata(pt.plan(i)["tiles"])
        assert len(by) == count
        for k, tile in by.items():
            r = get(pt.receipt(d, k))
            assert pt.valid(d, k, tile) and r["source"] == "rs_tile" and not r["scratch_zone_tag"]
            assert r["returns"] > 100_000_000 and r["file"] == tile["filename"]
            assert k not in catalog
            catalog[k] = dict(file=r["file"], returns=r["returns"], bytes=r["download_bytes"])
    assert len(catalog) == len(set(t["file"] for t in catalog.values())) == 100
    print(
        now(),
        "verified references",
        len(catalog),
        sum(t["bytes"] for t in catalog.values()),
        sum(t["returns"] for t in catalog.values()),
        flush=True,
    )
    return catalog


def intact():
    assert (root / "PAUSE").read_text() == release.name
    assert get(root / "summary.json")["phase"] == "paused"
    assert digest(root / "engine.json") == previous


def stage_partial(path, target):
    remaining = path.stat().st_size // 2
    with path.open("rb") as src, target.open("xb") as out:
        while remaining:
            chunk = src.read(min(remaining, 4 * 1024**2))
            assert chunk
            out.write(chunk)
            remaining -= len(chunk)


def compare(j, mode, shapes, catalog, build, source):
    ids = BLOCKS[j]
    cached = mode in ("eight", "two")
    recovering = mode == "recover"
    batch = 2_000_000 if mode == "two" else 8_000_000
    names = {t["sheet"] for i in ids for t in pt.plan(i)["tiles"]}
    assert len(names) == sum(COUNTS[i] for i in ids)
    measured, ends, downloaded, events, wire, injected = [], {}, {}, [], [], set()
    rss, cpus = [], []
    mutex = threading.Lock()
    start = None

    def event(kind, **details):
        with mutex:
            events.append((kind, details))
        if kind != "download_retry" or not recovering:
            print(now(), mode, kind, details.get("limit"), details.get("saved"), flush=True)

    def log(i, *args):
        if args and args[0] == "tile" and args[-3] == args[-1]:
            ends[i] = clock()
            print(now(), mode, i, "tiles", args[-1], flush=True)

    def receive(args, **kwargs):
        if args[0] != "curl":
            return subprocess.run(args, **kwargs)
        assert not cached
        dest = Path(args[-2])
        k = dest.parent.name
        assert k in names
        if recovering and k not in injected:
            # Reproduce curl 56 with half of the previously verified body.
            # Only the failure is synthetic. Every suffix is fetched from LidarBC.
            injected.add(k)
            (staged / k).replace(dest)
            shutil.copyfile(source / (k + ".hdr"), Path(args[args.index("--dump-header") + 1]))
            return subprocess.CompletedProcess(args, 56, f"200 {dest.stat().st_size}", "test reset")
        if mode in ("six", "adaptive"):
            args = [args[0], "--dump-header", observed / (k + ".hdr"), *args[1:]]
        result = subprocess.run(args, **kwargs)
        if dest.exists():
            wire.append(dest.stat().st_size)
        return result

    def fetch(t, folder):
        k = t["sheet"]
        path = folder / "source.laz"
        if cached:
            os.link(source / k, path)
            details = pt.validate_source(t, path, time.time())
            (folder / "download.ok").write_text(t["filename"])
        else:
            details = (pt.fetch if recovering else old.fetch)(t, folder)
            os.link(path, observed / k)
        assert details["download_bytes"] == catalog[k]["bytes"] and not details["scratch_zone_tag"]
        downloaded[k] = clock()
        return details

    def engine(*args, **kwargs):
        v = original(*args, **kwargs)
        measured.append((v["timings_s"], v.get("triangulate_cpu_s", 0), v.get("heights_cpu_s", 0)))
        return v

    def process(i):
        result, out, _ = q.area(i, shapes, cap, build)
        assert out == tmp / "products" / str(i) and result["state"] == "complete"
        return result

    original = pt.engine
    with TemporaryDirectory(dir=release) as folder, ExitStack() as stack:
        tmp = Path(folder)
        observed, staged = tmp / "observed", tmp / "partial"
        observed.mkdir()
        if recovering:
            staged.mkdir()
            for k in sorted(names):
                stage_partial(source / k, staged / k)
        proxy = SimpleNamespace(
            run=receive,
            TimeoutExpired=subprocess.TimeoutExpired,
            CompletedProcess=subprocess.CompletedProcess,
        )
        for module, key, value in [
            (q, "dest", lambda i: tmp / "products" / str(i)),
            (q, "workroot", tmp / "scratch"),
            (sw, "fetch", fetch),
            (sw, "ADAPTIVE", mode == "adaptive"),
            (sw, "log", log),
            (pt, "READ_BATCH_POINTS", batch),
            (pt, "engine", engine),
            *((mod, "event", event) for mod in (sw, old, pt)),
            (pt, "subprocess", proxy),
            (old, "subprocess", proxy),
        ]:
            stack.enter_context(patch.object(module, key, value))
        intact()
        assert shutil.disk_usage(root).free > 500e9
        slots = q.cpus()
        assert len(slots) == 10 and len(set(",".join(slots).split(","))) == 40
        cap = sw.Capacity(slots)
        cap.sample()
        print(now(), "START", j, mode, "batch", batch, "tiles", len(names), flush=True)
        try:
            with ThreadPoolExecutor(2) as pool:
                start = clock()
                jobs = {i: pool.submit(process, i) for i in ids}
                while True:
                    pending = wait(jobs.values(), timeout=2).not_done
                    cap.sample()
                    view = cap.view()
                    rss.append(view["rss_GiB"])
                    cpus.append(view["cpu"])
                    intact()
                    assert not cap.fault and clock() - start < 7200
                    if len(cpus) % 30 == 0:
                        print(
                            now(),
                            j,
                            mode,
                            "inputs",
                            len(downloaded),
                            "of",
                            len(names),
                            "workers",
                            view["active"],
                            "io",
                            view["fetching"],
                            "peak",
                            cap.peak_io,
                            "cpu",
                            view["cpu"],
                            "rss",
                            view["rss_GiB"],
                            flush=True,
                        )
                    if not pending:
                        break
                seconds = clock() - start
                results = {i: f.result() for i, f in jobs.items()}
        finally:
            cap.close()
        assert not cap.fault and not cap.returns.files and set(ends) == set(ids)
        assert set(downloaded) == names and len(measured) == 2 * len(names)
        assert not list(tmp.rglob("*.laz*")) and not list(tmp.rglob("range.tmp"))
        products, inputs = {}, {}
        for i, result in results.items():
            ref, out = pt.dest(i), q.dest(i)
            run = get(ref / "run.json")
            assert result["sha256"] == run["sha256"] == digest(out / "chm.tif")
            assert list(result["verification"]["shape"]) == run["verification"]["shape"]
            for key, value in run["verification"].items():
                if key not in ("seconds", "shape"):
                    assert result["verification"][key] == value
            tiles = {}
            for k, t in pt.metadata(pt.plan(i)["tiles"]).items():
                before, after = (get(pt.receipt(d, k)) for d in (ref, out))
                assert pt.valid(out, k, t) and after["engine_release"] == release.name
                for field in (
                    "sha256",
                    "cells",
                    "signature",
                    "returns",
                    "neighbour_returns",
                    "download_bytes",
                ):
                    assert before[field] == after[field], (i, k, field)
                tiles[k] = after["sha256"]
            products[str(i)] = dict(tiles=tiles, chm=run["sha256"])
        if not cached:
            for k in sorted(names):
                path = observed / k
                record = dict(**catalog[k], sha256=digest(path))
                assert path.stat().st_nlink == 1 and path.stat().st_size == record["bytes"]
                if not recovering:
                    info = pt.response_info(observed / (k + ".hdr"))
                    assert info and info[1:] == (record["bytes"], [])
                    if not (source / k).exists():
                        os.link(path, source / k)
                        shutil.copyfile(observed / (k + ".hdr"), source / (k + ".hdr"))
                    else:
                        assert info == pt.response_info(source / (k + ".hdr"))
                inputs[k] = record
        else:
            inputs = get(release / f"{j}-six.json")["inputs"]
    assert sum("decompress_s" in t for t, _, _ in measured) == len(names)
    assert sum("ground_and_heights_wall_s" in t for t, _, _ in measured) == len(names)
    resumed = [data["saved"] for kind, data in events if kind == "download_resumed"]

    def total(key):
        return round(sum(t.get(key, 0) for t, _, _ in measured), 3)

    return dict(
        block=j,
        mode=mode,
        batch=batch,
        build=build,
        products=products,
        inputs=inputs,
        seconds=round(seconds, 3),
        tiles_s=round(max(ends.values()) - start, 3),
        downloads_s=round(max(downloaded.values()) - start, 3),
        count=len(names),
        rss=max(rss),
        cpu=round(mean(cpus), 2),
        peak=cap.peak,
        peak_io=cap.peak_io,
        wire_bytes=sum(wire),
        injected=len(injected),
        resumed=len(resumed),
        saved=sum(resumed),
        retries=sum(kind == "download_retry" for kind, _ in events) - len(injected),
        read_s=round(sum(t["total_s"] for t, _, _ in measured if "decompress_s" in t), 3),
        decompress_s=total("decompress_s"),
        parse_s=total("parse_s"),
        ground_s=total("ground_and_heights_wall_s"),
        load_s=total("load_returns_s"),
        bucket_s=total("bucket_s"),
        triangulate_cpu_s=round(sum(x for _, x, _ in measured), 3),
        heights_cpu_s=round(sum(x for _, _, x in measured), 3),
    )


def run():
    catalog = refs()
    cp = get(release / "checkpoint.json")
    assert len(cp["partial"]["568"]) >= 7
    for name, h in cp["before"].items():
        assert digest(backup / name) == digest(root / name) == h
    shapes = q.polygons()
    build = q.release_hashes()
    rows = []
    for j, sequence in enumerate(ORDER):
        source = release / f"cache-{j}"
        source.mkdir(exist_ok=True)
        for mode in sequence:
            path = release / f"{j}-{mode}.json"
            if not path.exists():
                row = compare(j, mode, shapes, catalog, build, source)
                if rows and rows[-1]["block"] == j:
                    for key in ("inputs", "products"):
                        assert row[key] == rows[-1][key], key
                store(path, row)
                print(
                    now(),
                    "MATCHED",
                    j,
                    mode,
                    row["seconds"],
                    row["downloads_s"],
                    "retries",
                    row["retries"],
                    "resumed",
                    row["resumed"],
                    "peak",
                    row["peak_io"],
                    flush=True,
                )
            row = get(path)
            assert row["build"] == build
            rows.append(row)
        for k, t in rows[-1]["inputs"].items():
            path = source / k
            if path.exists():
                assert path.stat().st_nlink == 1 and digest(path) == t["sha256"]
                path.unlink()
            (source / (k + ".hdr")).unlink(missing_ok=True)
        source.rmdir()
    intact()
    assert q.release_hashes() == build
    choice = decide(rows)
    store(release / "decision.json", choice)
    print(now(), "FINISHED", choice, flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    if sys.argv[1:] == ["--check"]:
        refs()
    elif sys.argv[1:] == ["--run"]:
        with (root / "queue.lock").open("a") as lock:
            guard(lock, baseline=baseline)
            run()
    else:
        raise SystemExit("Pass --check or --run")
