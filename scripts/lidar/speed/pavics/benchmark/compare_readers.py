"""Compare two rs_tile executables on temporary synthetic LAZ files, including late rounding."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

import laspy
import numpy as np


def write_points(path, fmt, centimetres=False):
    rng = np.random.default_rng(416)
    n = 154_733  # partial LAZ chunks and non-aligned packing and border blocks
    header = laspy.LasHeader(point_format=fmt, version="1.4" if fmt >= 6 else "1.2")
    header.scales = [0.01, 0.01, 0.001] if centimetres else [0.001] * 3
    header.offsets = [500000.0, 5940000.0, 0.0]
    las = laspy.LasData(header)
    las.X = rng.integers(-31000, 31001, size=n, dtype=np.int32)
    las.Y = rng.integers(-31000, 31001, size=n, dtype=np.int32)
    las.Z = rng.integers(450000, 483000, size=n, dtype=np.int32)
    if centimetres:
        las.X = las.X // 10
        las.Y = las.Y // 10
    las.classification = rng.choice([1, 2, 2, 3, 4, 5, 7, 9, 12, 18], n).astype(np.uint8)
    las.withheld = (np.arange(n) % 23 == 0).astype(np.uint8)
    if fmt >= 6:
        las.overlap = (np.arange(n) % 19 == 0).astype(np.uint8)
    las.return_number = rng.integers(1, 3, size=n, dtype=np.uint8)
    las.number_of_returns = np.full(n, 2, dtype=np.uint8)
    las.write(path)


def run(binary, source, folder, albers, settings, threads, axes=False, reload=False, ahead=False):
    env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR") if k in os.environ}
    env.update(settings)
    args = [
        binary,
        source,
        folder,
        "--dump-returns",
        folder / "r.ret",
        "--border-out",
        folder / "edge.border",
        "--threads",
        str(threads),
    ]
    if ahead:
        args.extend(["--fuse-laz", "--skip-unused-edges"])
    if axes and albers and not reload:
        args.append("--cache-utm")
    if reload:
        args.extend(["--returns", source, "--direct-returns"])
        args[1] = "x"
    if albers:
        if not reload:
            args.append("--albers")
    else:
        args.extend(
            [
                "--grid",
                "499968,5940032,64,64",
                "--border-boxes",
                "499960,5939960,499980,5940033;500019,5939960,500040,5940033",
            ]
        )
    subprocess.run(args, env=env, check=True, stdout=subprocess.DEVNULL)
    files = ("r.ret", "edge.border", "bem.f32", "chm.f32")
    if settings.get("EDGE_OUT"):
        files += ("bem_edge.f32", "chm_edge.f32")
    result = {}
    for name in files:
        data = (folder / name).read_bytes()
        assert data, name
        result[name] = hashlib.sha256(data).hexdigest()
    assert (folder / "edge.border").stat().st_size % 25 == 0
    assert np.isfinite(np.fromfile(folder / "chm.f32", dtype="<f4")).any()
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--axes", action="store_true", help="verify exact UTM caching and direct reload")
    parser.add_argument("--ahead", action="store_true", help="check fused chunks and optional edge work")
    parser.add_argument("control", type=Path)
    parser.add_argument("candidate", type=Path)
    args = parser.parse_args()
    if not __debug__ or args.control.samefile(args.candidate):
        raise SystemExit("Use two separate builds and enable assertions.")
    with tempfile.TemporaryDirectory() as temp:
        base = Path(temp)
        for fmt in (3, 6):
            source = base / f"synthetic-{fmt}.laz"
            write_points(source, fmt, args.axes)
            cases = [
                (False, {}),
                (True, {}),
                (True, {"ROUND_AFTER": "1", "DROP_OVERLAP": "chm", "QUANTIZE_Z": "0.01"}),
                (False, {"QUANTIZE": "0", "DROP_OVERLAP": "keep", "CHM_DROP_CLASSES": "2,9"}),
            ]
            if args.ahead:
                cases.extend(
                    [
                        (False, {"EDGE_OUT": "1"}),
                        (False, {"KILL_M": "2", "BEM_KILL_M": "1"}),
                        (True, {"BEM_KILL_M": "3"}),
                        (True, {"KILL_M": "4", "READ_BATCH_POINTS": "120000"}),
                    ]
                )
            for albers, extra in cases:
                settings = {"READ_BATCH_POINTS": "160000" if args.ahead else "60000", **extra}
                control = run(args.control.resolve(), source, base / "old", albers, settings, 1)
                candidate = run(
                    args.candidate.resolve(),
                    source,
                    base / "new",
                    albers,
                    settings,
                    3 if args.ahead else 4,
                    axes=args.axes,
                    ahead=args.ahead,
                )
                assert control == candidate, (fmt, albers, extra, control, candidate)
                if args.axes:
                    if albers:
                        meta = json.loads((base / "new" / "rs_tile.json").read_text())
                        assert "utm_table_s" in meta["timings_s"]
                    loaded = run(
                        args.candidate.resolve(),
                        base / "new" / "r.ret",
                        base / "loaded",
                        albers,
                        settings,
                        4,
                        reload=True,
                        ahead=args.ahead,
                    )
                    assert loaded == control, (fmt, albers, extra, loaded, control)
                print("identical", fmt, albers, json.dumps(extra))


if __name__ == "__main__":
    main()
