"""Verify the paired download trial and activate under the paused queue lock."""

import shutil
import subprocess
import sys

from checkpoint import backup, collect, digest, get, guard, now, release, root, store
from transfer_decision import choose

baseline = root / "releases/axes-6EuHalzc"
previous = "10ddbfd1cccc39056da9dd4361c884f1449cb44c73f6234ebd48bce74a94f205"


def prepare():
    old = get(root / "engine.json")
    assert digest(baseline / "selection.json") == old["validation"]["selection.json"]
    selection = get(baseline / "selection.json")
    assert selection["transfers"] == 6
    links = get(release / "links_passed.json")
    files = links["files"]
    assert links["plans"] == 30209 and len(files) == 36
    assert links["areas"] == {"27": 3, "565": 2, "28": 32, "22": 2, "567": 2}
    assert sum(f["uses"] for f in files) == 41
    assert sum(f["bytes"] for f in files) == links["bytes"]
    assert all(f["bytes"] >= 227 and len(f["sha256"]) == 64 for f in files)

    proof = get(release / "transfers_passed.json")
    chosen = choose(proof["rounds"])
    assert chosen == proof["selected"]
    tested = proof["rounds"][0]["build"]
    assert tested == {**old["sha256"], "production_tiles.py": links["code"]}
    assert digest(release / "app/production_tiles.py") == links["code"]
    assert not any(release.rglob("*.laz*"))
    # Only the shared transfer constant can differ from the tested build.
    name = "shared_workers.py"
    original = baseline / "app" / name
    assert digest(original) == tested[name]
    source = original.read_text()
    assert source.count("TRANSFERS = 6\n") == 1
    n = chosen["transfers"]
    updated = source.replace("TRANSFERS = 6\n", f"TRANSFERS = {n}\n")
    target = release / "app" / name
    assert target.read_text() in (source, updated)
    if target.read_text() != updated:
        target.write_text(updated)
    selection.update(
        transfers=n,
        download_trial=chosen,
        corrected_urls=dict(files=len(files), entries=41, areas=len(links["areas"]), bytes=links["bytes"]),
    )
    store(release / "selection.json", selection)
    return selection, proof["rounds"], {**tested, name: digest(target)}


def check():
    selection, rounds, build = prepare()
    from validate_release import q, validate

    assert q.release_hashes() == build and q.TRANSFERS == selection["transfers"]
    assert q.CACHE_UTM and q.DIRECT_RETURNS and not q.RAM_BUDGET
    cp = get(release / "checkpoint.json")
    for name, sha in cp["before"].items():
        assert sha == digest(root / name) == digest(backup / name)
    for i, row in cp["complete"].items():
        assert row["run"] == digest(q.dest(int(i)) / "run.json")
    for i, rows in cp["partial"].items():
        out = q.dest(int(i))
        by = q.metadata(q.plan(int(i))["tiles"])
        for k, sha in rows.items():
            assert digest(q.receipt(out, k)) == sha and q.valid(out, k, by[k])

    for row in rounds[::2]:
        for i, product in row["products"].items():
            d = q.dest(int(i))
            assert cp["complete"][i]["chm"] == product["chm"] == digest(d / "chm.tif")
            by = q.metadata(q.plan(int(i))["tiles"])
            assert set(product["tiles"]) == set(by)
            for key, h in product["tiles"].items():
                r = get(q.receipt(d, key))
                assert h == r["sha256"] and q.valid(d, key, by[key])
                info = row["inputs"][by[key]["filename"]]
                assert r["download_bytes"] == info["bytes"] and r["returns"] == info["returns"]
    old = get(backup / "engine.json")
    for name, sha in old["rust_sources"].items():
        assert digest(release / "rust" / name) == sha
    validate()
    smoke = get(release / "smoke_passed.json")
    assert smoke["build"] == build and smoke["format"] == old["format"]
    proofs = (
        "links_passed.json",
        "transfers_passed.json",
        "selection.json",
        "checkpoint.json",
        "smoke_passed.json",
        "transfer_trial.py",
        "transfer_decision.py",
        "activate_links.py",
    )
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
    if selection["transfers"] == 10:
        text = text.replace("6 shared transfers", "10 shared transfers")
        text = text.replace("six concurrent transfers", "ten concurrent transfers")
    (release / "README.md").write_text(text)
    report = [
        "# BCTS download trial",
        "",
        f"Checked {manifest['started']} against {baseline.name}.",
        "All 36 corrected downloads passed footprint validation for the 41 affected entries.",
        "Both transfer limits matched 85 input hashes, 85 original two-band tiles and four final CHMs.",
        f"Preserved {len(cp['complete'])} finished area records and {cp['tiles']} checked entries.",
        f"Selected {selection['transfers']} shared downloads with the previous Rust executable.",
        "",
        "Elapsed seconds from dispatch through each stage, summed across two blocks.",
        "",
        "| Limit | Last download | Last tile | Final readback | Retries |",
        "| ---: | ---: | ---: | ---: | ---: |",
    ]
    for n, t in selection["download_trial"]["timings"].items():
        report.append(
            f"| {n} | {t['downloads_s']:.3f} | {t['tiles_s']:.3f} | {t['seconds']:.3f} | {t['retries']} |"
        )
    report += ["", "See `previous/` for the saved launcher and manifest.", ""]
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
