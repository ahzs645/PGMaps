"""Reconstruct the exact scheduler challenger from its pinned control, outside the live app."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tempfile

CONTROL = "39cb7c40d7f37e50640a0d01362dcb71cb9fdc44742a45ad8ca4d69f83768620"
CANDIDATE = "f6615b5db428c13a375c45472e0221c177d0c1d4280f2579b0b531c66009f37b"


def prepare(source, destination):
    before = source.read_bytes()
    if hashlib.sha256(before).hexdigest() != CONTROL:
        raise ValueError("This comparison requires dense-QBGbu1tB/app/shared_workers.py")
    delta = Path(__file__).resolve().parent / "tests" / "priority.patch"
    with tempfile.TemporaryDirectory() as work:
        path = Path(work) / "shared_workers.py"
        path.write_bytes(before)
        subprocess.run(["patch", "-s", "-p1"], cwd=work, input=delta.read_bytes(), check=True)
        result = path.read_bytes()
    if hashlib.sha256(result).hexdigest() != CANDIDATE:
        raise ValueError("The reconstructed scheduler differs from the tested source")
    with destination.open("xb") as f:
        f.write(result)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("control", type=Path)
    ap.add_argument("destination", type=Path)
    args = ap.parse_args()
    prepare(args.control, args.destination)
