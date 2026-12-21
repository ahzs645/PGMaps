"""If the higher limits lose, retire this test's pause marker and restart the pinned queue once."""

import subprocess
from checkpoint import backup, digest, get, guard, release, root
from cache_smt import baseline, cache, previous
from smt_decision import ORDER, choose


def resume():
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        assert digest(root / "engine.json") == previous and not cache.exists()
        proof = get(release / "checkpoint.json")
        for name, h in proof["before"].items():
            assert digest(root / name) == digest(backup / name) == h
        rows = [get(release / f"block-{i}-{n}.json") for i, seq in enumerate(ORDER) for n in seq]
        assert all(r["inputs"] == digest(release / "inputs.json") for r in rows)
        result = choose(rows)
        assert get(release / "decision.json") == result and result["threads"] == 40
        assert rows[0]["build"] == get(root / "engine.json")["sha256"]
        assert not (release / "drain-request").exists()
        (root / "PAUSE").replace(release / "drain-request")
    with (root / "queue.log").open("a") as log:
        p = subprocess.Popen(
            ["sh", "start.sh"],
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    print("Restarted", baseline.name, p.pid, flush=True)


if __name__ == "__main__":
    resume()
