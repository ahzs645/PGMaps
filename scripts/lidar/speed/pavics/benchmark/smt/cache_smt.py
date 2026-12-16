"""Stage one verified copy of each dense file under the paused workspace lock."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import shutil
import sys
import time

from checkpoint import collect, digest, get, guard, now, release, root, store

baseline = root / "releases/ahead-3wj3bm8l"
previous = "e37425dbee7aa51d88561f3d93c4868f59274cc0703f2b70c33ebf25072875ae"
blocks = ((295, 320), (497, 279))
cache = release / "cache"
sys.path.insert(0, str(baseline / "app"))
import parallel as q
import production_tiles as pt
import shared_workers as sw


def references():
    assert __debug__ and Path.cwd() == root
    assert digest(root / "engine.json") == previous
    engine = get(root / "engine.json")
    assert q.release_hashes() == engine["sha256"] and q.APP == baseline / "app"
    assert q.job.check_format(q.fmt) == engine["format"] and not q.match
    old = root / "releases/links-pgsyryan"
    assert digest(old / "engine.json") == engine["previous_sha256"]
    proof = old / "transfers_passed.json"
    assert digest(proof) == get(old / "engine.json")["validation"][proof.name]
    rounds = get(proof)["rounds"]
    refs = {}
    for j, pair in enumerate(blocks):
        control, repeat = rounds[2 * j : 2 * j + 2]
        assert control["inputs"] == repeat["inputs"]
        for i in pair:
            d = pt.dest(i)
            area = get(d / "run.json")
            assert area["state"] == "complete" and digest(d / "chm.tif") == area["sha256"]
            for k, t in pt.metadata(pt.plan(i)["tiles"]).items():
                row = get(pt.receipt(d, k))
                info = control["inputs"][t["filename"]]
                assert pt.valid(d, k, t) and row["source"] == "rs_tile" and not row["scratch_zone_tag"]
                assert info["returns"] == row["returns"] > 100_000_000
                assert info["bytes"] == row["download_bytes"]
                assert t["filename"] not in refs and len(info["sha256"]) == 64
                refs[t["filename"]] = (t, info)
    assert len(refs) == 85 and len({r["sha256"] for _, r in refs.values()}) == 85
    print(
        now(),
        "reference files",
        len(refs),
        sum(x["bytes"] for _, x in refs.values()),
        sum(x["returns"] for _, x in refs.values()),
        flush=True,
    )
    return refs


def stage(refs):
    cache.mkdir(exist_ok=True)

    def fetch(item):
        t, r = item
        assert (root / "PAUSE").read_text() == release.name
        assert shutil.disk_usage(root).free > 500e9
        folder = cache / r["sha256"]
        folder.mkdir(exist_ok=True)
        got = pt.fetch(t, folder)
        assert not got["scratch_zone_tag"] and got["download_bytes"] == r["bytes"]
        assert digest(folder / "source.laz") == r["sha256"]
        return r["sha256"]

    pt.event = lambda kind, **data: print(now(), kind, data, flush=True)
    with ThreadPoolExecutor(sw.TRANSFERS) as pool:
        jobs = [pool.submit(fetch, item) for item in refs.values()]
        for count, f in enumerate(as_completed(jobs), 1):
            f.result()
            if count % 5 == 0:
                print(now(), "verified", count, "of", len(refs), flush=True)
    store(release / "inputs.json", {k: v for k, (_, v) in refs.items()})


def discard(refs):
    for _, r in refs.values():
        folder = cache / r["sha256"]
        source = folder / "source.laz"
        assert source.stat().st_nlink == 1 and digest(source) == r["sha256"]
    for _, r in refs.values():
        folder = cache / r["sha256"]
        (folder / "source.laz").unlink()
        (folder / "download.ok").unlink()
        folder.rmdir()
    cache.rmdir()


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    refs = references()
    if sys.argv[1:] == ["--check"]:
        raise SystemExit(0)
    end = time.monotonic() + 7200
    while get(root / "summary.json")["phase"] != "paused":
        assert (root / "PAUSE").read_text() == release.name and time.monotonic() < end
        time.sleep(4)
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        collect(baseline=baseline)
        stage(refs)
