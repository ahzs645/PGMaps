"""Cache verified inputs once. Run with a drain marker owned by this trial."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import shutil
import sys
import time

from checkpoint import collect, digest, get, guard, now, release, root, store
from range_checkpoint import issues

previous = "83999a8a69708c49a134252b75dd65de65d39bfa142e4ba87d52656c00ec784f"
baseline = root / "releases/range-vieuiwy_"
cache = release / "cache"
COUNTS = {295: 33, 180: 40, 206: 24, 497: 19, 320: 13}


def check_pause():
    assert (root / "PAUSE").read_text() == release.name
    assert get(root / "summary.json")["phase"] == "paused"
    assert digest(root / "engine.json") == previous


def references(pt):
    assert __debug__ and Path.cwd() == root and digest(root / "engine.json") == previous
    assert digest(baseline / "engine.json") == previous
    assert shutil.disk_usage(root).free > 500e9
    refs = {}
    for i, count in COUNTS.items():
        folder = pt.dest(i)
        run = get(folder / "run.json")
        assert run["state"] == "complete" and run["sha256"] == digest(folder / "chm.tif")
        assert run["plan_sha256"] == digest(root / "plans" / f"{i}.json")
        tiles = pt.metadata(pt.plan(i)["tiles"])
        assert len(tiles) == count
        for k, t in tiles.items():
            row = get(pt.receipt(folder, k))
            assert row["source"] == "rs_tile" and not row["scratch_zone_tag"] and pt.valid(folder, k, t)
            assert row["file"] == t["filename"] and row["returns"] > 100_000_000
            assert k not in refs and Path(k).name == k and k not in (".", "..")
            refs[k] = (t, dict(file=t["filename"], returns=row["returns"], bytes=row["download_bytes"]))
    assert len(refs) == len({r["file"] for _, r in refs.values()}) == 129
    print(
        now(),
        "reference tiles",
        len(refs),
        sum(r["bytes"] for _, r in refs.values()),
        sum(r["returns"] for _, r in refs.values()),
        flush=True,
    )
    return refs


def stage(pt, refs):
    cache.mkdir(exist_ok=True)
    assert not cache.is_symlink()

    def fetch(k):
        check_pause()
        t, record = refs[k]
        assert shutil.disk_usage(root).free > 500e9
        folder = cache / k
        folder.mkdir(exist_ok=True)
        assert not folder.is_symlink()
        info = pt.fetch(t, folder)
        assert not info["scratch_zone_tag"] and info["download_bytes"] == record["bytes"]
        return k, dict(record, sha256=digest(folder / "source.laz"))

    pt.event = lambda kind, **d: print(now(), kind, d["sheet"], flush=True)
    results = {}
    with ThreadPoolExecutor(6) as pool:
        jobs = [pool.submit(fetch, k) for k in refs]
        for i, f in enumerate(as_completed(jobs), 1):
            k, r = f.result()
            results[k] = r
            if i % 5 == 0 or i == len(refs):
                print(now(), "verified", i, "of", len(refs), flush=True)
    assert len({r["sha256"] for r in results.values()}) == 129
    store(release / "inputs.json", {k: results[k] for k in refs})


def verify_cache(inputs):
    assert len(inputs) == 129 and {p.name for p in cache.iterdir()} == set(inputs)
    for key, r in inputs.items():
        f = cache / key / "source.laz"
        assert f.stat().st_nlink == 1 and f.stat().st_size == r["bytes"] and digest(f) == r["sha256"]


def discard(inputs):
    verify_cache(inputs)
    for k in inputs:
        for name in ("source.laz", "download.ok"):
            (cache / k / name).unlink()
        (cache / k).rmdir()
    cache.rmdir()


def main():
    sys.path.insert(0, str(baseline / "app"))
    import production_tiles as pt
    import parallel as q

    assert q.APP == baseline / "app" and q.release_hashes() == get(root / "engine.json")["sha256"]
    refs = references(pt)
    if sys.argv[1:] == ["--check"]:
        return
    assert sys.argv[1:] == ["--stage"]
    deadline = time.monotonic() + 10800
    while get(root / "summary.json")["phase"] != "paused":
        assert (root / "PAUSE").read_text() == release.name and time.monotonic() < deadline
        time.sleep(5)
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        collect(baseline=baseline, expected_issues=issues)
        cp = get(release / "checkpoint.json")
        assert len(cp["complete"]) >= 283 and len(cp["partial"]["568"]) >= 9
        stage(pt, refs)
        check_pause()
        print(now(), "READY", digest(release / "inputs.json"), flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Enable assertions")
    main()
