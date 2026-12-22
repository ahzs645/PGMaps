"""Build the optional local survey worker from the maintained SmartImposter integration.

Reuse only the verified model assets of the PGMaps renderer. Never copy executable
code from a deployed worker. This development bundle has no release manifest.

The engine draws three things the published SmartImposter does not yet list in its hello: measured
crown shapes, LiDAR returns and bare ground (docs/lidar-change.md, "Local worker").
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = "485363fd72c4c9d34fdbe19411e0a5e3496ace8170b3f70a6f11fb7ba9349871"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("integration", type=Path, help="SmartImposter pgmaps-integration checkout")
    parser.add_argument("bundle", type=Path, help="PGMaps SmartImposter model bundle")
    args = parser.parse_args()
    integration = args.integration.resolve()
    manifest = (args.bundle / "engine-manifest.json").read_bytes()
    if hashlib.sha256(manifest).hexdigest() != MANIFEST:
        raise ValueError("Expected the PGMaps asset manifest for SmartImposter 9014477")
    tools = json.loads((integration / "toolchain.json").read_text())
    env = {**os.environ, "RUSTUP_TOOLCHAIN": tools["rust"]}
    version = subprocess.check_output(["wasm-bindgen", "--version"], text=True).strip()
    if version != "wasm-bindgen " + tools["wasmBindgen"]:
        raise ValueError("Install wasm-bindgen " + tools["wasmBindgen"])
    destination = ROOT / "public/engines/smartimposter-survey"
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=ROOT) as work:
        source = Path(work) / "source"
        stage = Path(work) / "worker"
        subprocess.run([sys.executable, integration / "scripts/compose.py", "compose", "--out", source], check=True)
        adapter = source / "pgmaps/pgmaps-engine.js"
        if not all(capability in adapter.read_text() for capability in ("lidar-returns-v1", "treegenRevision", "crown-profiles-v1")):
            raise ValueError("Apply the TreeGen and survey overlay patch to the integration checkout first")
        for name, record in json.loads(manifest)["files"].items():
            if not name.startswith("assets/") or ".." in Path(name).parts:
                continue
            data = (args.bundle / name).read_bytes()
            if hashlib.sha256(data).hexdigest() != record["sha256"]:
                raise ValueError("Model integrity check failed for " + name)
            (stage / name).parent.mkdir(exist_ok=True, parents=True)
            (stage / name).write_bytes(data)
        subprocess.run(["node", ROOT / "scripts/trees/bake-treegen.mjs", adapter.parent,
                        stage / "assets", Path(work) / "regional"], check=True)
        target = tools["target"]
        subprocess.run(["cargo", "build", "--release", "--locked", "-p", "si_web_harness",
                        "--target", target, "--features", "pgmaps"], cwd=source, env=env, check=True)
        build = Path(env.get("CARGO_TARGET_DIR", source / "target"))
        subprocess.run(["wasm-bindgen", "--target", "web", "--out-dir", stage / "pkg",
                        build / target / "release/si_web_harness.wasm"], cwd=source, check=True)
        shutil.copy(adapter, stage)
        shutil.copy(adapter.with_name("scene.mjs"), stage)
        shutil.copy(source / "LICENSE", stage / "LICENSE-SMARTIMPOSTER")
        previous = Path(work) / "previous"
        if destination.exists():
            if not (destination / ".local-preview").is_file():
                raise ValueError("Move the existing non-preview worker aside before staging a local build")
            destination.rename(previous)
        try:
            (stage / ".local-preview").touch()
            stage.rename(destination)
        except OSError:
            if previous.exists():
                previous.rename(destination)
            raise
    print("Point the site at it and restart Vite: "
          "VITE_ENGINE_PREVIEW=smartimposter=engines/smartimposter-survey/pgmaps-engine.js")


if __name__ == "__main__":
    main()
