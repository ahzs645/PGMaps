"""Paired CPU runs on the same LAZ files. All output stays inside the private release."""

from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import ExitStack
import os
from pathlib import Path
import shutil
from statistics import mean
import sys
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

from checkpoint import backup, digest, get, guard, now, release, root, store
from cache_points import baseline, cache, check_pause, previous, references, verify_cache
from points_decision import BLOCKS, FLAGS, SWITCHES, aggregate, order, select

sys.path.insert(0, str(release / "app"))
import parallel as q
import production_tiles as pt
import shared_workers as sw

clock = time.monotonic
files = ("r.ret", "edge.border", "bem.f32", "chm.f32")


def prepared():
    assert __debug__ and q.APP == release / "app" and q.B == pt.B == release / "rust/rs_tile"
    assert q.WORKERS == 2 and q.CPU_CEILING == 10 and q.THREADS == 4 and not pt.RAM_BUDGET and not q.match
    assert pt.READ_BATCH_POINTS == 2_000_000 and pt.DIRECT_RETURNS and pt.CACHE_UTM
    assert not any(os.getenv(k) for k in (*SWITCHES, "QUANTIZE", "ROUND_AFTER", "EDGE_OUT", "KILL_M", "TM"))
    assert "Build passed" in (release / "compile.log").read_text()
    paired = next(
        (
            get(p)["groups"]
            for p in sorted(release.glob("[0-3]-*.json"))
            if len(get(p)["groups"]) == q.WORKERS
        ),
        [],
    )
    q.bind_cpus([int(c) for g in paired for c in g.split(",")])
    prev = get(root / "engine.json")
    assert digest(root / "engine.json") == previous and q.job.check_format(q.fmt) == prev["format"]
    assert q.release_hashes() == {
        **prev["sha256"],
        "rs_tile": digest(q.B),
        "parallel.py": digest(q.APP / "parallel.py"),
    }
    assert digest(baseline / "rust/rs_tile") == prev["sha256"]["rs_tile"] != digest(q.B)
    sources = {
        n: digest(release / "rust" / n)
        for n in [*prev["rust_sources"], "src/guarded_cm.rs", "src/canopy_bounds.rs"]
    }
    for n, h in sources.items():
        if n in ("src/main.rs", "src/guarded_cm.rs", "src/canopy_bounds.rs"):
            assert h == digest(release / "proposed" / Path(n).name)
        else:
            assert h == prev["rust_sources"][n]
    return dict(
        controller=digest(q.APP / "parallel.py"),
        sources=sources,
        binaries=[prev["sha256"]["rs_tile"], digest(q.B)],
        scripts={
            n: digest(release / n)
            for n in ("points_trial.py", "points_decision.py", "cache_points.py", "build_points.sh")
        },
    )


def run(j, mode, groups, shapes, inputs, builds):
    check_pause()
    assert shutil.disk_usage(root).free > 700e9
    ids = BLOCKS[j]
    flags = list(FLAGS[mode])
    binary = (baseline if mode == "control" else release) / "rust/rs_tile"
    original = pt.engine
    starts, ends, seen, read, products = {}, {}, set(), {}, {}
    cpu, rss, limits = [], [], []

    def fetch(t, folder):
        k = t["sheet"]
        src = folder / "source.laz"
        os.link(cache / k / "source.laz", src)
        details = pt.validate_source(t, src, time.time())
        assert details["download_bytes"] == inputs[k]["bytes"] and not details["scratch_zone_tag"]
        (folder / "download.ok").write_text(t["filename"])
        with cap.lock:
            assert k not in seen
            seen.add(k)
        return details

    def engine(args, cores, fds=()):
        assert not fds and pt.B == binary and cores in groups
        folder = Path(args[1])
        k = folder.parent.name
        assert folder.is_relative_to(tmp) and k in inputs
        value = original(args, cores, fds)
        timing = value["timings_s"]
        # Retain links until readback, so hashing is outside the measured run.
        if "--read-only" in args:
            assert "--dump-returns" in args and "--cache-utm" in args
            assert value["returns_kept"] == inputs[k]["returns"] and k not in read
            read[k] = dict(
                parse=timing["parse_s"],
                read=timing["total_s"],
                decompress=timing["decompress_s"],
                guarded="guarded_cm_setup_s" in timing,
            )
            for name in files[:2]:
                os.link(folder.parent / name, proof / (k + "." + name))
        else:
            assert "--direct-returns" in args and value["threads"] == 4
            assert value["read_batch_points"] == 2_000_000 and k not in products
            products[k] = dict(
                ground=timing["ground_and_heights_wall_s"],
                product=timing["total_s"],
                bucket=timing["bucket_s"],
                triangulate=value["triangulate_cpu_s"],
                heights=value["heights_cpu_s"],
            )
            for name in files[2:]:
                os.link(folder / name, proof / (k + "." + name))
        return value

    def track(i, *args):
        if args and args[0] == "tile" and args[-3] == args[-1]:
            ends[i] = clock()

    def process(i):
        starts[i] = clock()
        result, out, _ = q.area(i, shapes, cap, build)
        assert out == tmp / "products" / str(i) and result["state"] == "complete"
        return result

    def hashes(k):
        return k, {name: digest(proof / (k + "." + name)) for name in files}

    with TemporaryDirectory(dir=release) as work, ExitStack() as stack:
        tmp = Path(work)
        proof = tmp / "proof"
        proof.mkdir()
        stack.enter_context(patch.dict(os.environ, {k: str(v) for k, v in zip(SWITCHES, flags)}))
        for mod, key, v in [
            (pt, "B", binary),
            (q, "B", binary),
            (q, "dest", lambda i: tmp / "products" / str(i)),
            (q, "workroot", tmp / "scratch"),
            (pt, "engine", engine),
            (sw, "fetch", fetch),
            (sw, "log", track),
            (sw, "event", lambda *a, **kw: None),
        ]:
            stack.enter_context(patch.object(mod, key, v))
        build = q.release_hashes()
        assert build["rs_tile"] == builds["binaries"][int(mode != "control")]
        cap = q.BudgetedCapacity(groups)
        account = []
        cap.sample()
        print(now(), "START", j, mode, ids, flush=True)
        try:
            with ThreadPoolExecutor(2) as pool:
                start = clock()
                jobs = {i: pool.submit(process, i) for i in ids}
                while True:
                    pending = wait(jobs.values(), timeout=2).not_done
                    cap.sample()
                    stats = cap.view()
                    cpu.append(stats["cpu"])
                    account.append(stats["account_cores"])
                    rss.append(stats["rss_GiB"])
                    limits.append(stats["limit"])
                    check_pause()
                    assert not cap.fault and clock() - start < 7200
                    if len(cpu) % 30 == 0:
                        print(
                            now(),
                            j,
                            mode,
                            "decoded",
                            len(read),
                            "products",
                            len(products),
                            "active",
                            stats["active"],
                            "cpu",
                            cpu[-1],
                            "rss",
                            rss[-1],
                            flush=True,
                        )
                    if not pending:
                        break
                seconds = clock() - start
                results = {i: f.result() for i, f in jobs.items()}
        finally:
            cap.close()
        assert not cap.fault and cap.peak_io <= 6 and set(ends) == set(ids) == set(starts)
        assert not list(tmp.rglob("*.laz*")) and not cap.returns.files
        checked = {}
        expected = set()
        for i, result in results.items():
            src, dst = pt.dest(i), q.dest(i)
            ref = get(src / "run.json")
            assert digest(dst / "chm.tif") == result["sha256"] == ref["sha256"]
            assert list(result["verification"]["shape"]) == ref["verification"]["shape"]
            for key, v in ref["verification"].items():
                if key not in ("shape", "seconds"):
                    assert result["verification"][key] == v
            tiles = {}
            for k, t in pt.metadata(pt.plan(i)["tiles"]).items():
                expected.add(k)
                old, new = (get(pt.receipt(d, k)) for d in (src, dst))
                assert pt.valid(dst, k, t) and new["source"] == "rs_tile"
                for key in ("sha256", "signature", "cells", "returns", "neighbour_returns", "download_bytes"):
                    assert old[key] == new[key], (k, key)
                tiles[k] = new["sha256"]
            checked[str(i)] = dict(tiles=tiles, chm=ref["sha256"])
        assert seen == expected == set(read) == set(products)
        print(now(), "verified products", j, mode, round(seconds, 3), "hashing intermediates", flush=True)
        with ThreadPoolExecutor(4) as pool:
            proof_hashes = dict(pool.map(hashes, sorted(seen)))
        return dict(
            block=j,
            mode=mode,
            groups=groups,
            build=build,
            binaries=builds["binaries"],
            flags=flags,
            seconds=round(seconds, 3),
            tiles_s=round(max(ends.values()) - start, 3),
            peak=cap.peak,
            rss=max(rss),
            cpu=round(mean(cpu), 2),
            samples=len(limits),
            throttled=sum(n < q.WORKERS for n in limits),
            account_peak=max(account),
            account_mean=round(mean(account), 2),
            products=checked,
            hashes=proof_hashes,
            inputs=digest(release / "inputs.json"),
            times={k: {**read[k], **products[k]} for k in sorted(seen)},
        )


def records(mode):
    return [get(release / f"{j}-{m}.json") for j, m in order(mode)]


def compare(mode, shapes, inputs, builds):
    for j, m in order(mode):
        path = release / f"{j}-{m}.json"
        if not path.exists():
            prior = next((p for p in (release / f"{j}-{k}.json" for k in FLAGS) if p.is_file()), None)
            groups = get(prior)["groups"] if prior else q.cpus()
            if len(groups) > q.WORKERS:
                # The only original pair was already complete before the
                # resource change. Never reuse its CPU list to launch a job.
                groups = q.cpus()
            assert len(groups) == q.WORKERS
            row = run(j, m, groups, shapes, inputs, builds)
            if prior:
                other = get(prior)
                assert row["hashes"] == other["hashes"] and row["products"] == other["products"]
            store(path, row)
            print(now(), "COMPLETE", j, m, row["seconds"], row["rss"], flush=True)
        row = get(path)
        assert row["binaries"] == builds["binaries"] and row["inputs"] == digest(release / "inputs.json")
    series = aggregate(records(mode), mode)
    decision = select(series, mode)
    print(now(), "decision", mode, decision, flush=True)
    return decision


def main(builds, refs):
    check_pause()
    cp = get(release / "checkpoint.json")
    for name, h in cp["before"].items():
        assert digest(root / name) == digest(backup / name) == h
    inputs = get(release / "inputs.json")
    assert {k: {a: v for a, v in r.items() if a != "sha256"} for k, r in inputs.items()} == {
        k: r for k, (_, r) in refs.items()
    }
    if (release / "first-builds.json").exists():
        first = get(release / "first-builds.json")
        assert first["binaries"] == builds["binaries"] and first["sources"] == builds["sources"]
        for m in ("control", "both"):
            saved = get(release / f"0-{m}.json")
            assert (
                saved["inputs"] == digest(release / "inputs.json") and saved["binaries"] == builds["binaries"]
            )
            assert saved["build"]["parallel.py"] == get(backup / "engine.json")["sha256"]["parallel.py"]
    if (release / "builds.json").exists():
        assert get(release / "builds.json") == builds
    else:
        store(release / "builds.json", builds)
    verify_cache(inputs)
    shapes = q.polygons()
    decisions = [compare("both", shapes, inputs, builds)]
    passed = decisions[0]["passed"]
    if len(passed) == 1:
        decisions.append(compare(passed[0], shapes, inputs, builds))
    assert prepared() == builds
    store(release / "points-decision.json", decisions)
    print(now(), "FINISHED", decisions[-1]["eligible"], flush=True)


if __name__ == "__main__":
    if not __debug__ or sys.argv[1:] not in (["--check"], ["--run"], ["--after"]):
        raise SystemExit("Enable assertions and pass --check, --run or --after")
    builds = prepared()
    refs = references(pt)
    if sys.argv[1] == "--check":
        print(now(), "checked", builds["binaries"], flush=True)
        raise SystemExit(0)
    if sys.argv[1] == "--after":
        deadline = clock() + 18000
        while not (release / "inputs.json").exists():
            assert (root / "PAUSE").read_text() == release.name and clock() < deadline
            assert "Traceback (most recent call last)" not in (release / "cache.log").read_text()
            time.sleep(10)
        time.sleep(3)
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        main(builds, refs)
