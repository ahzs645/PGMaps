"""Install the tested on-demand product tools or stage a verified immutable match, without a restart."""

import argparse
import csv
import ctypes
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import sys
from tempfile import TemporaryDirectory

PINS = {
    "products.py": "58e8a8dcab3dbdf5dfc87110fb32b6ea69b36f4cc7d8fc5b0e95781c8d2bfbf0",
    "compare_products.py": "04cf04f5a6c4e6217bf6eed8fecea3bd4fd01d58dd484d58712f527ff11a04d5",
    "derive.py": "63fb9c7cde4269845d1d57be66120283e6da2cd39f3c0f5c6a399a84514ce831",
}
LAYERS = {"slope_pct", "hillshade", "slope_class", "chm_class"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def validate(a, b):
    for item in (a, b):
        require(
            item["tiles"] == 128 and item["areas"] >= 2 and item["low"] >= 80_000_000,
            "Batch too small",
        )
        require(
            set(item["errors"])
            == {f"{i}_{k}" for i in ("stored", "paired") for k in LAYERS}
            and not any(item["errors"].values()),
            "Raster mismatch",
        )
        require(all(item["totals"][k] > 0 for k in LAYERS), "Empty raster")
        for old, new in (("separate", "shared"), ("copy", "link")):
            for suffix in ("", "_cpu"):
                x, y = (item["seconds"][k + suffix] for k in (old, new))
                require(math.isfinite(x) and 0 < y < x, "No measured improvement")
    require(a["seconds"] != b["seconds"], "Repeated comparison")
    for k in ("points", "low", "high", "areas", "totals", "gdal"):
        require(a[k] == b[k], "Different batch")


def publish(folder, dest):
    # Linux rename with RENAME_NOREPLACE. Never replace a concurrently created directory.
    fn = ctypes.CDLL(None, use_errno=True).renameat2
    if fn(-100, os.fsencode(folder), -100, os.fsencode(dest), 1):
        code = ctypes.get_errno()
        raise OSError(code, os.strerror(code), dest)


def install(root, source):
    require(
        (source / "paired.log").read_text().strip() == "completed", "Trials incomplete"
    )
    rows = []
    for run in ("forward", "reverse"):
        text = (source / (run + ".log")).read_text()
        rows.append(json.loads(text[text.index('{\n "tiles"') :]))
    validate(*rows)
    target = root / "product-tools-v1"
    with TemporaryDirectory(dir=root) as temp:
        stage = Path(temp) / "tools"
        stage.mkdir()
        for name, h in PINS.items():
            shutil.copyfile(source / name, stage / name)
            require(
                hashlib.sha256((stage / name).read_bytes()).hexdigest() == h,
                "Changed benchmark files",
            )
        (stage / "evidence.json").write_text(json.dumps(rows, indent=2))
        publish(stage, target)
    print("Installed", target)


def share(root, source_id, target_id, apply):
    tools = root / "product-tools-v1"
    validate(*json.loads((tools / "evidence.json").read_bytes()))
    engine = json.loads((root / "engine.json").read_bytes())
    require(
        engine["release"] == "budget-gavfs334", "Review the new release before sharing"
    )
    sys.path[:0] = [str(root / "releases" / engine["release"] / "app"), str(root)]
    import parallel as q

    require(
        q.R == root and q.release_hashes() == engine["sha256"], "Unexpected controller"
    )
    src, dest = q.dest(source_id), q.dest(target_id)
    with (root / "areas.csv").open(encoding="utf-8-sig") as f:
        status = {int(a["oa_id"]): a["status"] for a in csv.DictReader(f)}
    require(
        status[source_id] == "complete"
        and status[target_id] == "queued"
        and not dest.exists(),
        "Not eligible",
    )
    record = q.read(src / "run.json")
    require(
        record["state"] == "complete"
        and record["plan_sha256"] == q.sha(root / "plans" / f"{source_id}.json")
        and record["sha256"] == q.sha(src / "chm.tif"),
        "Incomplete source",
    )
    left = q.metadata(q.plan(source_id)["tiles"])
    right = q.metadata(q.plan(target_id)["tiles"])
    eligible = []
    for s, t in right.items():
        if s not in left or left[s]["signature"] != t["signature"]:
            continue
        file = q.tilefile(src, s)
        require(not file.is_symlink() and q.valid(src, s, t), "Invalid source receipt")
        eligible.append((s, t, file))
    require(eligible, "No matching tiles")
    print(
        "Matched",
        len(eligible),
        "tiles",
        sum(file.stat().st_size for _, _, file in eligible),
        "bytes",
    )
    with TemporaryDirectory(dir=tools) as temp:
        stage = Path(temp) / "area"
        (stage / "tiles").mkdir(parents=True)
        for s, t, file in eligible:
            target = q.tilefile(stage, s)
            os.link(file, target)
            q.record(
                stage,
                t,
                "same grid, flight and borders",
                original_path=str(file),
                storage="hardlink",
            )
            require(
                q.valid(stage, s, t)
                and q.read(q.receipt(stage, s))["sha256"]
                == q.read(q.receipt(src, s))["sha256"]
                and target.samefile(file),
                "Linked tile verification failed",
            )
        if apply:
            require(
                target_id not in q.read(root / "summary.json")["active_ids"],
                "Area became active",
            )
            publish(stage, dest)
            print(
                "Published",
                dest,
                "verified",
                all(q.valid(dest, s, t) for s, t, _ in eligible),
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--install", type=Path)
    group.add_argument("--share", type=int, nargs=2, metavar=("SOURCE", "TARGET"))
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if not __debug__ or len(os.sched_getaffinity(0)) != 1:
        parser.error("Use one assigned CPU with assertions enabled")
    if args.install:
        install(Path.cwd(), args.install)
    else:
        share(Path.cwd(), *args.share, args.apply)
