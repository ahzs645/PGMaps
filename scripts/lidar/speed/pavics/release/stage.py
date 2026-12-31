"""Assemble a release from the binaries and policies that passed the dense trials."""

import fcntl
import os
import shutil
import subprocess
from pathlib import Path
from checkpoint import backup, digest, get, guard, now, prior, release, root, store
from decisions import choose


def replace_one(text, old, new):
    assert text.count(old) == 1, old
    return text.replace(old, new)


def stage():
    checked = get(release / "checkpoint.json")
    assert all(
        digest(root / name) == value == digest(backup / name) for name, value in checked["before"].items()
    )
    assert digest(release / "network.json") == get(release / "network_passed.json")["file"]
    net, pairs, sched = [
        get(release / name) for name in ("network.json", "paired_passed.json", "schedule_passed.json")
    ]
    decision = choose(net, pairs, sched)
    print("selected", decision, flush=True)
    assert (
        decision["reader"] == "new" or decision["transfers"] > 6 or decision["schedule"] == "dense"
    ), "Keep prior release"
    cfg = sched["settings"]
    assert cfg["control"] == digest(prior / "app/shared_workers.py")
    assert cfg["dense"] == digest(release / "tests/priority_workers.py")
    assert cfg["priority"] == digest(release / "tests/priority.py")
    assert pairs["summary"]["old_binary"] == digest(prior / "rust/rs_tile")
    assert pairs["summary"]["new_binary"] == digest(release / "candidate/rust/rs_tile")
    assert (
        digest(release / "candidate/rust/src/main.rs")
        == "e94a660ef8f05085234821c53c838b210bea53a63ea69b028c4778573d8ed66b"
    )
    assert (
        digest(prior / "rust/src/main.rs")
        == "a01753d36275bfdab053fc26209ab14b8b5a90736f802726584be56d1a3b06f0"
    )
    for row in sched["rounds"]:
        d = release / "timed" / str(row["id"]) / row["policy"] / "products"
        ref = root / "products" / f"OA-{row['id']:04d}"
        for t in row["tiles"]:
            key = t["sheet"]
            assert (
                digest(d / "tiles" / (key + "_bem_chm.tif"))
                == t["sha256"]
                == get(ref / "receipts" / (key + ".json"))["sha256"]
            )
        assert digest(d / "chm.tif") == checked["complete"][str(row["id"])]["chm"]
    mode = decision["schedule"]
    code = release / "app"
    code.mkdir(exist_ok=True)
    if mode == "dense":
        shutil.copy2(release / "tests/priority.py", code / "priority.py")
    else:
        assert not (code / "priority.py").exists()
    for path in (prior / "app").glob("*.py"):
        source = path.read_text()
        if path.name == "shared_workers.py":
            if mode == "dense":
                source = (release / "tests/priority_workers.py").read_text()
            source = replace_one(source, "TRANSFERS = 6", f"TRANSFERS = {decision['transfers']}")
            source = replace_one(
                source,
                "peak_transfers=self.peak_io,",
                "peak_transfers=self.peak_io,transfer_limit=TRANSFERS,",
            )
        elif path.name == "parallel.py" and mode == "dense":
            source = replace_one(source, "APP/'parallel.py']", "APP/'parallel.py',APP/'priority.py']")
        elif path.name == "production_tiles.py":
            # The shared workers have their own topology and scheduler. Leave out the
            # retired single-area implementation, which also has a stale transfer cap.
            source = source[: source.index("def compute(")]
            source = source[: source.index("def cpus(")] + source[source.index("def checktile(") :]
        source = "\n".join(line.rstrip() for line in source.rstrip().splitlines()) + "\n"
        compile(source, path.name, "exec")
        (code / path.name).write_text(source)
    rust = release / "rust"
    src = release / "candidate" / "rust" if decision["reader"] == "new" else prior / "rust"
    (rust / "src").mkdir(exist_ok=True, parents=True)
    for p in [src / "Cargo.toml", src / "Cargo.lock", src / "rs_tile", *list((src / "src").glob("*"))]:
        if p.is_file():
            shutil.copy2(p, rust / p.relative_to(src))
    assert digest(rust / "rs_tile") == decision["binary"]
    launcher = replace_one((backup / "start.sh").read_text(), prior.name, release.name)
    (release / "start.sh").write_text(launcher)
    subprocess.run(["sh", "-n", release / "start.sh"], check=True)
    viewer = replace_one(
        (backup / "report.py").read_text(),
        "{v['fetching']}/6 downloads",
        "{v['fetching']}/{v.get('transfer_limit',6)} downloads",
    )
    compile(viewer, "report.py", "exec")
    (release / "report.py").write_text(viewer)
    store(release / "selection.json", decision)


if __name__ == "__main__":
    with (root / "queue.lock").open("a") as lock:
        guard(lock)
        stage()
