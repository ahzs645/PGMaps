"""Apply only independently measured changes to the saved production queue."""

import shutil
import subprocess
import sys

from checkpoint import backup, digest, get, guard, now, release, root, store
from range_checkpoint import baseline, issues, previous
from range_decision import ORDER, decide

modules = ("production_tiles.py", "shared_workers.py")


def evidence():
    old = get(backup / "engine.json")
    assert digest(root / "engine.json") == digest(backup / "engine.json") == previous
    cp = get(release / "checkpoint.json")
    assert get(backup / "summary.json")["issues"] == issues
    assert len(cp["partial"]["568"]) >= 7
    for name, h in cp["before"].items():
        assert digest(backup / name) == digest(root / name) == h
    assert not list(release.glob("cache-*")) and not list(release.rglob("*.laz*"))
    names = [f"{j}-{mode}.json" for j, seq in enumerate(ORDER) for mode in seq]
    rows = [get(release / name) for name in names]
    choice = decide(rows)
    assert get(release / "decision.json") == choice
    tested = rows[0]["build"]
    assert tested == {**old["sha256"], **{n: tested[n] for n in modules}}
    for name, h in old["rust_sources"].items():
        assert digest(release / "rust" / name) == h
    sources = ["checkpoint.py", "range_checkpoint.py", "range_trial.py", "range_decision.py"]
    inputs = [t for r in rows[::5] for t in r["inputs"].values()]
    summary = dict(
        binary=tested["rs_tile"],
        previous=previous,
        files=len(inputs),
        bytes=sum(t["bytes"] for t in inputs),
        returns=sum(t["returns"] for t in inputs),
        min_returns=min(t["returns"] for t in inputs),
        sources={n: digest(release / n) for n in sources},
        tested={n: tested[n] for n in modules},
        samples=[{k: v for k, v in r.items() if k not in ("inputs", "build", "products")} for r in rows],
        selected=choice,
    )
    store(release / "range-results.json", summary)
    return old, cp, rows, choice, names + sources


def select_sources(old, tested, choice):
    # Keep every rejected experiment out of the live app. Save the exact
    # trial source outside app/ first, so --check and --apply are repeatable.
    saved = release / "tested"
    saved.mkdir(exist_ok=True)
    build = dict(old["sha256"])
    for name in modules:
        src, dst = baseline / "app" / name, release / "app" / name
        record = saved / name
        assert digest(src) == build[name]
        if not record.exists():
            assert digest(dst) == tested[name]
            shutil.copyfile(dst, record)
        assert digest(record) == tested[name]
        base, candidate = src.read_text(), record.read_text()
        selected = base
        if name == "shared_workers.py":
            if choice["adaptive"]:
                assert candidate.count("ADAPTIVE = False") == 1
                selected = candidate.replace("ADAPTIVE = False", "ADAPTIVE = True")
        else:
            # The downloaded file policy and decoder batch size are independent.
            if choice["resume"]:
                selected = (
                    base[: base.index("def fetch(")]
                    + candidate[
                        candidate.index("def response_info(") : candidate.index("def validate_source(")
                    ]
                    + base[base.index("def validate_source(") :]
                )
            if choice["batch"] == 2_000_000:
                selected = (
                    candidate[: candidate.index("def download_url(")].replace(
                        "READ_BATCH_POINTS = 8000000", "READ_BATCH_POINTS = 2000000"
                    )
                    + selected[selected.index("def download_url(") :]
                )
        assert dst.read_text() in (candidate, selected)
        if dst.read_text() != selected:
            dst.write_text(selected)
        build[name] = digest(dst)
    return build


def prepare():
    old, cp, rows, choice, proofs = evidence()
    assert choice["resume"] or choice["adaptive"] or choice["batch"] != 8_000_000
    build = select_sources(old, rows[0]["build"], choice)
    assert digest(baseline / "selection.json") == old["validation"]["selection.json"]
    selection = get(baseline / "selection.json")
    selection["range_trial"] = choice
    store(release / "selection.json", selection)
    from validate_release import q, tiles, sw, validate

    assert q.release_hashes() == build and q.WORKERS == 10 and q.THREADS == 4
    assert (q.WINDOW, q.TRANSFERS, q.MOSAIC_DECODES, q.LEAD_SECONDS) == (24, 6, 2, 240)
    assert getattr(sw, "ADAPTIVE", False) == choice["adaptive"]
    assert getattr(tiles, "READ_BATCH_POINTS", 8_000_000) == choice["batch"]
    assert hasattr(tiles, "response_info") == choice["resume"]
    for i, row in cp["complete"].items():
        assert digest(q.dest(int(i)) / "run.json") == row["run"]
    for i, entries in cp["partial"].items():
        d = q.dest(int(i))
        by = q.metadata(q.plan(int(i))["tiles"])
        for k, h in entries.items():
            assert digest(q.receipt(d, k)) == h and q.valid(d, k, by[k])
    for row in rows[::5]:
        for i, product in row["products"].items():
            d = q.dest(int(i))
            assert product["chm"] == cp["complete"][i]["chm"] == digest(d / "chm.tif")
            by = q.metadata(q.plan(int(i))["tiles"])
            assert set(product["tiles"]) == set(by)
            for k, h in product["tiles"].items():
                r = get(q.receipt(d, k))
                assert h == r["sha256"] and q.valid(d, k, by[k])
                assert r["returns"] == row["inputs"][k]["returns"]
                assert r["download_bytes"] == row["inputs"][k]["bytes"]
    validate()
    smoke = get(release / "smoke_passed.json")
    assert smoke["build"] == build and smoke["format"] == old["format"]
    proofs += [
        "activate_range.py",
        "validate_release.py",
        "selection.json",
        "checkpoint.json",
        "smoke_passed.json",
        "decision.json",
        "range-results.json",
    ]
    manifest = dict(
        release=release.name,
        sha256=build,
        format=old["format"],
        started=now(),
        previous_sha256=previous,
        source_sha256=old["source_sha256"],
        rust_sources=old["rust_sources"],
        validation={n: digest(release / n) for n in proofs},
    )
    store(release / "engine.json", manifest)
    start = (backup / "start.sh").read_text()
    assert start.count(baseline.name) == 1
    (release / "start.sh").write_text(start.replace(baseline.name, release.name))
    subprocess.run(["sh", "-n", release / "start.sh"], check=True)
    shutil.copyfile(backup / "report.py", release / "report.py")
    text = (backup / "README.md").read_text()
    assert baseline.name in text
    text = text.replace(baseline.name, release.name)
    if choice["adaptive"]:
        text = text.replace("up to 6 shared transfers", "six shared transfers plus one when workers wait")
    (release / "README.md").write_text(text)
    report = [
        "# BCTS transfer recovery and Rust batch comparison",
        "",
        f"Verified {len(cp['complete'])} area records and {cp['tiles']} entries before restarting.",
        "MULDOE has a source footprint failure. Prior receipts are retained for retry.",
        "Each of five settings matched all 100 dense tiles and six final canopy rasters.",
        f"Resume interrupted transfers with strong validators = {choice['resume']}",
        f"Allow a conditional seventh transfer = {choice['adaptive']}",
        f"Rust points per batch = {choice['batch']}",
        "",
        "| Mode | Last input (s) | Last tile (s) | Total (s) |",
        "| --- | ---: | ---: | ---: |",
        *(
            f"| {k} | {v['downloads_s']} | {v['tiles_s']} | {v['seconds']} |"
            for k, v in choice["totals"].items()
        ),
        "",
        "See range-results.json for the measurements and previous/ for the prior launcher and manifest.",
    ]
    (release / "REPORT.md").write_text("\n".join(report) + "\n")
    print("\n".join(report))


if __name__ == "__main__":
    if sys.argv[1:] not in (["--summary"], ["--check"], ["--apply"]):
        raise SystemExit("Pass --summary, --check or --apply")
    with (root / "queue.lock").open("a") as lock:
        guard(lock, baseline=baseline)
        if sys.argv[1] == "--summary":
            evidence()
            print(digest(release / "range-results.json"))
        else:
            prepare()
            if sys.argv[1] == "--apply":
                from activate_release import activate

                activate()
