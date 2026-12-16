"""Verify the source mirror against the release manifest without using live work or licensed data."""

import argparse
import ast
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

BASE = Path(__file__).resolve().parent
SPEED = BASE.parent
WRITER = "area_products_job.py"
WRITER_BASE = "fba7a8406e33f889ec8fa5cd489cfa3386aa15619c9a9fac8494fb60bd0c615a"


def check(path, expected):
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"Unexpected source hash for {path}")


def stage_writer(directory):
    """Rebuild the deployed writer from the common source without changing shared defaults."""
    original = SPEED / "fieldwork" / WRITER
    check(original, WRITER_BASE)
    shutil.copyfile(original, directory / WRITER)
    subprocess.run(
        ["patch", "-s", "-p1"], input=(BASE / "pavics-writer.patch").read_bytes(), cwd=directory, check=True
    )


def check_selection(manifest):
    """Check the measured choices against the active code without importing the live queue."""
    decision = BASE / "selection.json"
    check(decision, manifest["validation"]["selection.json"])
    selected = json.loads(decision.read_bytes())
    if selected["binary"] != manifest["sha256"]["rs_tile"]:
        raise ValueError("Unexpected reader executable")
    if manifest["release"].startswith(("links-", "ahead-", "range-", "points-", "budget-")):
        trial = selected["download_trial"]
        if trial["count"] != 85 or trial["transfers"] != selected["transfers"]:
            raise ValueError("Unexpected download trial or transfer limit")
        corrected = selected["corrected_urls"]
        if (corrected["files"], corrected["entries"], corrected["areas"]) != (36, 41, 5):
            raise ValueError("Unexpected corrected URL count")
        if manifest["release"].startswith("links-"):
            for script in ("transfer_trial.py", "transfer_decision.py", "activate_links.py"):
                folder = "release" if script == "activate_links.py" else "benchmark/links"
                check(BASE / folder / script, manifest["validation"][script])
    if manifest["release"].startswith("ahead-"):
        for script in (
            "trial.py",
            "choose_ahead.py",
            "confirm.py",
            "steady.py",
            "activate_ahead.py",
            "validate_release.py",
        ):
            folder = (
                "release" if script in ("activate_ahead.py", "validate_release.py") else "benchmark/ahead"
            )
            check(BASE / folder / script, manifest["validation"][script])
    if manifest["release"].startswith(("ahead-", "range-", "points-", "budget-")):
        trial = selected["ahead_trial"]
        timings = trial["timings"]
        if trial["selected"] not in ("ahead", "confirm") or not all(
            timings[trial["selected"]][k] < timings["normal"][k] for k in ("seconds", "tiles_s")
        ):
            raise ValueError("The selected settings did not improve the full replay")
        if timings[trial["selected"]]["retries"] > timings["normal"]["retries"]:
            raise ValueError("Unexpected extra download retries")
        switches = trial["settings"]
        expected = {
            "parallel.py": dict(WORKERS=12, THREADS=3) if switches["layout"] else dict(WORKERS=10, THREADS=4),
            "production_tiles.py": dict(FUSE_LAZ=switches["reader"], SKIP_UNUSED_EDGES=switches["terrain"]),
            "shared_workers.py": (
                dict(WINDOW=24, LEAD_SECONDS=switches["lead_seconds"], MOSAIC_DECODES=2)
                if switches["pipeline"]
                else dict(WINDOW=12, LEAD_SECONDS=0, MOSAIC_DECODES=0)
            ),
        }
        if manifest["release"].startswith(("range-", "points-", "budget-")):
            check_range(manifest, selected, expected)
        for filename, flags in expected.items():
            constants = {
                node.targets[0].id: ast.literal_eval(node.value)
                for node in ast.parse((BASE / "app" / filename).read_bytes()).body
                if isinstance(node, ast.Assign)
                and isinstance(node.targets[0], ast.Name)
                and node.targets[0].id in flags
            }
            if constants != flags:
                raise ValueError(f"Unexpected {filename} settings")
    dense = selected["schedule"] == "dense"
    if dense != ("priority.py" in manifest["sha256"]):
        raise ValueError("Unexpected tile order")
    if "cache_utm" in selected:
        tiles = ast.parse((BASE / "app/production_tiles.py").read_bytes())
        choices = {
            node.targets[0].id: node.value
            for node in tiles.body
            if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name)
        }
        for key, flag in (("CACHE_UTM", "cache_utm"), ("DIRECT_RETURNS", "direct")):
            if ast.literal_eval(choices[key]) != selected[flag]:
                raise ValueError(f"Release does not match {flag}")
        if ast.unparse(choices["RAM_BUDGET"]) != ("16 * 2 ** 30" if selected["ram"] else "0"):
            raise ValueError("Unexpected RAM budget")
        temporary = "compress='none'" in (BASE / "app/canopy_only.py").read_text()
        if selected["plain"] != temporary:
            raise ValueError("Unexpected temporary mosaic compression")
    tree = ast.parse((BASE / "app/shared_workers.py").read_bytes())
    limits = [
        ast.literal_eval(node.value)
        for node in tree.body
        if isinstance(node, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == "TRANSFERS" for t in node.targets)
    ]
    if limits != [selected["transfers"]]:
        raise ValueError("Unexpected transfer limit")


def check_points(manifest, selected):
    trial = BASE / "benchmark/points"
    validation = manifest["validation"]
    for name in (
        "cache_points.py",
        "points_trial.py",
        "points_decision.py",
        "build_points.sh",
        "points-results.json",
    ):
        check(trial / name, validation[name])
    for name in (
        "activate_points.py",
        "resume_points.py",
        "checkpoint.py",
        "activate_release.py",
        "validate_release.py",
    ):
        check(BASE / "release" / name, validation[name])
    check(BASE / "benchmark/range/range_checkpoint.py", validation["range_checkpoint.py"])
    report = json.loads((trial / "points-results.json").read_bytes())
    policy = selected["points_trial"]
    decision = report["comparisons"][-1]["decision"]
    if (
        report["files"] != 129
        or report["areas"] != 5
        or report["previous"] != manifest["previous_sha256"]
        or report["builds"]["sources"] != manifest["rust_sources"]
        or report["builds"]["binaries"][1] != selected["binary"]
        or report["builds"]["controller"] != manifest["sha256"]["parallel.py"]
        or selected["compute_budget"] != dict(workers=2, threads=4, cpu_ceiling=10)
        or decision["totals"]["seconds"]["limited"]["files"] < 96
        or policy["results"] != validation["points-results.json"]
        or policy["mode"] != report["mode"]
        or policy["switches"] != report["switches"]
        or decision["mode"] != policy["mode"]
        or not decision["eligible"]
    ):
        raise ValueError("Unexpected point and canopy comparison")
    launch = (BASE / "workspace/start.sh").read_text().splitlines()
    exports = [s for s in launch if s.startswith("export PGMAPS_")]
    if exports != [f"export {name}={v}" for name, v in policy["switches"].items()]:
        raise ValueError("Unexpected Rust switches")
    return report["builds"]["binaries"][0]


def check_budget(manifest, selected):
    folder = BASE / "benchmark/budget"
    evidence = manifest["validation"]
    check(folder / "previous-engine.json", manifest["previous_sha256"])
    previous = json.loads((folder / "previous-engine.json").read_bytes())
    for name in ("check_faib.py", "budget_trial.py", "stage_pool.py", "budget-results.json"):
        check(folder / name, evidence[name])
    for name in ("checkpoint.py", "activate_release.py", "activate_budget.py"):
        check(BASE / "release" / name, evidence[name])
    for name in ("report.py", "make_notebook.py", "start.sh"):
        check(BASE / "workspace" / name, evidence[name])
    report = json.loads((folder / "budget-results.json").read_bytes())
    old, new = report["baseline"], report["candidate"]
    if (
        report["previous"] != manifest["previous_sha256"]
        or report["controller"] != manifest["sha256"]["parallel.py"]
        or report["binary"] != selected["binary"]
        or report["replay"] != evidence["replay.json"]
        or report["reference"] != previous["validation"]["3-both.json"]
        or report["inputs"] != previous["validation"]["inputs.json"]
        or (report["identical_tiles"], report["identical_areas"]) != (32, 2)
        or not all(0 < new[k] < old[k] for k in ("seconds", "tiles_s"))
        or not 0 < new["account_mean"] <= 10
        or not 0 < new["peak"] <= 10
        or not 0 < new["rss"] < 80
        or selected["compute_budget"] != dict(workers=10, threads=1, cpu_ceiling=10)
        or selected["budget_trial"] != evidence["budget-results.json"]
        or selected["deferred_faib"] != {"47": 98}
        or not evidence["faib.json"]
        or manifest["rust_sources"] != previous["rust_sources"]
        or manifest["sha256"] != {**previous["sha256"], "parallel.py": report["controller"]}
    ):
        raise ValueError("Unexpected CPU replay, release or FAIB decision")
    # Recover the exact earlier selection to verify all unchanged Rust and I/O settings.
    earlier = {k: v for k, v in selected.items() if k not in ("budget_trial", "deferred_faib")}
    earlier["compute_budget"] = dict(workers=2, threads=4, cpu_ceiling=10)
    raw = (json.dumps(earlier, indent=1) + "\n").encode()
    if hashlib.sha256(raw).hexdigest() != previous["validation"]["selection.json"]:
        raise ValueError("Changed a previously validated setting")
    return check_points(previous, earlier)


def check_range(manifest, selected, expected):
    trial = BASE / "benchmark/range"
    if manifest["release"].startswith(("points-", "budget-")):
        if manifest["release"].startswith("budget-"):
            binary = check_budget(manifest, selected)
            expected["parallel.py"] = dict(WORKERS=10, THREADS=1, CPU_CEILING=10)
        else:
            binary = check_points(manifest, selected)
            expected["parallel.py"] = dict(WORKERS=2, THREADS=4, CPU_CEILING=10)
        # The preceding release chose the batch size and HTTP recovery policy.
        check(
            trial / "range-results.json", "98e96862b8317f7c3766c3d2cdbbcdc49e594077ff5f1694a4817fb7ce9e2f0d"
        )
    else:
        binary = selected["binary"]
        for name in ("range_checkpoint.py", "range_trial.py", "range_decision.py", "range-results.json"):
            check(trial / name, manifest["validation"][name])
        for name in ("checkpoint.py", "activate_range.py", "validate_release.py"):
            check(BASE / "release" / name, manifest["validation"][name])
    report = json.loads((trial / "range-results.json").read_bytes())
    policy = selected["range_trial"]
    if manifest["release"].startswith("range-") and report["previous"] != manifest["previous_sha256"]:
        raise ValueError("Unexpected range trial baseline")
    if report["selected"] != policy or report["binary"] != binary or report["files"] != 100:
        raise ValueError("Unexpected range and Rust comparison")
    if policy["batch"] == 2_000_000:
        expected["production_tiles.py"]["READ_BATCH_POINTS"] = policy["batch"]
    elif policy["batch"] != 8_000_000:
        raise ValueError("Unexpected Rust batch size")
    if policy["adaptive"]:
        expected["shared_workers.py"]["ADAPTIVE"] = True
    code = (BASE / "app/production_tiles.py").read_bytes()
    functions = {n.name for n in ast.parse(code).body if isinstance(n, ast.FunctionDef)}
    if ("response_info" in functions) != policy["resume"]:
        raise ValueError("Unexpected retry policy")


def check_sources(target=None):
    manifest = json.loads((BASE / "engine.json").read_text())
    hashes = manifest["sha256"]
    if not manifest["release"].startswith(
        ("budget-", "points-", "range-", "ahead-", "links-", "axes-", "pipeline-", "dense-")
    ):
        raise ValueError("Unrecognized release")
    if "rust_sources" in manifest:
        crate = SPEED / "rs_tile"
        pinned = manifest["rust_sources"]
        files = [
            crate / "Cargo.toml",
            crate / "Cargo.lock",
            *(crate / "src").glob("*.rs"),
            *(crate / "src").glob("*.wgsl"),
        ]
        if set(pinned) != {path.relative_to(crate).as_posix() for path in files}:
            raise ValueError("Unexpected Rust source list")
        for path in files:
            check(path, pinned[path.relative_to(crate).as_posix()])
    if "source_sha256" in manifest:
        check(SPEED / "rs_tile/src/main.rs", manifest["source_sha256"])
    if "selection.json" in manifest["validation"]:
        check_selection(manifest)
    app = BASE / "app"
    workspace = BASE / "workspace"
    launcher = workspace / "start.sh"
    subprocess.run(["sh", "-n", launcher], check=True)
    if f"releases/{manifest['release']}/app/parallel.py" not in launcher.read_text():
        raise ValueError("Launcher and release name differ")
    with tempfile.TemporaryDirectory() as tmp:
        stage_writer(Path(tmp))
        sources = {p.name: p for p in app.glob("*.py")}
        sources.update({n: workspace / n for n in ("sources.py", "outlines.py")})
        sources[WRITER] = Path(tmp) / WRITER
        sources["area_rs_job.py"] = SPEED / "fieldwork/area_rs_job.py"
        if set(sources) != set(hashes) - {"rs_tile"}:
            raise ValueError("Source list does not match the deployed controller")
        for name, path in sources.items():
            check(path, hashes[name])
        for path in [*BASE.rglob("*.py"), *sources.values()]:
            compile(path.read_bytes(), str(path), "exec")
        if target is not None:
            # Never stage over a live queue or an existing directory.
            target.mkdir()
            for sub in ("app", "workspace", "fieldwork", "rust/src"):
                (target / sub).mkdir(parents=True)
            for p in app.glob("*.py"):
                shutil.copyfile(p, target / "app" / p.name)
            for p in [*workspace.glob("*.py"), launcher]:
                shutil.copyfile(p, target / "workspace" / p.name)
            for name in (WRITER, "area_rs_job.py"):
                shutil.copyfile(sources[name], target / "fieldwork" / name)
            crate = SPEED / "rs_tile"
            for path in [
                crate / "Cargo.lock",
                crate / "Cargo.toml",
                *(crate / "src").glob("*.rs"),
                *(crate / "src").glob("*.wgsl"),
            ]:
                shutil.copyfile(path, target / "rust" / path.relative_to(crate))
            shutil.copyfile(BASE / "engine.json", target / "engine.json")
            if "selection.json" in manifest["validation"]:
                shutil.copyfile(BASE / "selection.json", target / "selection.json")
    print(f"{manifest['release']} · {len(sources)} pinned Python files checked. Linux binary excluded.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", type=Path, help="optional new folder for a source-only export")
    check_sources(parser.parse_args().stage)
