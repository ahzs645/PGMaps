"""Exercise the selected production controller in isolation, including RAM spill and readback."""

from pathlib import Path
import concurrent.futures as pool
import fcntl
import json
import os
import hashlib
import shutil
import sys
import tempfile
import time
from choose_axes import choose

trial = Path(__file__).resolve().parents[1]
root = trial.parents[1]
prior = root / "releases/pipeline-qo7Klnu4"
assert __debug__ and root == Path.cwd()
sys.path.insert(0, str(trial / "app"))
import parallel as q
import shared_workers as sw
import production_tiles as pt
import checked_mosaic as cm
from outlines import polygons


def cached(t, d):
    assert (d / "download.ok").read_text() == t["filename"]
    return pt.validate_source(t, d / "source.laz", time.time())


def main():
    chosen = pt.read(trial / "selection.json")
    assert chosen == choose(
        *(pt.read(trial / name) for name in ("inputs.json", "paired.json", "mosaics.json"))
    )
    assert q.APP == trial / "app" and q.B == trial / "rust/rs_tile" and pt.sha(q.B) == chosen["binary"]
    assert (pt.CACHE_UTM, pt.DIRECT_RETURNS, pt.RAM_BUDGET) == (
        chosen["cache_utm"],
        chosen["direct"],
        16 * 2**30 if chosen["ram"] else 0,
    )
    assert pt.sha(q.APP / "canopy_only.py") == (
        pt.read(trial / "mosaics.json")["source"]
        if chosen["plain"]
        else pt.sha(prior / "app/canopy_only.py")
    )
    assert (root / "PAUSE").read_text() == trial.name and pt.read(root / "summary.json")[
        "phase"
    ] == "paused"
    assert q.job.check_format(q.fmt) == pt.read(root / "engine.json")["format"]
    build = q.release_hashes()
    assert set(build) >= {p.name for p in q.APP.glob("*.py")}
    for n in ("area_products_job.py", "area_rs_job.py", "outlines.py", "sources.py"):
        assert build[n] == pt.read(root / "engine.json")["sha256"][n]
    groups = q.cpus()
    assert len(groups) == 10 and len({c for g in groups for c in g.split(",")}) == 40 and sw.TRANSFERS == 6
    assert sw.decode is pt.decode and sw.produce is pt.produce
    sw.fetch = cached
    sw.event = lambda *a, **kw: print(pt.now(), a, kw, flush=True)
    shapes = polygons()
    results = []
    for i in (543, 364, 402):
        file = trial / f"verified-{i}.json"
        if file.exists():
            signed = pt.read(file)
            assert signed["build"] == build and signed["selection"] == chosen
            results.append(signed)
            continue
        plan = pt.plan(i)
        table = pt.metadata(plan["tiles"])
        assert hashlib.sha256(shapes[i].wkb).hexdigest() == plan["geometry_digest"]
        ref = pt.dest(i)
        job = pt.read(ref / "run.json")
        with tempfile.TemporaryDirectory(dir=trial) as tmp:
            out = Path(tmp) / "products"
            (out / "tiles").mkdir(parents=True)
            work = Path(tmp) / "scratch"
            for k, t in table.items():
                assert pt.valid(ref, k, t)
                (work / k).mkdir(parents=True)
                src = trial / "inputs" / str(i) / k
                assert (src / "download.ok").read_text() == t["filename"]
                os.link(src / "source.laz", work / k / "source.laz")
                (work / k / "download.ok").write_text(t["filename"])
            cap = sw.Capacity(groups)
            cap.put(i, total=len(table), phase="tiles")
            cap.sample()
            peak = 0
            tic = time.monotonic()
            print(pt.now(), "start", i, flush=True)
            try:
                with pool.ThreadPoolExecutor(1) as p:
                    f = p.submit(sw.run_tiles, i, table, out, work, cap, lambda *a, **kw: None)
                    while not f.done():
                        pool.wait([f], timeout=2)
                        cap.sample()
                        peak = max(peak, cap.view()["rss_GiB"])
                    f.result()
            finally:
                cap.close()
            elapsed = round(time.monotonic() - tic, 3)
            assert not cap.fault and cap.peak <= 10 and cap.peak_io <= 6 and peak < 96
            assert not cap.returns.files and cap.returns.reserved == 0 and cap.returns.peak <= pt.RAM_BUDGET
            rows = []
            for k, t in table.items():
                a = pt.read(pt.receipt(out, k))
                b = pt.read(pt.receipt(ref, k))
                assert pt.valid(out, k, t) and a["sha256"] == b["sha256"] == pt.sha(pt.tilefile(ref, k))
                assert a["engine_release"] == trial.name and a["utm_cache"] == chosen["cache_utm"]
                assert all(
                    a[key] == b[key] for key in ("cells", "neighbour_returns", "returns", "signature")
                )
                rows.append(
                    {
                        key: a[key]
                        for key in (
                            "sheet",
                            "returns",
                            "scratch",
                            "sha256",
                            "read_s",
                            "products_s",
                            "load_s",
                            "dump_s",
                        )
                    }
                )
            r = cm.assemble(i, shapes[i], table, out, work, q.fmt)
            assert r["sha256"] == job["sha256"] == pt.sha(ref / "chm.tif") == pt.sha(out / "chm.tif")
            assert r["mosaic"] == {k: v for k, v in job["mosaic"].items() if k != "bem_filled"} and all(
                (list(v) if k == "shape" else v) == job["verification"][k] for k, v in r["verification"].items() if k != "seconds"
            )
            result = dict(
                id=i,
                tiles=rows,
                build=build,
                selection=chosen,
                sha256=r["sha256"],
                seconds=elapsed,
                assembly=r["mosaic_seconds"],
                peak=cap.peak,
                rss=peak,
                reserved=cap.returns.peak,
            )
            pt.save(file, result)
            print(
                pt.now(),
                "verified",
                i,
                len(rows),
                "elapsed",
                elapsed,
                "RAM tiles",
                sum(t["scratch"] == "ram" for t in rows),
                "peak GiB",
                peak,
                flush=True,
            )
            results.append(result)
    assert sum(len(r["tiles"]) for r in results) == 59
    modes = {t["scratch"] for r in results for t in r["tiles"]}
    assert modes == ({"ram", "disk"} if chosen["ram"] else {"disk"})
    pt.save(trial / "areas_passed.json", dict(results=results, build=build))
    print(pt.now(), "ALL AREAS PASSED", flush=True)


if __name__ == "__main__":
    with (root / "queue.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main()
