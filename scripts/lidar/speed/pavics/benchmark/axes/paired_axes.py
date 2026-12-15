"""Pair the deployed binary with cached UTM terms and an anonymous .ret file."""

import concurrent.futures as futures
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

from cache_dense import base, guard, ids, pt, queue, root, trial
import shared_workers as shared

sys.path.insert(0, str(trial / "app"))
from return_store import ReturnStore, return_size

new = trial / "rust/rs_tile"
old = base / "rust/rs_tile"
tables = {i: pt.metadata(pt.plan(i)["tiles"]) for i in ids}
scratch = ReturnStore(budget=32 * 2**30)


def compare(a, b):
    digest = hashlib.sha256()
    with open(a, "rb") as f, open(b, "rb") as g:
        while True:
            block = f.read(4 * 1024**2)
            assert block == g.read(4 * 1024**2), (a, b)
            if not block:
                break
            digest.update(block)
    return digest.hexdigest()


def measure(i, k, first, cores):
    t = tables[i][k]
    receipt = pt.read(pt.receipt(pt.dest(i), k))
    inp = trial / "inputs" / str(i) / k
    laz = inp / "source.laz"
    assert (inp / "download.ok").read_text() == t["filename"] and laz.stat().st_size == receipt[
        "download_bytes"
    ]
    grid = ",".join(map(str, t["grid"]))

    def run(binary, src, folder, args, fds=()):
        result = subprocess.run(
            [
                "taskset",
                "-c",
                cores,
                binary,
                src,
                folder,
                "--threads",
                "4",
                "--grid",
                grid,
                "--read-only",
                *args,
            ],
            env=dict(os.environ, RAYON_NUM_THREADS="4"),
            pass_fds=fds,
            capture_output=True,
            text=True,
            timeout=1800,
        )
        if result.returncode:
            raise RuntimeError((k, result.returncode, result.stderr[-600:]))
        value = json.loads(result.stdout.strip().splitlines()[-1])
        assert value["returns_kept"] == receipt["returns"]
        return value

    data = {}
    with tempfile.TemporaryDirectory(dir=trial) as tmp:
        d = Path(tmp)
        normal = d / "control.ret"
        key = d / "ram.ret"
        replay = d / "reloaded.ret"
        for mode in (["old", "new"] if first == "old" else ["new", "old"]):
            use_ram = mode == "new"
            try:
                if use_ram:
                    assert scratch.allocate(key, return_size(laz)), "insufficient memory for test"
                    target, fds = scratch.handle(key)
                else:
                    target, fds = normal, ()
                binary = new if use_ram else old
                args = [
                    "--albers",
                    "--border-out",
                    d / (mode + ".border"),
                    "--border-boxes",
                    pt.ar.border_boxes(t, tables[i]).strip('"'),
                    "--dump-returns",
                    target,
                ]
                if use_ram:
                    args.append("--cache-utm")
                value = run(binary, laz, d / mode, args, fds)
                assert Path(target).stat().st_size == 32 + 13 * receipt["returns"]
                tt = value["timings_s"]
                assert ("utm_table_s" in tt) == use_ram
                load_args = ["--returns", target]
                if use_ram:
                    load_args.extend(["--direct-returns", "--dump-returns", replay])
                loaded = run(binary, "x", d / (mode + "-load"), load_args, fds)
                data[mode] = dict(
                    file=value["file"],
                    border=value["border_out"],
                    timings=tt,
                    load=loaded["timings_s"]["load_returns_s"],
                )
                if use_ram:
                    data["ram_sha256"] = compare(target, replay)
                print(
                    pt.now(),
                    i,
                    k,
                    mode,
                    tt["total_s"],
                    tt["parse_s"],
                    tt["dump_returns_s"],
                    data[mode]["load"],
                    flush=True,
                )
            finally:
                if use_ram:
                    scratch.discard(key)
        assert data["old"]["file"] == data["new"]["file"] and data["old"]["border"] == data["new"]["border"]
        assert data["ram_sha256"] == compare(normal, replay)
        data["edge_sha256"] = compare(d / "old.border", d / "new.border")
        # Check the disk fallback independently of the RAM handoff.
        replay.unlink()
        direct = run(
            new, "x", d / "direct", ["--returns", normal, "--direct-returns", "--dump-returns", replay]
        )
        data["disk_load"] = direct["timings_s"]["load_returns_s"]
        assert data["ram_sha256"] == compare(normal, replay)
    row = dict(
        i=i,
        key=k,
        first=first,
        cores=cores,
        returns=receipt["returns"],
        old_binary=pt.sha(old),
        new_binary=pt.sha(new),
        **data
    )
    pt.save(trial / "pairs" / str(i) / (k + ".json"), row)
    return row


def main():
    guard()
    assert pt.read(root / "summary.json")["phase"] == "paused"
    assert pt.sha(old) == pt.read(root / "engine.json")["sha256"]["rs_tile"]
    assert (
        pt.sha(new.parent / "src/main.rs")
        == "1661ec3506f9222d5372125fa41fe5a801220c3ce88735a44ad5d80f8eb41e3b"
    )
    shared.event = lambda *a, **kw: print(pt.now(), a, kw, flush=True)
    slots = queue.cpus()
    assert len(slots) == 10 and len({x for group in slots for x in group.split(",")}) == 40
    cap = shared.Capacity(slots)
    work = [(i, k) for i in ids for k in tables[i]]
    pending = {item: ("new" if ix % 2 else "old") for ix, item in enumerate(work)}
    assert len(pending) == 59
    rows = []
    running = {}
    start = time.monotonic()
    last = 0
    peak = 0
    try:
        while pending or running:
            if time.monotonic() - last >= 2:
                last = time.monotonic()
                assert last - start < 14400 and (root / "PAUSE").read_text() == trial.name
                assert (
                    "Traceback" not in (trial / "cache.log").read_text() or (trial / "inputs.json").exists()
                )
                cap.sample()
                peak = max(peak, cap.stats["rss_GiB"] + scratch.reserved / 2**30)
                assert not cap.fault and peak < 96 and shutil.disk_usage(root).free > 350e9
            for (i, k), first in list(pending.items()):
                path = trial / "pairs" / str(i) / (k + ".json")
                if path.exists():
                    r = pt.read(path)
                    assert (
                        r["first"] == first
                        and r["old_binary"] == pt.sha(old)
                        and r["new_binary"] == pt.sha(new)
                    )
                    rows.append(r)
                    del pending[i, k]
                    continue
                if not (trial / "inputs" / str(i) / k / "download.ok").exists():
                    continue
                if cap.stats["rss_GiB"] + scratch.reserved / 2**30 >= 76:
                    break
                handle = cap.submit(1, measure, i, k, first)
                if handle is None:
                    break
                running[handle] = (i, k)
                del pending[i, k]
            if not running:
                time.sleep(1)
                continue
            done, _ = futures.wait(list(running), timeout=1, return_when=futures.FIRST_COMPLETED)
            for f in done:
                rows.append(f.result())
                print(pt.now(), "matched", len(rows), running.pop(f), flush=True)
    finally:
        cap.close()
    assert len(rows) == 59 and not scratch.files
    result = dict(rows=rows, peak_workers=cap.peak, peak_gib=peak, peak_scratch=scratch.peak)
    pt.save(trial / "paired.json", result)
    print(pt.now(), "paired checks passed", len(rows), round(peak, 2))


if __name__ == "__main__":
    start = time.monotonic()
    while not (trial / "mosaics.json").exists():
        assert time.monotonic() - start < 9000 and (root / "PAUSE").read_text() == trial.name
        assert "Traceback" not in (trial / "mosaic.log").read_text()
        time.sleep(3)
    with (trial / "bench.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        main()
