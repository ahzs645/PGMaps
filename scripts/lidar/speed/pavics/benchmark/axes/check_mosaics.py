"""Time the same final CHM conversion with and without temporary DEFLATE."""

from pathlib import Path
from tempfile import TemporaryDirectory
import fcntl
import hashlib
import os
import runpy
import shutil
import time

from cache_dense import guard, ids, pt, queue, root, trial, base
import checked_mosaic as cm
from outlines import polygons


def compare():
    guard()
    assert pt.read(root / "summary.json")["phase"] == "paused"
    shapes = polygons()
    src = base / "app/canopy_only.py"
    test = trial / "app/canopy_only.py"
    assert (
        src.read_text().replace(
            "compress='deflate', predictor=3, SPARSE_OK=", "compress='none', SPARSE_OK="
        )
        == test.read_text()
    )
    variants = {"deflate": cm.mosaic_in_windows, "plain": runpy.run_path(str(test))["mosaic_in_windows"]}
    results = []
    for i in ids:
        table = pt.metadata(pt.plan(i)["tiles"])
        ref = pt.dest(i)
        job = pt.read(ref / "run.json")
        assert pt.sha(ref / "chm.tif") == job["sha256"]
        assert hashlib.sha256(shapes[i].wkb).hexdigest() == pt.plan(i)["geometry_digest"]
        with TemporaryDirectory(dir=trial) as tmp:
            d = Path(tmp)
            for directory in ["tiles", "receipts"]:
                (d / directory).mkdir()
                for k in table:
                    f = pt.tilefile(ref, k) if directory == "tiles" else pt.receipt(ref, k)
                    os.link(f, d / directory / f.name)
            for index, name in enumerate(["deflate", "plain", "plain", "deflate"]):
                assert (root / "PAUSE").read_text() == trial.name
                assert (
                    shutil.disk_usage(root).free
                    > job["mosaic"]["width"] * job["mosaic"]["height"] * 4 + 200e9
                )
                cm.mosaic_in_windows = variants[name]
                tic = time.monotonic()
                actual = cm.assemble(i, shapes[i], table, d, d / "work", queue.fmt)
                elapsed = time.monotonic() - tic
                assert actual["sha256"] == job["sha256"] == pt.sha(d / "chm.tif")
                assert actual["mosaic"] == {k: v for k, v in job["mosaic"].items() if k != "bem_filled"}
                assert all(
                    (list(v) if k == "shape" else v) == job["verification"][k] for k, v in actual["verification"].items() if k != "seconds"
                )
                row = dict(
                    i=i,
                    index=index,
                    method=name,
                    tiles=len(table),
                    sha256=actual["sha256"],
                    assembly=actual["mosaic_seconds"],
                    elapsed=elapsed,
                )
                results.append(row)
                print(pt.now(), "matched", i, name, round(elapsed, 3), row["assembly"], flush=True)
                (d / "chm.tif").unlink()
    pt.save(trial / "mosaics.json", dict(rows=results, source=pt.sha(test)))
    print(
        "mosaics passed",
        {n: round(sum(r["elapsed"] for r in results if r["method"] == n), 3) for n in variants},
    )


if __name__ == "__main__":
    start = time.monotonic()
    while pt.read(root / "summary.json")["phase"] != "paused":
        assert (root / "PAUSE").read_text() == trial.name and time.monotonic() - start < 7200
        time.sleep(5)
    with (trial / "bench.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        compare()
