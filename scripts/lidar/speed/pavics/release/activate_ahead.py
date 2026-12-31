"""Preserve the paused checkpoint and activate only an exact, faster confirmation."""

import shutil
import subprocess
import sys

from checkpoint import backup, collect, digest, get, guard, now, release, root, store
from choose_ahead import choose
from confirm import labels
from steady import options, original, select, steady

baseline = root / "releases/links-pgsyryan"
previous = "3e44eb2a6fca650b5fff8d1b3c3e6a3e5f1441e26b11448533309c600da92963"


def select_sources(tested, opts, binary):
    """Keep the benchmark templates intact. Only change the tested switches."""
    workers, threads = (12, 3) if opts["layout"] else (10, 4)
    window, lead, decodes = (24, opts["lead_seconds"], 2) if opts["pipeline"] else (12, 0, 0)
    switches = {
        "parallel.py": {"WORKERS": (10, workers), "THREADS": (4, threads)},
        "production_tiles.py": {
            "FUSE_LAZ": (True, opts["reader"]),
            "SKIP_UNUSED_EDGES": (True, opts["terrain"]),
        },
        "shared_workers.py": {
            "WINDOW": (24, window),
            "LEAD_SECONDS": (240, lead),
            "MOSAIC_DECODES": (2, decodes),
        },
    }
    templates = release / "templates"
    templates.mkdir(exist_ok=True)
    build = dict(tested)
    for name, entries in switches.items():
        target = release / "app" / name
        template = templates / name
        if not template.exists():
            assert digest(target) == tested[name]
            shutil.copyfile(target, template)
        assert digest(template) == tested[name]
        original = text = template.read_text()
        for key, (old, new) in entries.items():
            line = f"{key} = {old}\n"
            assert text.count(line) == 1
            text = text.replace(line, f"{key} = {new}\n")
        assert target.read_text() in (text, original)
        target.write_text(text)
        build[name] = digest(target)
    rust = release / "rust"
    main = rust / "src/main.rs"
    if not (templates / "main.rs").exists():
        assert digest(rust / "rs_tile") == tested["rs_tile"]
        shutil.copyfile(main, templates / "main.rs")
    if not (opts["reader"] or opts["terrain"]):
        assert digest(release / "pinned") == binary
        shutil.copyfile(baseline / "rust/src/main.rs", main)
        shutil.copyfile(release / "pinned", rust / "rs_tile")
    else:
        assert digest(templates / "main.rs") == digest(main)
    assert digest(rust / "rs_tile") == binary
    build["rs_tile"] = binary
    return build


def check():
    old = get(backup / "engine.json")
    assert digest(baseline / "selection.json") == old["validation"]["selection.json"]
    cp = get(release / "checkpoint.json")
    for name, sha in cp["before"].items():
        assert sha == digest(root / name) == digest(backup / name)
    assert not any(release.rglob("*.laz*")) and not (release / "cache").exists()
    rows = [get(release / f"{name}.json") for name in labels]
    choice = choose(rows)
    assert choice == get(release / "choices.json")
    layout = get(release / "layout.json")
    tuned = get(release / "confirm.json")
    final = select(rows, layout, tuned)
    opts = options
    assert digest(release / "original_workers.py") == original
    if final is not tuned:
        target = release / "app/shared_workers.py"
        assert digest(target) in (original, steady)
        shutil.copyfile(release / "original_workers.py", target)
    assert rows[0]["binary"] == old["sha256"]["rs_tile"]
    assert rows[3]["binary"] == final["build"]["rs_tile"]
    build = select_sources(final["build"], opts, final["binary"])
    selection = get(baseline / "selection.json")
    fields = ("seconds", "tiles_s", "retries", "window", "advance_s", "overlap", "rss", "peak")
    runs = {r["label"]: r for r in rows}
    runs.update(layout=layout, confirm=tuned)
    timings = {name: {k: r[k] for k in fields} for name, r in runs.items()}
    selection.update(
        binary=final["binary"],
        ahead_trial=dict(selected=final["label"], settings=opts, choice=choice, timings=timings),
    )
    store(release / "selection.json", selection)

    from validate_release import q, sw, tiles, validate

    assert q.release_hashes() == build and q.TRANSFERS == selection["transfers"] == 6
    assert q.CACHE_UTM and q.DIRECT_RETURNS and not q.RAM_BUDGET
    assert (q.WORKERS, q.THREADS) == (final["groups"], final["threads"])
    assert (tiles.FUSE_LAZ, tiles.SKIP_UNUSED_EDGES) == (final["reader"], final["terrain"])
    assert (sw.WINDOW, sw.LEAD_SECONDS, sw.MOSAIC_DECODES) == (
        (24, opts["lead_seconds"], 2) if final["pipeline"] else (12, 0, 0)
    )
    assert sw.SMALL == 64
    for i, row in cp["complete"].items():
        assert row["run"] == digest(q.dest(int(i)) / "run.json")
    for i, entries in cp["partial"].items():
        out = q.dest(int(i))
        by = q.metadata(q.plan(int(i))["tiles"])
        for k, sha in entries.items():
            assert digest(q.receipt(out, k)) == sha and q.valid(out, k, by[k])
    for i, product in final["products"].items():
        d = q.dest(int(i))
        assert cp["complete"][i]["chm"] == product["chm"] == digest(d / "chm.tif")
        by = q.metadata(q.plan(int(i))["tiles"])
        assert set(product["tiles"]) == set(by)
        for k, sha in product["tiles"].items():
            assert sha == get(q.receipt(d, k))["sha256"] and q.valid(d, k, by[k])
    rust = {name: digest(release / "rust" / name) for name in old["rust_sources"]}
    assert {**old["rust_sources"], "src/main.rs": rust["src/main.rs"]} == rust
    validate()
    smoke = get(release / "smoke_passed.json")
    assert smoke["build"] == build and smoke["format"] == old["format"]
    proofs = (
        "selection.json",
        "checkpoint.json",
        "smoke_passed.json",
        "trial.py",
        "choose_ahead.py",
        "confirm.py",
        "activate_ahead.py",
        "validate_release.py",
        "choices.json",
        "steady.py",
        "layout.json",
        "original_workers.py",
        "confirm.json",
        *(f"{name}.json" for name in labels),
    )
    manifest = dict(
        release=release.name,
        sha256=build,
        format=old["format"],
        started=now(),
        previous_sha256=previous,
        source_sha256=rust["src/main.rs"],
        rust_sources=rust,
        validation={n: digest(release / n) for n in proofs},
    )
    store(release / "engine.json", manifest)
    start = (backup / "start.sh").read_text()
    assert start.count(baseline.name) == 1
    (release / "start.sh").write_text(start.replace(baseline.name, release.name))
    subprocess.run(["sh", "-n", release / "start.sh"], check=True)
    shutil.copyfile(release / "candidate_report.py", release / "report.py")
    text = (backup / "README.md").read_text()
    assert baseline.name in text
    text = text.replace(baseline.name, release.name)
    text = text.replace("ten four-thread workers", f"{q.WORKERS} workers of {q.THREADS} threads each")
    (release / "README.md").write_text(text)
    report = [
        "# PAVICS dense tile comparison",
        "",
        f"Verified {len(cp['complete'])} finished areas and {cp['tiles']} tile entries before resuming.",
        "All 46 tiles and both mosaics matched. Cached trials used 33 tiles from the first area.",
        "The replay used the large area scheduler at 33 tiles. Production retains its 65-tile threshold.",
        f"Production uses {q.WORKERS} workers of {q.THREADS} threads each and six shared downloads.",
        f"Window {sw.WINDOW}, lead {sw.LEAD_SECONDS} seconds, mosaic decode slots {sw.MOSAIC_DECODES}.",
        "",
        "| Run | Last tile (s) | Final readback (s) |",
        "| --- | ---: | ---: |",
        *(f"| {k} | {r['tiles_s']} | {r['seconds']} |" for k, r in timings.items()),
        "",
        "See selection.json for the stage results and previous/ for the saved launcher and manifest.",
        "",
    ]
    (release / "REPORT.md").write_text("\n".join(report))
    print("\n".join(report))


if __name__ == "__main__":
    if sys.argv[1:] not in (["--checkpoint"], ["--check"], ["--apply"]):
        raise SystemExit("Pass --checkpoint, --check or --apply")
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        assert digest(root / "engine.json") == previous
        if sys.argv[1] == "--checkpoint":
            collect(baseline=baseline)
        else:
            check()
            if sys.argv[1] == "--apply":
                from activate_release import activate

                activate()
