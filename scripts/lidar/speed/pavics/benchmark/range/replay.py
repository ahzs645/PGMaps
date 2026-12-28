"""Reconstruct the two trial modules without changing the installed queue."""

from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import tempfile


def staged():
    here = Path(__file__).resolve().parent
    app = here.parents[1] / "app"
    report = json.loads((here / "range-results.json").read_bytes())
    with tempfile.TemporaryDirectory() as scratch:
        work = Path(scratch)
        for name in ("production_tiles.py", "shared_workers.py"):
            shutil.copyfile(app / name, work / name)
        diff = here / "trial.patch"
        if diff.is_file():
            subprocess.run(["patch", "-s", "-p1"], cwd=work, input=diff.read_bytes(), check=True)
        files = {p.name: p.read_bytes() for p in work.glob("*.py")}
        if {k: hashlib.sha256(v).hexdigest() for k, v in files.items()} != report["tested"]:
            raise ValueError("Reconstructed modules differ from the measured code")
        return files


if __name__ == "__main__":
    print("Verified", *staged())
