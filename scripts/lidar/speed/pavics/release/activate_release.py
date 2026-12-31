"""Check or activate the staged release while holding the paused controller lock."""

import fcntl
import os
import shutil
import stat
import subprocess
import sys

from checkpoint import backup, digest, get, guard, now, prior, release, root, store
from decisions import choose

sys.path.insert(0, str(release / "app"))
import parallel as queue


def install(src, name):
    f = root / ("." + name + "." + release.name + ".tmp")
    shutil.copyfile(src / name, f)
    f.chmod(stat.S_IMODE((backup / name).stat().st_mode))
    f.replace(root / name)


def prepare():
    cp = get(release / "checkpoint.json")
    for name, before in cp["before"].items():
        assert digest(root / name) == digest(backup / name) == before, name
    for i, entry in cp["complete"].items():
        assert digest(queue.dest(int(i)) / "run.json") == entry["run"]
    for i, entries in cp["partial"].items():
        table = queue.metadata(queue.plan(int(i))["tiles"])
        for k, value in entries.items():
            d = queue.dest(int(i))
            assert digest(queue.receipt(d, k)) == value and queue.valid(d, k, table[k])
    names = [
        "network.json",
        "network_passed.json",
        "paired_passed.json",
        "schedule_passed.json",
        "checkpoint.json",
        "selection.json",
        "smoke_passed.json",
    ]
    assert get(release / names[1])["file"] == digest(release / names[0])
    pairs = get(release / names[2])
    schedule = get(release / names[3])
    decision = choose(get(release / names[0]), pairs, schedule)
    import json

    assert get(release / "selection.json") == json.loads(json.dumps(decision))
    smoke = get(release / "smoke_passed.json")
    build = queue.release_hashes()
    assert queue.APP == release / "app" and queue.B == release / "rust/rs_tile"
    assert build == smoke["build"] and build["rs_tile"] == decision["binary"]
    assert queue.TRANSFERS == smoke["peak"] == decision["transfers"]
    assert queue.job.check_format(queue.fmt) == smoke["format"] == get(backup / "engine.json")["format"]
    assert (release / "start.sh").read_text() == (backup / "start.sh").read_text().replace(
        prior.name, release.name
    )
    assert get(release / "selection.json")["schedule"] == ("dense" if "priority.py" in build else "grid")
    subprocess.run(["sh", "-n", release / "start.sh"], check=True)
    if (release / "stress_passed.json").exists():
        assert all(set(r["digests"]) == {"r.ret", "edge.border"} for r in get(release / "stress_passed.json"))
        names.append("stress_passed.json")
    manifest = dict(
        release=release.name,
        sha256=build,
        format=smoke["format"],
        started=now(),
        previous_sha256=cp["before"]["engine.json"],
        source_sha256=digest(release / "rust/src/main.rs"),
        validation={name: digest(release / name) for name in names},
    )
    store(release / "engine.json", manifest)
    ss = pairs["summary"]
    network = decision["transfer_seconds"]
    wall = decision["schedule_seconds"]
    header = f"""## Production release {release.name}

The active queue uses ten four-thread workers with automatic throttling and up to {queue.TRANSFERS} shared transfers.
Run `sh start.sh` only when stopped. The launch script selects `releases/{release.name}/app/parallel.py`.
See the [dense batch validation](releases/{release.name}/REPORT.md) for the selected settings and restart checks.

"""
    text = (backup / "README.md").read_text()
    (release / "README.md").write_text(
        text.split("\n", 1)[0] + "\n\n" + header + text[text.index("Open **areas.csv**") :]
    )
    report = f"""# BCTS canopy production validation

Checked {manifest['started']} against {prior.name}. The trial used the same 46 files across two areas.
All decoded returns and border files matched. Both orders reproduced all 46 two-band GeoTIFFs and both final canopy files byte for byte.

| Trial | Earlier seconds | Candidate seconds |
| --- | ---: | ---: |
| Six vs eight transfers, two blocks in reverse order | {network[6]:.2f} | {network[8]:.2f} |
| Paired reads, summed across workers | {ss['old']:.2f} | {ss['new']:.2f} |
| Grid vs dense priority, cached files, tile processing wall time | {wall['grid']:.2f} | {wall['dense']:.2f} |

The release uses {queue.TRANSFERS} transfers, the {decision['reader']} reader relative to the previous release and the {decision['schedule']} order.
See `selection.json` for settings, `engine.json` for the executable and validation hashes and `previous/` for the previous launcher and manifest.
The checkpoint preserved {len(cp['complete'])} area records and {cp['tiles']} checked tile entries. Temporary test results were kept outside the production tree.
"""
    (release / "REPORT.md").write_text(report)
    print(report)
    return manifest


def activate():
    files = ["report.py", "README.md", "engine.json", "start.sh"]
    try:
        for name in files:
            install(release, name)
        assert all(digest(root / name) == digest(release / name) for name in files)
        assert get(root / "engine.json")["sha256"] == queue.release_hashes()
        store(
            release / "activated.json",
            dict(utc=now(), launcher=digest(root / "start.sh"), engine=digest(root / "engine.json")),
        )
        (root / "PAUSE").replace(release / "drain-request")
    except BaseException:
        for name in files:
            install(backup, name)
        (release / "activated.json").unlink(missing_ok=True)
        raise
    print("ACTIVE", release.name, now())


if __name__ == "__main__":
    if sys.argv[1:] not in (["--check"], ["--apply"]):
        raise SystemExit("Pass --check or --apply")
    with (root / "queue.lock").open("a") as lock:
        guard(lock)
        prepare()
        if sys.argv[1] == "--apply":
            activate()
