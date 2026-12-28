"""Checkpoint the running release, validate the dense trial, and switch only with --apply."""

import shutil
import subprocess
import sys
from checkpoint import guard, collect, digest, get, store, now, release, root, backup

baseline = root / "releases" / "pipeline-qo7Klnu4"
previous = "ce7d79f232b2bdcfc11bd0a11984bd2cf264b074ec306c0fb29fe7b787da3534"
proofs = [
    "inputs.json",
    "paired.json",
    "mosaics.json",
    "selection.json",
    "checkpoint.json",
    "areas_passed.json",
    "smoke_passed.json",
]


def check():
    sys.path.insert(0, str(release / "bench"))
    from choose_axes import choose
    from validate_release import validate, q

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
    selection = choose(*(get(release / n) for n in proofs[:3]))
    assert selection == get(release / "selection.json")
    assert any(selection[k] for k in ("cache_utm", "direct", "plain"))
    assert selection["binary"] == digest(q.B) and q.B == release / "rust/rs_tile"
    assert q.CACHE_UTM == selection["cache_utm"] and q.DIRECT_RETURNS == selection["direct"]
    assert q.RAM_BUDGET == (16 * 2**30 if selection["ram"] else 0)
    assert q.TRANSFERS == selection["transfers"] == 6 and selection["schedule"] == "grid"
    assert get(release / "paired.json")["rows"][0]["old_binary"] == digest(baseline / "rust/rs_tile")
    assert digest(q.APP / "canopy_only.py") == (
        get(release / "mosaics.json")["source"]
        if selection["plain"]
        else digest(baseline / "app/canopy_only.py")
    )
    build = q.release_hashes()
    passed = get(release / "areas_passed.json")
    assert build == passed["build"] and [r["id"] for r in passed["results"]] == [543, 364, 402]
    inputs = {(r["i"], r["key"]): r["returns"] for r in get(release / "inputs.json")}
    verified = {}
    for result in passed["results"]:
        i = result["id"]
        assert result["build"] == build and result["selection"] == selection
        assert cp["complete"][str(i)]["chm"] == result["sha256"] == digest(q.dest(i) / "chm.tif")
        for t in result["tiles"]:
            k = t["sheet"]
            ref = get(q.receipt(q.dest(i), k))
            assert t["sha256"] == ref["sha256"] == digest(q.tilefile(q.dest(i), k))
            assert t["returns"] == ref["returns"] and (i, k) not in verified
            verified[i, k] = t["returns"]
    assert verified == inputs and len(verified) == 59
    rust = release / "rust"
    hashes = {
        str(p.relative_to(rust)): digest(p)
        for p in [rust / "Cargo.toml", rust / "Cargo.lock", *sorted((rust / "src").glob("*"))]
        if p.is_file()
    }
    assert hashes == get(release / "build_sources.json")
    for name in ("Cargo.toml", "Cargo.lock", "src/metrics.rs", "src/gpu.rs", "src/heights.wgsl"):
        assert hashes[name] == digest(baseline / "rust" / name)
    validate()
    smoke = get(release / "smoke_passed.json")
    assert smoke["build"] == build and smoke["format"] == get(backup / "engine.json")["format"]
    manifest = dict(
        release=release.name,
        sha256=build,
        format=smoke["format"],
        started=now(),
        previous_sha256=previous,
        source_sha256=hashes["src/main.rs"],
        rust_sources=hashes,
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
    (release / "README.md").write_text(text.replace(baseline.name, release.name))
    report = [
        "# BCTS canopy validation",
        "",
        f'Checked {manifest["started"]} against {baseline.name}.',
        "All 59 paired returns and borders matched. Both temporary mosaic methods matched all three reference CHMs twice.",
        "The selected build reproduced all 59 two-band GeoTIFFs and three final canopy files byte for byte.",
        f'The checkpoint preserved {len(cp["complete"])} finished areas and {cp["tiles"]} checked tile entries.',
        "",
        "| Comparison | Control seconds | Candidate seconds | Wins |",
        "| --- | ---: | ---: | ---: |",
    ]
    for name in (
        "projection",
        "reader",
        "scratch",
        "disk_reload",
        "ram_vs_disk",
        "mosaic_wall",
        "mosaic_assembly",
    ):
        x = selection[name]
        report.append(f'| {name} | {x["control"]:.2f} | {x["candidate"]:.2f} | {x["wins"]}/{x["n"]} |')
    report += [
        "",
        "Reader and transfer times are summed across tiles. Mosaic times are wall seconds.",
        "See `selection.json` for active options and `previous/` for the previous launcher and manifest.",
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
