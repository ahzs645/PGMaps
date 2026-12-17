"""Verify the paired evidence and checkpoint before activating the winning Rust settings."""

import shutil
import subprocess
import sys

from checkpoint import backup, digest, get, guard, now, release, root, store
from cache_points import baseline, cache, check_pause, discard, previous, references
from points_decision import FLAGS, SWITCHES, aggregate, select
from points_trial import prepared, pt, q, records


def summarize():
    check_pause()
    old = get(backup / "engine.json")
    assert (
        digest(backup / "engine.json") == previous == digest(baseline / "engine.json")
    )
    cp = get(release / "checkpoint.json")
    for name, h in cp["before"].items():
        assert digest(root / name) == digest(backup / name) == h
    assert (
        len(cp["complete"])
        == get(backup / "summary.json")["verified"]
        + get(backup / "summary.json")["no_points_inside"]
    )
    assert len(cp["partial"]["568"]) >= 9
    for id_, row in cp["complete"].items():
        assert digest(pt.dest(int(id_)) / "run.json") == row["run"]
    for id_, rows in cp["partial"].items():
        folder = pt.dest(int(id_))
        by = pt.metadata(pt.plan(int(id_))["tiles"])
        for k, h in rows.items():
            assert digest(pt.receipt(folder, k)) == h and pt.valid(folder, k, by[k])

    refs = references(pt)
    builds = prepared()
    assert builds == get(release / "builds.json")
    inputs = get(release / "inputs.json")
    assert set(inputs) == set(refs)
    for k, (_, record) in refs.items():
        assert {**record, "sha256": inputs[k]["sha256"]} == inputs[k] and len(
            inputs[k]["sha256"]
        ) == 64
    results = []
    proofs = {
        "inputs.json",
        "builds.json",
        "checkpoint.json",
        "points-decision.json",
        "points-results.json",
        "activate_points.py",
        "resume_points.py",
        "checkpoint.py",
        "range_checkpoint.py",
        "activate_release.py",
        "validate_release.py",
        *builds["scripts"],
    }
    modes = ["both"]
    for mode in modes:
        rows = records(mode)
        samples = aggregate(rows, mode)
        result = select(samples, mode)
        results.append(dict(samples=samples, decision=result))
        for row in rows:
            proofs.add(f"{row['block']}-{row['mode']}.json")
            assert row["binaries"] == builds["binaries"] and row["inputs"] == digest(
                release / "inputs.json"
            )
            active = dict(old["sha256"])
            active["rs_tile"] = builds["binaries"][int(row["mode"] != "control")]
            if len(row["groups"]) == q.WORKERS:
                active["parallel.py"] = builds["controller"]
                assert (
                    0 <= row["account_mean"] <= row["account_peak"]
                    and row["account_mean"] <= q.CPU_CEILING
                )
            else:
                assert row["block"] == 0 and (release / "first-builds.json").is_file()
            assert row["build"] == active
            for id_, product in row["products"].items():
                assert cp["complete"][id_]["chm"] == product["chm"]
                d = pt.dest(int(id_))
                for k, h in product["tiles"].items():
                    assert h == get(pt.receipt(d, k))["sha256"]
        if mode == "both" and len(result["passed"]) == 1:
            modes.append(result["passed"][0])
    assert [r["decision"] for r in results] == get(release / "points-decision.json")
    selected = results[-1]["decision"]
    mode = selected["mode"] if selected["eligible"] else "control"
    switches = dict(zip(SWITCHES, FLAGS[mode]))
    summary = dict(
        previous=previous,
        builds=builds,
        files=len(inputs),
        areas=5,
        returns=sum(r["returns"] for r in inputs.values()),
        bytes=sum(r["bytes"] for r in inputs.values()),
        min_returns=min(r["returns"] for r in inputs.values()),
        max_returns=max(r["returns"] for r in inputs.values()),
        comparisons=results,
        mode=mode,
        switches=switches,
    )
    if (release / "first-builds.json").is_file():
        first = get(release / "first-builds.json")
        assert (
            first["sources"] == builds["sources"]
            and first["binaries"] == builds["binaries"]
        )
        for name, sha in first["scripts"].items():
            archived = release / "initial" / name
            assert digest(archived if archived.exists() else release / name) == sha
        assert digest(release / "initial/parallel.py") == old["sha256"]["parallel.py"]
        proofs.add("first-builds.json")
        summary["first_block_scripts"] = first["scripts"]
    store(release / "points-results.json", summary)
    print(now(), "verified", mode, switches, flush=True)
    return old, cp, summary, proofs


def prepare(old, cp, summary, proofs):
    from validate_release import validate

    assert summary["mode"] != "control"
    assert digest(baseline / "selection.json") == old["validation"]["selection.json"]
    selection = get(baseline / "selection.json")
    build = q.release_hashes()
    assert selection["binary"] == old["sha256"]["rs_tile"]
    selection.update(
        binary=build["rs_tile"],
        compute_budget=dict(
            workers=q.WORKERS, threads=q.THREADS, cpu_ceiling=q.CPU_CEILING
        ),
        points_trial=dict(
            mode=summary["mode"],
            switches=summary["switches"],
            results=digest(release / "points-results.json"),
        ),
    )
    store(release / "selection.json", selection)
    validate()
    smoke = get(release / "smoke_passed.json")
    assert smoke["build"] == build and smoke["format"] == old["format"]
    proofs.update(("selection.json", "smoke_passed.json"))
    sources = summary["builds"]["sources"]
    manifest = dict(
        release=release.name,
        sha256=build,
        format=old["format"],
        started=now(),
        previous_sha256=previous,
        source_sha256=sources["src/main.rs"],
        rust_sources=sources,
        validation={n: digest(release / n) for n in sorted(proofs)},
    )
    store(release / "engine.json", manifest)
    start = (backup / "start.sh").read_text()
    assert start.count(baseline.name) == 1 and start.count("umask 077") == 1
    exports = "\n".join(f"export {k}={flag}" for k, flag in summary["switches"].items())
    start = start.replace(baseline.name, release.name).replace(
        "umask 077", "umask 077\n" + exports
    )
    # Old entry point overrides could accidentally launch an uncapped controller.
    marker = 'entry="${1:-parallel.py}"'
    assert start.count(marker) == 1
    start = start.replace(
        marker, 'test "${1:-parallel.py}" = parallel.py || exit 2\nentry=parallel.py'
    )
    (release / "start.sh").write_text(start)
    subprocess.run(["sh", "-n", release / "start.sh"], check=True)
    shutil.copyfile(backup / "report.py", release / "report.py")
    text = (backup / "README.md").read_text()
    assert baseline.name in text
    text = (
        text.replace(baseline.name, release.name)
        .replace("10 workers of 4 threads each", "2 workers of 4 threads each")
        .replace("ten workers of four threads", "two workers of four threads")
        .replace(
            "The original `controller.py` stays available as the six-worker fallback.",
            "Do not start older controllers on this host.",
        )
    )
    note = (
        "The controller shares two four-thread Rust workers across all areas. "
        "The process tree can use at most ten logical CPUs, including transfers and mosaic work. "
        "Check account_cores and cpu_ceiling in live.json. Use only the current start.sh to resume.\n\n"
    )
    title, rest = text.split("\n", 1)
    (release / "README.md").write_text(title + "\n\n" + note + rest.lstrip())
    report = [
        "# Rust parsing and canopy comparison",
        "",
        f"Checkpoint with {len(cp['complete'])} area records covering {cp['tiles']} entries.",
        "MULDOE still needs source review. Existing receipts remain in place.",
        "All 129 sets of returns, borders, float rasters, GeoTIFFs and five area mosaics matched.",
        "",
        exports,
        "",
        "Only paired blocks run with two workers are included below.",
        "",
        "| Stage | Control (s) | Selected (s) | Faster blocks |",
        "| --- | ---: | ---: | ---: |",
    ]
    for metric, row in summary["comparisons"][-1]["decision"]["totals"].items():
        row = row["limited"]
        count = 3 if row["files"] == 96 else 4
        report.append(
            f"| {metric} | {row['control']} | {row['candidate']} | {row['blocks']}/{count} |"
        )
    report += [
        "",
        "Only tiles_s and seconds measure elapsed time. The other durations sum worker timings.",
        "See points-results.json for measurements and previous/ for the saved release.",
    ]
    (release / "REPORT.md").write_text("\n".join(report) + "\n")


def apply():
    old, cp, summary, proofs = summarize()
    if summary["mode"] == "control":
        raise RuntimeError(
            "Leave paused pending a CPU-limited release of the original binary"
        )
    prepare(old, cp, summary, proofs)
    if sys.argv[1] == "--check":
        print(now(), "CHECKED", summary["mode"], flush=True)
        return
    if cache.exists():
        discard(get(release / "inputs.json"))
        store(
            release / "discarded.json",
            dict(utc=now(), inputs=digest(release / "inputs.json")),
        )
    assert get(release / "discarded.json")["inputs"] == digest(release / "inputs.json")
    assert not list(release.glob("tmp*")) and not list(release.rglob("*.laz*"))
    check_pause()
    from activate_release import activate

    activate()
    print(now(), "READY TO RESUME", summary["mode"], flush=True)


if __name__ == "__main__":
    if not __debug__ or sys.argv[1:] not in (["--check"], ["--apply"]):
        raise SystemExit("Enable assertions and pass --check or --apply")
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        apply()
