"""In a new release, replay production from cold downloads through final CHM readback."""

from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import hashlib
import shutil
import sys
import threading
import time

from checkpoint import digest, guard, get, store, now, release, root
from transfer_decision import BLOCKS, COUNTS, ORDER, choose

prior = root / "releases/axes-6EuHalzc"
previous = "10ddbfd1cccc39056da9dd4361c884f1449cb44c73f6234ebd48bce74a94f205"
sys.path.insert(0, str(release / "app"))
import parallel as q
import production_tiles as pt
import shared_workers as sw


def check_build():
    assert digest(root / "engine.json") == previous
    base = get(root / "engine.json")
    assert q.B == pt.B == release / "rust/rs_tile" and sw.fetch is pt.fetch
    assert (
        q.job.check_format(q.fmt) == base["format"]
        and q.CACHE_UTM
        and q.DIRECT_RETURNS
        and not q.RAM_BUDGET
    )
    build = q.release_hashes()
    assert set(build) == set(base["sha256"])
    assert all(h == base["sha256"][k] for k, h in build.items() if k != "production_tiles.py")
    assert sw.TRANSFERS == 6 and not q.match
    return build


def corrected_files():
    affected = {}
    counts = {}
    entries = 0
    for i in q.specs:
        for t in pt.plan(i)["tiles"]:
            entries += 1
            raw = t["laz"]
            url = pt.download_url(raw)
            if url == raw:
                continue
            assert " " in raw and url == raw.replace(" ", "%20") and pt.download_url(url) == url
            assert not (pt.dest(i) / "run.json").exists()
            affected.setdefault(url, []).append(t)
            counts[str(i)] = counts.get(str(i), 0) + 1
    assert (
        entries == 30209
        and counts == {"27": 3, "565": 2, "28": 32, "22": 2, "567": 2}
        and len(affected) == 36
    )

    def test(url):
        tiles = affected[url]
        with TemporaryDirectory(dir=release) as work:
            folder = Path(work)
            info = pt.fetch(tiles[0], folder)
            laz = folder / "source.laz"
            assert (folder / "download.ok").read_text() == tiles[0]["filename"]
            for t in tiles:
                assert t["filename"] == tiles[0]["filename"]
                assert pt.validate_source(t, laz, time.time())["download_bytes"] == info["download_bytes"]
            return dict(bytes=info["download_bytes"], sha256=digest(laz), uses=len(tiles))

    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(test, affected))
    proof = dict(
        plans=entries,
        areas=counts,
        files=results,
        bytes=sum(x["bytes"] for x in results),
        code=digest(release / "app/production_tiles.py"),
    )
    store(release / "links_passed.json", proof)
    print(now(), "verified corrected downloads", len(results), counts, proof["bytes"], flush=True)


def trial(index, limit, shapes, build):
    ids = BLOCKS[index]
    groups = q.cpus()
    assert len(groups) == 10 and len({x for g in groups for x in g.split(",")}) == 40
    refs = {}
    for i in ids:
        ref = pt.dest(i)
        job = get(ref / "run.json")
        assert job["state"] == "complete" and digest(ref / "chm.tif") == job["sha256"]
        table = pt.metadata(pt.plan(i)["tiles"])
        assert len(table) == COUNTS[i]
        for k, t in table.items():
            row = get(pt.receipt(ref, k))
            assert row["source"] == "rs_tile" and pt.valid(ref, k, t) and not row["scratch_zone_tag"]
            assert row["returns"] > 100_000_000 and t["filename"] not in refs
            refs[t["filename"]] = row
    clock = time.monotonic
    inputs, downloaded, tiles_done, retries = {}, {}, {}, []
    mutex = threading.Lock()

    def note(event, **kw):
        if event == "download_retry":
            retries.append(kw)
        print(now(), event, kw, flush=True)

    def fetch(t, local):
        r = pt.fetch(t, local)
        key = t["filename"]
        ref = refs[key]
        assert r["download_bytes"] == ref["download_bytes"] and not r["scratch_zone_tag"]
        # Hash the validated download on an open handle. Rust may unlink it
        # immediately after decoding. The handle closes as soon as hashing ends.
        with mutex:
            assert key not in inputs
            downloaded[key] = clock()
            inputs[key] = hashers.submit(hash_file, (local / "source.laz").open("rb"), ref)
            if len(inputs) % 5 == 0:
                print(now(), "fetched", index, limit, len(inputs), "/", len(refs), flush=True)
        return r

    def hash_file(f, ref):
        with f:
            h = hashlib.file_digest(f, "sha256").hexdigest()
        return dict(sha256=h, bytes=ref["download_bytes"], returns=ref["returns"])

    def run(i):
        result, folder, _ = q.area(i, shapes, cap, build)
        assert folder == tmp / "products" / str(i) and result["state"] == "complete"
        return result

    def track(i, *args):
        if args and args[0] == "tile" and args[-3] == args[-1]:
            tiles_done[i] = clock()
        print(now(), i, *args, flush=True)

    with TemporaryDirectory(dir=release) as space, ExitStack() as stack:
        tmp = Path(space)
        stack.enter_context(patch.object(q, "dest", lambda i: tmp / "products" / str(i)))
        stack.enter_context(patch.object(q, "workroot", tmp / "scratch"))
        stack.enter_context(patch.object(sw, "TRANSFERS", limit))
        stack.enter_context(patch.object(sw, "fetch", fetch))
        stack.enter_context(patch.object(sw, "log", track))
        stack.enter_context(patch.object(sw, "event", note))
        stack.enter_context(patch.object(pt, "event", note))
        cap = sw.Capacity(groups)
        cap.sample()
        peak = 0
        print(now(), "starting", index, limit, ids, len(refs), flush=True)
        with ThreadPoolExecutor(2) as hashers, ThreadPoolExecutor(2) as areas:
            start = clock()
            try:
                jobs = {i: areas.submit(run, i) for i in ids}
                while True:
                    unfinished = wait(jobs.values(), timeout=2).not_done
                    cap.sample()
                    peak = max(peak, cap.view()["rss_GiB"])
                    if not unfinished:
                        break
                    assert (root / "PAUSE").read_text() == release.name
                seconds = clock() - start
                results = {i: f.result() for i, f in jobs.items()}
            finally:
                cap.close()
        assert not cap.fault and peak < 96 and cap.peak <= 10 and cap.peak_io == limit
        assert not cap.returns.files and len(tiles_done) == 2 and set(inputs) == set(refs)
        assert not list(tmp.rglob("*.laz*"))
        products = {}
        for i, result in results.items():
            actual = q.dest(i)
            ref = pt.dest(i)
            job = get(ref / "run.json")
            assert result["sha256"] == job["sha256"] == digest(actual / "chm.tif")
            assert all(
                result["verification"][k] == v
                for k, v in job["verification"].items()
                if k not in ("shape", "seconds")
            )
            assert list(result["verification"]["shape"]) == job["verification"]["shape"]
            tiles = {}
            for k, t in pt.metadata(pt.plan(i)["tiles"]).items():
                r = get(pt.receipt(actual, k))
                assert pt.valid(actual, k, t) and r["engine_release"] == release.name
                original = refs[t["filename"]]
                for field in ("sha256", "cells", "signature", "neighbour_returns", "returns"):
                    assert r[field] == original[field], (i, k, field)
                tiles[k] = r["sha256"]
            products[str(i)] = dict(tiles=tiles, chm=job["sha256"])
        row = dict(
            block=index,
            limit=limit,
            seconds=round(seconds, 3),
            downloads_s=round(max(downloaded.values()) - start, 3),
            tiles_s=round(max(tiles_done.values()) - start, 3),
            retries=len(retries),
            peak=cap.peak,
            peak_io=cap.peak_io,
            rss=peak,
            build=build,
            products=products,
            inputs={k: f.result() for k, f in inputs.items()},
        )
        print(
            now(),
            "round matched",
            index,
            limit,
            row["downloads_s"],
            row["tiles_s"],
            row["seconds"],
            len(retries),
            flush=True,
        )
        return row


def main():
    build = check_build()
    with patch.object(pt, "event", lambda *args, **kw: print(now(), args, kw, flush=True)):
        if not (release / "links_passed.json").exists():
            corrected_files()
    assert get(release / "links_passed.json")["code"] == build["production_tiles.py"]
    shapes = q.polygons()
    results = []
    for j, limits in enumerate(ORDER):
        for n in limits:
            assert (root / "PAUSE").read_text() == release.name and shutil.disk_usage(root).free > 500e9
            path = release / f"round-{j}-{n}.json"
            if not path.exists():
                store(path, trial(j, n, shapes, build))
            row = get(path)
            assert (row["block"], row["limit"], row["build"]) == (j, n, build)
            results.append(row)
    selected = choose(results)
    store(release / "transfers_passed.json", dict(rounds=results, selected=selected))
    print(now(), "ALL TRANSFERS PASSED", selected, flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run with assertions enabled")
    deadline = time.monotonic() + 7200
    while get(root / "summary.json")["phase"] != "paused":
        assert (root / "PAUSE").read_text() == release.name and time.monotonic() < deadline
        time.sleep(5)
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=prior)
        main()
