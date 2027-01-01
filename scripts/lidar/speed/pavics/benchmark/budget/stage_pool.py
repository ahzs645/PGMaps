"""Reuse the exact 32-file reference sample from the validated point trial."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import shutil
import sys
import time
from checkpoint import root, release, digest, get, store, now

previous = "c27a3cc7ff6d171573b7d599e0ac620f9906350f6795cb19b5c778293ddf8447"
prior = root / "releases/points-ItPbah3t"
cache = release / "cache"
ids = (497, 320)


def inputs():
    files = get(prior / "inputs.json")
    ref = get(prior / "3-both.json")
    assert digest(prior / "inputs.json") == ref["inputs"] and len(ref["times"]) == 32
    return {k: files[k] for k in ref["times"]}


def check():
    assert (
        __debug__
        and Path.cwd() == root
        and digest(root / "engine.json") == digest(prior / "engine.json") == previous
    )
    assert (root / "PAUSE").read_text() == release.name
    assert shutil.disk_usage(root).free > 700e9


def stage():
    check()
    sys.path.insert(0, str(prior / "app"))
    import production_tiles as pt

    assert pt.APP == prior / "app"
    files = inputs()
    tiles = {t["sheet"]: t for i in ids for t in pt.plan(i)["tiles"]}
    assert set(files) == set(tiles)
    cache.mkdir(exist_ok=True)
    assert not cache.is_symlink()
    pt.event = lambda kind, **d: print(now(), kind, flush=True)

    def fetch(k):
        check()
        assert files[k]["file"] == tiles[k]["filename"]
        d = cache / k
        d.mkdir(exist_ok=True)
        assert not d.is_symlink()
        r = pt.fetch(tiles[k], d)
        assert not r["scratch_zone_tag"] and r["download_bytes"] == files[k]["bytes"]
        assert digest(d / "source.laz") == files[k]["sha256"]

    # Do not compete with the active area's network traffic.
    while get(root / "summary.json")["phase"] != "paused":
        check()
        v = get(root / "live.json")
        if (
            not v["fetching"]
            and len(v["areas"]) == 1
            and v["areas"][0].get("downloads") == v["areas"][0]["total"]
        ):
            break
        time.sleep(8)
    with ThreadPoolExecutor(4) as pool:
        for n, _ in enumerate(pool.map(fetch, files), 1):
            print(now(), "verified", n, flush=True)
    store(release / "cache_ready.json", dict(utc=now(), files=len(files)))
    print(now(), "READY", flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Use assertions")
    stage()
