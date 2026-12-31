"""Wait for the complete decision, validate, then restart exactly once."""

from pathlib import Path
import subprocess
import sys
import time

from checkpoint import digest, get, now, release, root
from cache_points import previous
from points_decision import FLAGS, SWITCHES


def resume():
    assert __debug__ and Path.cwd() == root and digest(root / "engine.json") == previous
    deadline = time.monotonic() + 43200
    while not (release / "points-decision.json").is_file():
        assert (
            root / "PAUSE"
        ).read_text() == release.name and time.monotonic() < deadline
        for log in ("cache.log", "trial.log"):
            assert (
                "Traceback (most recent call last)" not in (release / log).read_text()
            )
        time.sleep(10)
    time.sleep(3)
    for flag in ("--check", "--apply"):
        print(now(), flag, flush=True)
        subprocess.run(
            [sys.executable, "-Bu", release / "activate_points.py", flag], check=True
        )
    data = get(release / "points-results.json")
    assert data["mode"] != "control"
    active = release
    assert get(root / "engine.json")["release"] == active.name
    assert digest(root / "engine.json") == digest(active / "engine.json")
    assert digest(root / "start.sh") == digest(active / "start.sh")
    assert digest(active / "rust/rs_tile") == data["builds"]["binaries"][1]
    assert digest(active / "app/parallel.py") == data["builds"]["controller"]
    assert get(active / "selection.json")["compute_budget"] == dict(
        workers=2, threads=4, cpu_ceiling=10
    )
    for name, v in zip(SWITCHES, FLAGS[data["mode"]]):
        assert f"export {name}={v}" in (root / "start.sh").read_text().splitlines()
    assert (
        not (root / "PAUSE").exists()
        and (release / "drain-request").read_text() == release.name
    )
    with (root / "queue.log").open("a") as log:
        child = subprocess.Popen(
            ["sh", "start.sh"],
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    print(now(), "RESUMED", active.name, child.pid, flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Enable assertions")
    resume()
