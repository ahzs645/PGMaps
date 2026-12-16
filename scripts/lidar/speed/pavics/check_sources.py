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
    if manifest["release"].startswith("links-"):
        trial = selected["download_trial"]
        if trial["count"] != 85 or trial["transfers"] != selected["transfers"]:
            raise ValueError("Unexpected download trial or transfer limit")
        corrected = selected["corrected_urls"]
        if (corrected["files"], corrected["entries"], corrected["areas"]) != (36, 41, 5):
            raise ValueError("Unexpected corrected URL count")
        for script in ("transfer_trial.py", "transfer_decision.py", "activate_links.py"):
            folder = "release" if script == "activate_links.py" else "benchmark/links"
            check(BASE / folder / script, manifest["validation"][script])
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


def check_sources(target=None):
    manifest = json.loads((BASE / "engine.json").read_text())
    hashes = manifest["sha256"]
    if not manifest["release"].startswith(("links-", "axes-", "pipeline-", "dense-")):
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
    if f'releases/{manifest["release"]}/app/parallel.py' not in launcher.read_text():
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
    print(f'{manifest["release"]} · {len(sources)} pinned Python files checked. Linux binary excluded.')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", type=Path, help="optional new folder for a source-only export")
    check_sources(parser.parse_args().stage)
