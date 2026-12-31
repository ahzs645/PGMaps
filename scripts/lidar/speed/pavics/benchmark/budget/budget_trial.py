"""Replay the last, CPU-limited point trial with the same Rust build and data."""

import os
import shutil
import sys
import time

from checkpoint import digest, get, guard, now, release, root, store
from stage_pool import check, inputs, previous, prior


def prepare():
    check()
    original = get(prior / "engine.json")
    for name in ("app", "rust"):
        shutil.copytree(prior / name, release / name)
    (release / "candidate.py").replace(release / "app/parallel.py")
    for name in (
        "checkpoint.py",
        "cache_points.py",
        "range_checkpoint.py",
        "points_decision.py",
        "inputs.json",
        "activate_release.py",
        "points_trial.py",
    ):
        assert digest(prior / name) == original["validation"][name]
        if name == "checkpoint.py":
            assert digest(release / name) == digest(prior / name)
        elif name == "points_trial.py":
            # Reuse all product, intermediate and receipt checks with the new group width.
            text = (prior / name).read_text()
            check_width = 'value["threads"] == 4'
            assert text.count(check_width) == 1
            (release / name).write_text(text.replace(check_width, 'value["threads"] == q.THREADS'))
        else:
            shutil.copy2(prior / name, release / name)
    shutil.copy2(prior / "decisions.py", release / "decisions.py")
    print(now(), "prepared")


def compare(old, new):
    assert old["build"] == get(prior / "engine.json")["sha256"]
    assert new["build"] == {**old["build"], "parallel.py": digest(release / "app/parallel.py")}
    assert len(old["hashes"]) == 32 and len(old["products"]) == 2
    for k in ("block", "mode", "inputs", "flags", "binaries", "hashes", "products"):
        assert old[k] == new[k], k
    assert new["peak"] <= 10 and new["account_mean"] <= 10 and new["rss"] < 80
    assert new["seconds"] < old["seconds"] and new["tiles_s"] < old["tiles_s"]
    fields = (
        "seconds",
        "tiles_s",
        "peak",
        "rss",
        "cpu",
        "account_mean",
        "account_peak",
        "throttled",
        "samples",
    )
    return dict(
        previous=previous,
        controller=new["build"]["parallel.py"],
        binary=new["build"]["rs_tile"],
        baseline={k: old[k] for k in fields},
        candidate={k: new[k] for k in fields},
        identical_tiles=len(new["hashes"]),
        identical_areas=len(new["products"]),
        inputs=new["inputs"],
        reference=digest(prior / "3-both.json"),
        replay=digest(release / "replay.json"),
    )


def run():
    import points_trial as trial
    import cache_points

    q = trial.q
    check()
    cache_points.previous = previous
    assert (q.WORKERS, q.THREADS, q.CPU_CEILING) == (10, 1, 10)
    assert q.APP == release / "app" and q.B == release / "rust/rs_tile"
    assert not trial.pt.RAM_BUDGET and not q.match
    assert all(os.environ[k] == "1" for k in trial.SWITCHES)
    assert get(prior / "engine.json")["validation"]["3-both.json"] == digest(prior / "3-both.json")
    ref = get(prior / "3-both.json")
    assert q.release_hashes() == {**ref["build"], "parallel.py": digest(q.APP / "parallel.py")}
    q.bind_cpus([int(c) for group in ref["groups"] for c in group.split(",")])
    groups = q.cpus()
    assert len(groups) == len(set(groups)) == 10 and all("," not in slot for slot in groups)
    assert get(release / "cache_ready.json")["files"] == 32
    print(now(), "groups", groups, flush=True)
    row = trial.run(3, "both", groups, q.polygons(), inputs(), dict(binaries=ref["binaries"]))
    store(release / "replay.json", row)
    summary = compare(ref, row)
    store(release / "budget-results.json", summary)
    print(now(), "PASS", summary["candidate"])


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Use assertions")
    if sys.argv[1:] == ["--prepare"]:
        prepare()
    elif sys.argv[1:] == ["--after"]:
        deadline = time.monotonic() + 7200
        while not (release / "cache_ready.json").exists() or get(root / "summary.json")["phase"] != "paused":
            check()
            assert time.monotonic() < deadline and "Traceback" not in (release / "cache.log").read_text()
            time.sleep(5)
        time.sleep(3)
        with (root / "queue.lock").open("a") as lock:
            guard(lock, baseline=prior)
            run()
    else:
        raise SystemExit("Use --prepare or --after")
