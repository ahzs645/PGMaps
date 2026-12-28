"""Pair two readers, keeping release outputs and the live controller isolated."""

from pathlib import Path
import sys, os, hashlib, time, json, fcntl, shutil

here = Path(__file__).resolve().parent
root = here.parents[1]
assert root == Path.cwd() and __debug__
prior = root / "releases" / "dense-QBGbu1tB"
sys.path[:0] = [str(prior / "app"), str(root)]
import production_tiles as pt, shared_workers as sw, parallel as runner
from production_tiles import *

assert (
    R == root and B == prior / "rust" / "rs_tile" and sha(B) == read(R / "engine.json")["sha256"]["rs_tile"]
)
ids = [312, 206]
by = {i: metadata(plan(i)["tiles"]) for i in ids}
scratch = here / "bench"
scratch.mkdir(exist_ok=True)
items = [(i, k) for i in ids for k in by[i]]
ref = lambda i, k: read(receipt(dest(i), k))
local = lambda i, k: scratch / str(i) / k

import concurrent.futures as futures
from collections import deque
from datetime import datetime

candidate = here / "candidate" / "rust" / "rs_tile"
assert (
    (R / "PAUSE").read_text() == here.name
    and candidate.is_file()
    and read(R / "engine.json")["release"] == prior.name
)
assert (
    sha(candidate.parent / "src/main.rs")
    == "e94a660ef8f05085234821c53c838b210bea53a63ea69b028c4778573d8ed66b"
)
assert read(R / "engine.json")["sha256"] == runner.release_hashes()
assert len(items) == 46 and shutil.disk_usage(here).free > 600e9
out = here / "paired"
out.mkdir(exist_ok=True)
clock = time.monotonic
start = clock()


def emit(*a, **kw):
    print(now(), a, kw, flush=True)


sw.event = emit
while read(R / "summary.json")["phase"] != "paused":
    assert (R / "PAUSE").read_text() == here.name and clock() - start < 7200
    time.sleep(2)
cores = runner.cpus()
assert len(cores) == 10
cap = sw.Capacity(cores)
print(now(), "pinned", cores)
order = sorted(items, key=lambda p: -ref(*p)["download_bytes"])
pending = set(items)
ready = deque()
running = {}
results = []
hashers = futures.ThreadPoolExecutor(2)
checks = {}


# Keep a hard link to each first, validated benchmark copy before the network replay unlinks it.
# Production files are never linked. The two reads run sequentially on the same four cores.
def trial(i, k, first, cpu):
    p = out / str(i) / k
    t = by[i][k]
    a = ref(i, k)
    measure = {}
    for kind in (("old", "new") if first else ("new", "old")):
        folder = p / kind
        folder.mkdir(exist_ok=True)
        binary = B if kind == "old" else candidate
        args = [
            p / "source.laz",
            folder / "meta",
            "--grid",
            ",".join(map(str, t["grid"])),
            "--border-out",
            folder / "edge.border",
            "--border-boxes",
            ar.border_boxes(t, by[i]).strip(chr(34)),
            "--dump-returns",
            folder / "r.ret",
            "--read-only",
        ]
        if "_bcalb_" not in t["filename"].lower():
            args.append("--albers")
        st = clock()
        proc = subprocess.run(
            ["taskset", "-c", cpu, binary, *args, "--threads", "4"],
            capture_output=True,
            text=True,
            timeout=1600,
            env=dict(os.environ, RAYON_NUM_THREADS="4"),
        )
        dt = clock() - st
        if proc.returncode:
            raise RuntimeError((i, k, kind, proc.returncode, proc.stderr[-700:]))
        v = json.loads(proc.stdout.strip().splitlines()[-1])
        assert v["returns_kept"] == a["returns"]
        assert (folder / "r.ret").stat().st_size == 32 + 13 * a["returns"]
        measure[kind] = dict(
            seconds=round(dt, 4), timings=v["timings_s"], file=v["file"], border=v["border_out"]
        )
        print(now(), "read", i, k, kind, round(dt, 2), flush=True)
    assert (
        measure["old"]["file"] == measure["new"]["file"]
        and measure["old"]["border"] == measure["new"]["border"]
    )
    return dict(i=i, k=k, first="old" if first else "new", cpu=cpu, returns=a["returns"], **measure)


def check(data):
    i, k = data["i"], data["k"]
    p = out / str(i) / k
    digests = {}
    for name in ["r.ret", "edge.border"]:
        old = p / "old" / name
        new = p / "new" / name
        assert old.stat().st_size == new.stat().st_size
        h = hashlib.sha256()
        with old.open("rb") as f, new.open("rb") as g:
            while True:
                b = f.read(4 * 1024**2)
                assert b == g.read(4 * 1024**2), (i, k, name)
                if not b:
                    break
                h.update(b)
        digests[name] = h.hexdigest()
    data["digests"] = digests
    save(p / "matched.json", data)
    for kind in ("old", "new"):
        for name in digests:
            (p / kind / name).unlink()
    return data


last = peak = 0
try:
    while pending or ready or running or checks:
        if clock() - last >= 2:
            cap.sample()
            last = clock()
            peak = max(peak, cap.stats["rss_GiB"])
            assert not cap.fault, cap.fault
            assert (
                read(R / "summary.json")["phase"] == "paused"
                and (R / "PAUSE").read_text() == here.name
                and clock() - start < 8800
            )
            assert "Traceback" not in (here / "transfer.log").read_text(), "network test failed"
            for index, (i, k) in enumerate(order):
                if (i, k) not in pending:
                    continue
                temp = local(i, k)
                src = temp / "source.laz"
                dst = out / str(i) / k
                dst.mkdir(parents=True, exist_ok=True)
                if not (dst / "source.laz").exists():
                    if not (temp / "download.ok").exists():
                        continue
                    try:
                        os.link(src, dst / "source.laz")
                    except FileNotFoundError:
                        continue
                assert (dst / "source.laz").stat().st_size == ref(i, k)["download_bytes"]
                pending.remove((i, k))
                if (dst / "matched.json").is_file():
                    results.append(read(dst / "matched.json"))
                else:
                    ready.append((i, k, (index // 2 + index % 2) % 2 == 0))
        while ready and len(checks) < 5:
            task = ready[0]
            f = cap.submit(1, trial, *task)
            if f is None:
                break
            running[f] = ready.popleft()
        if not running and not checks:
            time.sleep(0.5)
            continue
        done, _ = futures.wait([*running, *checks], timeout=1, return_when=futures.FIRST_COMPLETED)
        for f in done:
            if f in running:
                result = f.result()
                checks[hashers.submit(check, result)] = running.pop(f)
            else:
                checks.pop(f)
                r = f.result()
                results.append(r)
                print(
                    now(), "match", len(results), r["k"], r["old"]["seconds"], r["new"]["seconds"], flush=True
                )
finally:
    cap.close()
    hashers.shutdown()
assert len(results) == len(items) and set(items) == {(r["i"], r["k"]) for r in results}
summary = dict(
    utc=now(),
    old_binary=sha(B),
    new_binary=sha(candidate),
    n=len(results),
    returns=sum(r["returns"] for r in results),
    peak=cap.peak,
    peak_gib=peak,
)
for name in ("old", "new"):
    summary[name] = round(sum(r[name]["seconds"] for r in results), 3)
summary["wins"] = sum(r["new"]["seconds"] < r["old"]["seconds"] for r in results)
print("paired OK", summary)
save(here / "paired_passed.json", dict(summary=summary, rows=results))
