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
import concurrent.futures as pool

# The order within a block is fixed. Reverse which transfer count goes first for block two.
clock = time.monotonic
assert len(items) == 46 and all(read(dest(i) / "run.json")["state"] == "complete" for i in ids)
for i, k in items:
    assert valid(dest(i), k, by[i][k]) and ref(i, k)["source"] == "rs_tile"
    local(i, k).mkdir(exist_ok=True, parents=True)
print(
    now(),
    len(items),
    sum(ref(*p)["returns"] for p in items),
    sum(ref(*p)["download_bytes"] for p in items),
    flush=True,
)
assert (R / "PAUSE").read_text() == here.name
lock = open(R / "queue.lock", "a+")
fcntl.flock(lock, fcntl.LOCK_EX)
assert read(R / "summary.json")["phase"] == "paused" and (R / "PAUSE").read_text() == here.name
assert shutil.disk_usage(here).free > 430e9
result = []
retries = []
snap = {}


def note(*args, **kwargs):
    retries.append(dict(kind=args[0], **kwargs))
    print(now(), args, kwargs, flush=True)


pt.event = note
ordered = sorted(items, key=lambda p: -ref(*p)["download_bytes"])


def grab(p):
    i, k = p
    wd = local(*p)
    f = wd / "source.laz"
    t = by[i][k]
    assert not f.exists() and shutil.disk_usage(here).free > 300e9
    details = fetch(t, wd)
    assert details["download_bytes"] == ref(i, k)["download_bytes"]
    return dict(i=i, sheet=k, **details)


def digest(p):
    h = hashlib.sha256()
    with (local(*p) / "source.laz").open("rb") as f:
        for b in iter(lambda: f.read(4194304), b""):
            h.update(b)
    return h.hexdigest()


for j, counts in enumerate(((6, 8), (8, 6))):
    group = ordered[j::2]
    total = sum(ref(*p)["download_bytes"] for p in group)
    for idx, n in enumerate(counts):
        assert (R / "PAUSE").read_text() == here.name and read(R / "summary.json")["phase"] == "paused"
        print(now(), "start", j, n, total, flush=True)
        r0 = len(retries)
        start = clock()
        with pool.ThreadPoolExecutor(n) as executor:
            jobs = [executor.submit(grab, p) for p in group]
            rows = []
            for f in pool.as_completed(jobs):
                rows.append(f.result())
                print(now(), j, n, len(rows), rows[-1]["sheet"], rows[-1]["download_s"], flush=True)
        dt = clock() - start
        with pool.ThreadPoolExecutor(3) as executor:
            sums = list(executor.map(digest, group))
        for p, d in zip(group, sums):
            if idx == 0:
                snap[p] = d
                (local(*p) / "source.laz").unlink()
                (local(*p) / "download.ok").unlink()
            else:
                assert snap[p] == d
        result.append(
            dict(group=j, transfers=n, bytes=total, seconds=dt, retries=retries[r0:], rows=rows, sha256=sums)
        )
        save(here / "network.json", result)
        print(now(), "round", j, n, round(dt, 2), round(total / 1e6 / dt, 1), "MB/s", flush=True)
print(
    now(),
    "network OK",
    [(n, sum(r["seconds"] for r in result if r["transfers"] == n)) for n in [6, 8]],
    flush=True,
)
save(here / "network_passed.json", dict(file=sha(here / "network.json"), utc=now()))
