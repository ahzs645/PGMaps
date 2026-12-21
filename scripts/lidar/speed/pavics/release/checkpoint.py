"""Verify and save the paused queue before switching releases. Run inside a fresh release."""

import fcntl
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
import os
import shutil
import sys

release = Path(__file__).resolve().parent
root = release.parents[1]
prior = root / "releases" / "dense-QBGbu1tB"
backup = release / "previous"
files = (
    "start.sh",
    "README.md",
    "engine.json",
    "report.py",
    "summary.json",
    "live.json",
    "areas.csv",
    "queue.json",
)


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(4 * 1024**2), b""):
            h.update(chunk)
    return h.hexdigest()


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def get(path):
    return json.loads(path.read_bytes())


def store(path, record):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(record, indent=1) + "\n")
    temp.replace(path)


def guard(lock, *, baseline=prior):
    if not __debug__ or root != Path.cwd() or release.parent != root / "releases":
        raise SystemExit("Run from the workspace root with assertions enabled")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    assert (root / "PAUSE").read_text() == release.name
    assert get(root / "summary.json")["phase"] == "paused"
    assert get(root / "engine.json")["release"] == baseline.name
    assert digest(root / "engine.json") == digest(baseline / "engine.json")
    assert digest(root / "start.sh") == digest(baseline / "start.sh")
    assert not (release / "activated.json").exists()


def collect(*, baseline=prior, expected_issues=None):
    sys.path.insert(0, str(baseline / "app"))
    import parallel as queue

    assert queue.APP == baseline / "app" and queue.release_hashes() == get(root / "engine.json")["sha256"]
    backup.mkdir(exist_ok=True)
    for name in files:
        if not (backup / name).exists():
            shutil.copy2(root / name, backup / name)
        assert digest(backup / name) == digest(root / name), name
    complete, partial, n = {}, {}, 0
    for i, spec in queue.specs.items():
        dest = queue.dest(i)
        record = dest / "run.json"
        if record.exists():
            result = get(record)
            chm = dest / "chm.tif"
            assert result["spec"] == spec and result["plan_sha256"] == digest(root / "plans" / f"{i}.json")
            assert result["bytes"] == chm.stat().st_size and result["sha256"] == digest(chm), i
            complete[str(i)] = dict(run=digest(record), chm=result["sha256"], state=result["state"])
            n += spec["tiles"]
        elif dest.exists():
            by = queue.metadata(queue.plan(i)["tiles"])
            for receipt in (dest / "receipts").glob("*.json"):
                key = receipt.stem
                assert queue.valid(dest, key, by[key])
                partial.setdefault(str(i), {})[key] = digest(receipt)
    status = get(backup / "summary.json")
    assert n == status["checked_tile_entries"] and not status["active_ids"]
    assert len(complete) == status["verified"] + status["no_points_inside"]
    expected_issues = expected_issues or {}
    assert status["failures"] == len(expected_issues) and status["issues"] == expected_issues
    assert not complete.keys() & expected_issues.keys()
    snapshot = dict(
        utc=now(),
        complete=complete,
        partial=partial,
        tiles=n,
        before={name: digest(backup / name) for name in files},
    )
    store(release / "checkpoint.json", snapshot)
    print(now(), "checkpoint passed", len(complete), n, sum(map(len, partial.values())))


if __name__ == "__main__":
    with (root / "queue.lock").open("a") as lock:
        guard(lock)
        collect()
