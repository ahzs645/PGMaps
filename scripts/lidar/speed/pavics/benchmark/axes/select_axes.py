"""Prepare an isolated app and validate it. No production file is replaced here."""

import fcntl
import subprocess
import sys
import time
from cache_dense import trial, root, base, pt, guard
from choose_axes import choose


def configure():
    guard()
    assert pt.read(root / "summary.json")["phase"] == "paused"
    inputs, pairs, mosaics = [pt.read(trial / f) for f in ("inputs.json", "paired.json", "mosaics.json")]
    chosen = choose(inputs, pairs, mosaics)
    print(pt.now(), "selected", chosen, flush=True)
    assert any(chosen[k] for k in ("cache_utm", "direct", "plain")), "Retain prior release"
    assert pairs["rows"][0]["old_binary"] == pt.sha(base / "rust/rs_tile")
    assert chosen["binary"] == pt.sha(trial / "rust/rs_tile")
    assert all(r["sha256"] == pt.read(pt.dest(r["i"]) / "run.json")["sha256"] for r in mosaics["rows"])
    code = trial / "app"
    source = (trial / "template/production_tiles.py").read_text()
    source = source.replace("CACHE_UTM = True", f"CACHE_UTM = {chosen['cache_utm']}")
    source = source.replace("DIRECT_RETURNS = True", f"DIRECT_RETURNS = {chosen['direct']}")
    if not chosen["ram"]:
        source = source.replace("RAM_BUDGET = 16 * 2**30", "RAM_BUDGET = 0")
    (code / "production_tiles.py").write_text(source)
    if not chosen["plain"]:
        (code / "canopy_only.py").write_bytes((base / "app/canopy_only.py").read_bytes())
    for path in code.glob("*.py"):
        compile(path.read_bytes(), str(path), "exec")
    pt.save(trial / "selection.json", chosen)


if __name__ == "__main__":
    deadline = time.monotonic() + 5 * 3600
    while not all((trial / n).exists() for n in ("inputs.json", "paired.json", "mosaics.json")):
        assert (root / "PAUSE").read_text() == trial.name and time.monotonic() < deadline
        assert not any(
            "Traceback" in (trial / f).read_text() for f in ("cache.log", "paired.log", "mosaic.log")
        )
        time.sleep(5)
    with (root / "queue.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        configure()
    subprocess.run([sys.executable, "-Bu", trial / "bench/verify_areas.py"], check=True)
