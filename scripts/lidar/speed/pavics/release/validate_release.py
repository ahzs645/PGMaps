"""Exercise the selected release in isolation before any launcher is changed."""

import os
from pathlib import Path
import sys
import tempfile
import threading
from unittest.mock import patch
from types import SimpleNamespace
from checkpoint import backup, digest, get, guard, now, release, root, store

sys.path.insert(0, str(release / "app"))
import parallel as q
import shared_workers as sw
import production_tiles as tiles
import checked_mosaic as cm
import canopy_only


def validate():
    assert all(
        Path(m.__file__).parent == release / "app"
        for m in (q, sw, tiles, cm, canopy_only)
    )
    assert cm.mosaic_in_windows is canopy_only.mosaic_in_windows
    assert q.B == tiles.B == release / "rust/rs_tile"
    selection = get(release / "selection.json")
    assert digest(q.B) == selection["binary"]
    build = q.release_hashes()
    old = get(backup / "engine.json")
    for name in ("sources.py", "outlines.py", "area_products_job.py", "area_rs_job.py"):
        assert build[name] == old["sha256"][name]
    assert q.job.check_format(q.fmt) == old["format"]
    assert set(build) >= {p.name for p in (release / "app").glob("*.py")}
    assert (
        q.run_tiles is sw.run_tiles
        and sw.decode is tiles.decode
        and sw.produce is tiles.produce
    )
    assert sw.TRANSFERS == selection["transfers"]
    if selection["schedule"] == "dense":
        import priority

        assert Path(priority.__file__).parent == release / "app"
        assert build["priority.py"] == digest(release / "tests/priority.py")
    slots = q.cpus()
    workers, threads = q.WORKERS, q.THREADS
    assert (workers, threads, q.CPU_CEILING) == (2, 4, 10)
    assert selection["compute_budget"] == dict(workers=2, threads=4, cpu_ceiling=10)
    assert len(os.sched_getaffinity(0)) <= q.CPU_CEILING
    assert len(slots) == workers and all(len(s.split(",")) == threads for s in slots)
    assert len({n for s in slots for n in s.split(",")}) == workers * threads
    cap = q.BudgetedCapacity(slots)
    finished = threading.Event()
    with patch.object(sw, "event"):
        try:
            cap.put(1, name="large", total=1161, phase="tiles")
            assert not cap.allow_next({1}, True)
            cap.put(1, name="large", total=1161, phase="mosaic and readback")
            cap.put(2, name="next", total=734, phase="checking")
            assert cap.allow_next({1}, True) and cap.prefetch_only(2)
            assert cap.submit(2, lambda cpu: cpu) is None
            handles = [
                cap.submit(2, finished.wait, 20, network=True)
                for _ in range(sw.TRANSFERS)
            ]
            assert all(handles) and cap.submit(2, lambda: None, network=True) is None
            assert (
                cap.view()["fetching"] == cap.view()["transfer_limit"] == sw.TRANSFERS
            )
            finished.set()
            assert all(h.result() for h in handles)
            cap.forget(1)
            assert cap.submit(2, lambda cpu: cpu).result() in slots
            for _ in range(5):
                cap.adjust(92, 256, 30, 1e12)
            assert cap.limit == workers - 1
            cap.adjust(97, 256, 30, 1e12)
            assert cap.hold and cap.submit(2, lambda cpu: cpu) is None
            for _ in range(5):
                cap.adjust(40, 256, 30, 1e12)
            assert not cap.hold and cap.limit == workers
            cap.observe_account(0, {1: 0})
            cap.observe_account(60, {1: 550})
            assert cap.limit == 1 and not cap.hold
            cap.observe_account(120, {1: 1160})
            assert cap.hold and cap.submit(2, lambda cpu: cpu) is None
            for offset in range(1, 7):
                cap.adjust(40, 256, 30, 1e12)
                cap.observe_account(180 + offset, {1: 1160})
            assert not cap.hold and cap.limit == workers
            with tempfile.TemporaryDirectory(dir=release) as tmp:
                p = Path(tmp)
                t = q.plan(312)["tiles"][0]
                with (
                    patch.object(tiles, "event"),
                    patch.object(tiles.time, "sleep"),
                    patch.object(
                        tiles.subprocess,
                        "run",
                        return_value=SimpleNamespace(
                            returncode=56, stdout="200 0", stderr="reset"
                        ),
                    ) as call,
                ):
                    try:
                        tiles.fetch(t, p)
                    except OSError:
                        pass
                    else:
                        raise AssertionError("a reset was marked complete")
                    assert call.call_count == 4 and not list(p.iterdir())
        finally:
            finished.set()
            cap.close()
    store(
        release / "smoke_passed.json",
        dict(utc=now(), build=build, format=old["format"], peak=cap.peak_io),
    )
    print(
        now(),
        "verified pinned modules, writer, worker limit, transfers, throttling, retries and prefetch",
        selection,
    )


if __name__ == "__main__":
    with (root / "queue.lock").open("a") as lock:
        guard(lock)
        validate()
