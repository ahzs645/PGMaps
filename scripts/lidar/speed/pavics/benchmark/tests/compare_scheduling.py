"""Run both scheduling policies on identical cached sources under the production limits.

Place next to priority_workers.py and priority.py in <release>/tests/. Run from the
queue root after compare_transfers.py and paired.py finish. No writes to the product tree.
"""

import concurrent.futures as pool
import fcntl
import hashlib
import json
import os
from pathlib import Path
import sys
import time

here = Path(__file__).resolve().parent.parent
root = here.parents[1]
assert root == Path.cwd() and __debug__
prior = root / "releases" / "dense-QBGbu1tB"
sys.path[:0] = [str(prior / "app"), str(root)]
import production_tiles as pt
import checked_mosaic as cm
import parallel as controller
import shared_workers as original
import priority_workers as dense
from outlines import polygons
from production_tiles import read, save, now, sha, receipt, tilefile, dest, plan, metadata, valid

ids = (312, 206)
clock = time.monotonic


def guard():
    assert (root / "PAUSE").read_text() == here.name
    assert read(root / "summary.json")["phase"] == "paused"
    assert read(root / "engine.json")["sha256"] == controller.release_hashes()


def cached(t, path):
    # Refuse accidental downloads. Each copy was validated by both network passes.
    assert (path / "source.laz").is_file()
    assert (path / "download.ok").read_text() == t["filename"]
    return pt.validate_source(t, path / "source.laz", time.time())


def roundtrip(i, policy, scheduler, groups, transfers, experiment):
    table = metadata(plan(i)["tiles"])
    folder = here / "timed" / str(i) / policy
    out = folder / "products"
    work = folder / "scratch"
    path = folder / "verified.json"
    if path.exists():
        data = read(path)
        assert data["experiment"] == experiment
        assert all(
            valid(out, k, t) and sha(tilefile(out, k)) == sha(tilefile(dest(i), k)) for k, t in table.items()
        )
        return data
    assert not folder.exists(), "Use a clean trial directory for an incomplete round"
    (out / "tiles").mkdir(parents=True)
    for k, t in table.items():
        assert valid(dest(i), k, t)
        source = here / "paired" / str(i) / k / "source.laz"
        assert source.stat().st_size == read(receipt(dest(i), k))["download_bytes"]
        (work / k).mkdir(parents=True)
        os.link(source, work / k / "source.laz")
        (work / k / "download.ok").write_text(t["filename"])
    scheduler.event = lambda *args, **kw: print(now(), args, kw, flush=True)
    scheduler.fetch = cached
    scheduler.TRANSFERS = transfers
    cap = scheduler.Capacity(groups)
    cap.put(i, name=policy, total=len(table), phase="tiles")
    cap.sample()
    high = temp = held = 0
    trace = []

    def status(done, **kwargs):
        trace.append([round(clock() - tic, 3), done, kwargs["downloads"], kwargs["decoded"]])

    print(now(), "start", i, policy, flush=True)
    tic = clock()
    try:
        with pool.ThreadPoolExecutor(1) as single:
            f = single.submit(scheduler.run_tiles, i, table, out, work, cap, status)
            while not f.done():
                pool.wait([f], timeout=2)
                cap.sample()
                stats = cap.view()
                high = max(high, stats["rss_GiB"])
                temp = max(temp, stats["scratch_GB"])
                held += int(stats["held"] or stats["limit"] < len(groups))
            f.result()
            dt = clock() - tic
    finally:
        cap.close()
    print(now(), "tile wall time", i, policy, dt, flush=True)
    assert trace[-1][1] == len(table) and cap.peak <= 10 and cap.peak_io <= transfers and cap.fault is None
    rows = []
    for k, t in table.items():
        a = read(receipt(out, k))
        b = read(receipt(dest(i), k))
        assert valid(out, k, t) and a["sha256"] == b["sha256"] == sha(tilefile(dest(i), k))
        assert all(a[z] == b[z] for z in ("cells", "neighbour_returns", "returns", "signature"))
        rows.append(
            dict(
                sheet=k, sha256=a["sha256"], read=a["read_s"], products=a["products_s"], returns=a["returns"]
            )
        )
    result = dict(
        id=i,
        policy=policy,
        seconds=round(dt, 3),
        peak_workers=cap.peak,
        peak_rss=high,
        peak_scratch=temp,
        pressure_samples=held,
        trace=trace,
        tiles=rows,
        experiment=experiment,
    )
    save(path, result)
    print(now(), i, policy, len(rows), "byte-identical tiles", flush=True)
    return result


def main():
    guard()
    with (root / "queue.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        guard()
        assert read(here / "network_passed.json")["file"] == sha(here / "network.json")
        network = read(here / "network.json")
        assert [(r["group"], r["transfers"]) for r in network] == [(0, 6), (0, 8), (1, 8), (1, 6)]
        assert all(
            a["sha256"] == b["sha256"] and a["bytes"] == b["bytes"]
            for a, b in ((network[0], network[1]), (network[2], network[3]))
        )
        times = {n: sum(r["seconds"] for r in network if r["transfers"] == n) for n in (6, 8)}
        retries = {n: sum(len(r["retries"]) for r in network if r["transfers"] == n) for n in (6, 8)}
        transfers = 8 if times[8] < times[6] and retries[8] <= retries[6] else 6
        paired = read(here / "paired_passed.json")
        ss = paired["summary"]
        assert ss["n"] == len(paired["rows"]) == 46 and ss["old_binary"] == sha(pt.B)
        assert ss["new_binary"] == sha(here / "candidate/rust/rs_tile")
        assert {(r["i"], r["k"]) for r in paired["rows"]} == {
            (i, t["sheet"]) for i in ids for t in plan(i)["tiles"]
        }
        if ss["new"] < ss["old"] and ss["wins"] > ss["n"] / 2:
            pt.B = here / "candidate/rust/rs_tile"
        assert read(root / "engine.json")["format"] == pt.job.check_format(controller.fmt)
        groups = controller.cpus()
        assert len(groups) == 10
        settings = dict(
            groups=groups,
            transfers=transfers,
            reader=sha(pt.B),
            control=sha(Path(original.__file__)),
            dense=sha(Path(dense.__file__)),
            priority=sha(here / "tests/priority.py"),
        )
        print(now(), "settings", settings, flush=True)
        rounds = []
        for i in ids:
            policies = [("grid", original), ("dense", dense)]
            if i == ids[-1]:
                policies.reverse()
            for key, mod in policies:
                rounds.append(roundtrip(i, key, mod, groups, transfers, settings))
        totals = {
            label: sum(r["seconds"] for r in rounds if r["policy"] == label) for label in ["grid", "dense"]
        }
        print(now(), "seconds", totals, flush=True)
        shapes = polygons()
        mosaics = []
        for row in rounds:
            i = row["id"]
            table = metadata(plan(i)["tiles"])
            assert hashlib.sha256(shapes[i].wkb).hexdigest() == plan(i)["geometry_digest"]
            folder = here / "timed" / str(i) / row["policy"]
            out = folder / "products"
            actual = cm.assemble(i, shapes[i], table, out, folder / "scratch", controller.fmt)
            expected = read(dest(i) / "run.json")
            assert actual["sha256"] == expected["sha256"] == sha(dest(i) / "chm.tif")
            for key in ("inside_cells", "inside_valid", "filled_with_buffer", "min_m", "max_m"):
                assert actual["verification"][key] == expected["verification"][key]
            mosaics.append(
                dict(id=i, policy=row["policy"], sha256=actual["sha256"], seconds=actual["mosaic_seconds"])
            )
            print(now(), "identical CHM", mosaics[-1], flush=True)
        save(
            here / "schedule_passed.json",
            dict(
                utc=now(),
                settings=settings,
                network_seconds=times,
                retries=retries,
                seconds=totals,
                rounds=rounds,
                mosaics=mosaics,
            ),
        )
        print("PASS", totals, flush=True)


if __name__ == "__main__":
    main()
