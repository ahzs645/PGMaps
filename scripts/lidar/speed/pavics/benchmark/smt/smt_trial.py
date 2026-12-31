"""Run under the checkpoint lock. No production tile writes or network transfers."""

from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import ExitStack
from pathlib import Path
from statistics import mean
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os
import shutil
import time

import psutil

from checkpoint import backup, digest, get, guard, now, release, root, store
from cache_smt import baseline, cache, discard, previous, pt, q, references, sw
from smt_decision import BLOCKS, ORDER, choose, placement, quiet


def capacity(threads):
    topology = {}
    for cpu in sorted(os.sched_getaffinity(0)):
        base = Path(f"/sys/devices/system/cpu/cpu{cpu}/topology")
        key = tuple((base / n).read_text().strip() for n in ("physical_package_id", "core_id"))
        topology.setdefault(key, []).append(cpu)
    usage = psutil.cpu_percent(interval=1, percpu=True)
    groups = placement(topology, usage, threads)
    physical = {cpu: key for key, ids in topology.items() for cpu in ids}
    counts = Counter(physical[int(c)] for group in groups for c in group.split(","))
    assert len(counts) == 40 and sum(v == 2 for v in counts.values()) == threads - 40
    return groups


def check_paused():
    assert (root / "PAUSE").read_text() == release.name
    assert get(root / "summary.json")["phase"] == "paused" and digest(root / "engine.json") == previous


def wait_for_quiet():
    duty = deque(maxlen=6)
    deadline = time.monotonic() + 1800
    while time.monotonic() < deadline:
        check_paused()
        duty.append(psutil.cpu_percent(interval=5))
        if len(duty) == 6:
            if (
                quiet(duty)
                and psutil.virtual_memory().available > 128 * 2**30
                and shutil.disk_usage(root).free > 500e9
            ):
                return list(duty)
            print(now(), "waiting for quiet", round(mean(duty), 1), max(duty), flush=True)
    raise TimeoutError("No sustained quiet period in 30 minutes")


def observe(proc, groups):
    # Count only Rust processes bound to a four-CPU group. Do not infer
    # achieved parallelism from a configured executor capacity.
    seen = set()
    for child in proc.children():
        try:
            if child.name() != "rs_tile":
                continue
            affinity = tuple(sorted(child.cpu_affinity()))
            if child.num_threads() >= 4 and affinity in groups:
                seen.add(affinity)
        except psutil.NoSuchProcess:
            pass
    return len(seen)


def run(index, threads, shapes, refs, build):
    idle = wait_for_quiet()
    groups = capacity(threads)
    affinity = {tuple(sorted(int(n) for n in g.split(","))) for g in groups}
    ids = BLOCKS[index]
    proc = psutil.Process()
    ends, sampled, limits, rss, active, holds = {}, [], [], [], [], []
    clock = time.monotonic
    used = set()

    def fetch(t, local):
        name = t["filename"]
        info = refs[name][1]
        src = local / "source.laz"
        os.link(cache / info["sha256"] / "source.laz", src)
        details = pt.validate_source(t, src, time.time())
        assert details["download_bytes"] == info["bytes"] and not details["scratch_zone_tag"]
        (local / "download.ok").write_text(name)
        with cap.lock:
            assert name not in used
            used.add(name)
        return details

    def track(i, *args):
        if args and args[0] == "tile":
            if args[-3] == args[-1]:
                ends[i] = clock()
            if args[-3] % 10 == 0 or i in ends:
                print(now(), index, threads, i, *args, flush=True)

    def process(i):
        result, directory, _ = q.area(i, shapes, cap, build)
        assert directory == tmp / "products" / str(i) and result["state"] == "complete"
        return result

    def event(kind, **details):
        assert kind != "download_retry"
        print(now(), kind, details.get("limit"), details.get("cpu"), flush=True)

    with TemporaryDirectory(dir=release) as folder, ExitStack() as stack:
        tmp = Path(folder)
        for module, key, value in [
            (q, "dest", lambda i: tmp / "products" / str(i)),
            (q, "workroot", tmp / "scratch"),
            (sw, "fetch", fetch),
            (sw, "log", track),
            (sw, "event", event),
            (pt, "event", event),
        ]:
            stack.enter_context(patch.object(module, key, value))
        cap = sw.Capacity(groups)
        cap.sample()
        print(now(), "START", index, threads, "background", idle, "groups", groups, flush=True)
        with ThreadPoolExecutor(2) as pool:
            start = clock()
            try:
                jobs = {i: pool.submit(process, i) for i in ids}
                while True:
                    pending = wait(jobs.values(), timeout=2).not_done
                    cap.sample()
                    v = cap.view()
                    sampled.append(v["cpu"])
                    rss.append(v["rss_GiB"])
                    limits.append(v["limit"])
                    holds.append(v["held"])
                    active.append(observe(proc, affinity))
                    if len(sampled) % 30 == 0:
                        print(
                            now(),
                            "sample",
                            index,
                            threads,
                            "CPU",
                            v["cpu"],
                            "workers",
                            v["active"],
                            "Rust peak",
                            max(active),
                            "limit",
                            v["limit"],
                            "GiB",
                            v["rss_GiB"],
                            flush=True,
                        )
                    assert not cap.fault and clock() - start < 7200
                    check_paused()
                    if not pending:
                        break
                seconds = clock() - start
                results = {i: f.result() for i, f in jobs.items()}
            finally:
                cap.close()
        assert not cap.returns.files and not cap.fault and set(ends) == set(ids)
        assert not list(tmp.rglob("*.laz*")) and cap.peak_io <= 6
        products, expected = {}, set()
        for i, result in results.items():
            original, out = pt.dest(i), q.dest(i)
            ref = get(original / "run.json")
            assert result["sha256"] == ref["sha256"] == digest(out / "chm.tif")
            assert list(result["verification"]["shape"]) == ref["verification"]["shape"]
            for name, value in ref["verification"].items():
                if name not in ("seconds", "shape"):
                    assert result["verification"][name] == value
            tiles = {}
            for k, t in pt.metadata(pt.plan(i)["tiles"]).items():
                expected.add(t["filename"])
                old, new = (get(pt.receipt(d, k)) for d in (original, out))
                assert pt.valid(out, k, t) and new["engine_release"] == baseline.name
                for key in ("sha256", "signature", "cells", "returns", "neighbour_returns", "download_bytes"):
                    assert new[key] == old[key], (i, k, key)
                tiles[k] = new["sha256"]
            products[str(i)] = dict(tiles=tiles, chm=ref["sha256"])
        assert used == expected
    row = dict(
        block=index,
        threads=threads,
        groups=groups,
        cores=40,
        quiet=idle,
        seconds=round(seconds, 3),
        tiles_s=round(max(ends.values()) - start, 3),
        peak=cap.peak,
        rust_peak=max(active),
        full_samples=active.count(len(groups)),
        samples=len(active),
        rss=max(rss),
        mean_cpu=round(mean(sampled), 2),
        max_cpu=max(sampled),
        min_workers=min(limits),
        throttled_samples=sum(k < len(groups) for k in limits),
        holds=sum(holds),
        products=products,
        inputs=digest(release / "inputs.json"),
        build=build,
    )
    print(
        now(),
        "MATCHED",
        {k: v for k, v in row.items() if k not in ("products", "build", "groups", "inputs")},
        flush=True,
    )
    return row


def main():
    refs = references()
    assert get(release / "inputs.json") == {name: r for name, (_, r) in refs.items()}
    cp = get(release / "checkpoint.json")
    for name, h in cp["before"].items():
        assert digest(backup / name) == h == digest(root / name)
    shapes = q.polygons()
    build = q.release_hashes()
    rows = []
    for j, seq in enumerate(ORDER):
        for n in seq:
            path = release / f"block-{j}-{n}.json"
            if not path.exists():
                store(path, run(j, n, shapes, refs, build))
            row = get(path)
            assert row["build"] == build and row["inputs"] == digest(release / "inputs.json")
            rows.append(row)
    decision = choose(rows)
    print(now(), "DECISION", decision, flush=True)
    assert q.release_hashes() == build
    check_paused()
    discard(refs)
    store(release / "decision.json", decision)
    print(now(), "verified and removed 85 cached LAZ files", flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        main()
