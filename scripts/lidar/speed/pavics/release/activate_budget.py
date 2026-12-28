"""Validate a drained queue, then switch controllers without replacing area data."""

import subprocess
import sys

from checkpoint import backup, collect, digest, get, guard, now, release, root, store
from stage_pool import cache, check, inputs, previous, prior
from budget_trial import compare
from range_checkpoint import issues


def discard_cache():
    files = inputs()
    if not cache.exists():
        return
    assert not cache.is_symlink() and {p.name for p in cache.iterdir()} <= files.keys()
    for d in cache.iterdir():
        assert d.is_dir() and not d.is_symlink()
        item = files[d.name]
        for name in ("source.laz", "download.ok"):
            p = d / name
            assert not p.is_symlink()
            if p.exists():
                assert p.stat().st_nlink == 1
                if name == "source.laz":
                    assert digest(p) == item["sha256"]
                else:
                    assert p.read_text() == item["file"]
                p.unlink()
        d.rmdir()
    cache.rmdir()


def activate_budget():
    from activate_release import activate, queue

    old = get(prior / "engine.json")
    cp = get(release / "checkpoint.json")
    for name, h in cp["before"].items():
        assert digest(backup / name) == digest(root / name) == h
    assert digest(backup / "engine.json") == previous
    assert digest(prior / "3-both.json") == old["validation"]["3-both.json"]
    assert digest(prior / "selection.json") == old["validation"]["selection.json"]
    assert get(root / "summary.json")["issues"] == issues
    assert queue.APP == release / "app"
    assert queue.job.check_format(queue.fmt) == old["format"]
    assert (queue.WORKERS, queue.THREADS, queue.CPU_CEILING) == (10, 1, 10)
    assert len(queue.cpus()) == 10
    replay = get(release / "replay.json")
    result = compare(get(prior / "3-both.json"), replay)
    assert result == get(release / "budget-results.json")
    assert queue.release_hashes() == replay["build"]
    assert all(digest(release / "rust" / n) == h for n, h in old["rust_sources"].items())
    for i, row in cp["complete"].items():
        assert digest(queue.dest(int(i)) / "run.json") == row["run"]
    for i, receipts in cp["partial"].items():
        d = queue.dest(int(i))
        by = queue.metadata(queue.plan(int(i))["tiles"])
        for k, h in receipts.items():
            assert digest(queue.receipt(d, k)) == h and queue.valid(d, k, by[k])

    # Pin this reviewed snapshot. A refreshed index requires another audit.
    assert (
        digest(release / "completed.json")
        == "68df8014b46206a40f5f4ee23631ec19fd9fb68de88b6c63c658c44c68059586"
    )
    assert digest(release / "faib.json") == "b738e36ef65431ab1471d8fe1f57df16104869660807fcfa255f9210861f824c"
    matches = get(release / "faib.json")["areas"]
    assert list(matches) == ["47"] and len(matches["47"]["products"]) == queue.specs[47]["tiles"] == 98
    selection = get(prior / "selection.json")
    selection.update(
        compute_budget=dict(workers=10, threads=1, cpu_ceiling=10),
        budget_trial=digest(release / "budget-results.json"),
        deferred_faib={i: len(entry["products"]) for i, entry in matches.items()},
    )
    store(release / "selection.json", selection)
    launch = (backup / "start.sh").read_text()
    assert launch.count(prior.name) == 1
    (release / "start.sh").write_text(launch.replace(prior.name, release.name))
    subprocess.run(["sh", "-n", release / "start.sh"], check=True)
    assert digest(root / "report.py") == "d5b75b59c73d2940c6a3717b46d980ec7102a1e2f7f27ad5030fc5db2ef0888c"
    text = (backup / "README.md").read_text()
    text = (
        text.replace(prior.name, release.name)
        .replace("two four-thread Rust workers", "up to ten single-thread Rust workers")
        .replace("two workers of four threads", "ten single-thread workers")
        .replace("2 workers of 4 threads each", "up to ten single-thread workers")
    )
    note = (
        "The scheduler reduces new starts at 9.8 estimated cores and holds them at ten. "
        "It checks the account over a rolling minute.\n\n"
        "Stuart - Nechako (TSN) runs first, including its retry pass. See priority_pending_ids in summary.json.\n\n"
        "Landslide (OA-0047) is deferred because all 98 input sheets have a matching FAIB canopy listing. "
        "Partial matches stay queued. To include deferred areas, create an empty `INCLUDE_FAIB` "
        "in this directory before the next controlled restart. A verified `no_data` "
        "record means no valid cell inside the boundary and is already finished.\n\n"
    )
    (release / "README.md").write_text(text.replace("Open **areas.csv**", note + "Open **areas.csv**"))
    (release / "REPORT.md").write_text(
        f"# CPU budget comparison\n\nOn 32 cached inputs the previous schedule took "
        f"{result['baseline']['seconds']} s and the new one took {result['candidate']['seconds']} s. "
        "Hashes matched for intermediates, tiles and both mosaics. See [measurements](budget-results.json) "
        f"and the [previous Rust comparison](../{prior.name}/REPORT.md).\n"
    )
    evidence = (
        "checkpoint.py",
        "checkpoint.json",
        "activate_release.py",
        "activate_budget.py",
        "stage_pool.py",
        "check_faib.py",
        "budget_trial.py",
        "budget-results.json",
        "replay.json",
        "faib.json",
        "selection.json",
        "start.sh",
        "report.py",
        "make_notebook.py",
    )
    manifest = dict(
        old,
        release=release.name,
        sha256=replay["build"],
        started=now(),
        previous_sha256=previous,
        validation={n: digest(release / n) for n in evidence},
    )
    assert queue.faib_deferrals(manifest) == {47}
    tsn = {i for i, r in queue.records.items() if r["business_area"] == "Stuart - Nechako" and r["surveys"]}
    assert set(queue.remaining(True)) == tsn and len(tsn) == 28
    pending = [i for i in queue.remaining(True) if str(i) not in cp["complete"]]
    assert len(pending) == 16 and sum(queue.specs[i]["tiles"] for i in pending) == 3328
    store(release / "engine.json", manifest)
    discard_cache()
    assert not list(release.rglob("*.laz*"))
    activate()


if __name__ == "__main__":
    if not __debug__ or sys.argv[1:] not in (["--checkpoint"], ["--apply"]):
        raise SystemExit("Enable assertions and pass --checkpoint or --apply in separate processes")
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=prior)
        check()
        if sys.argv[1] == "--checkpoint":
            collect(baseline=prior, expected_issues=issues)
        else:
            activate_budget()
