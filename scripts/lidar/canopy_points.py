"""Replay the buffered terrain interpolation to recover individual canopy returns."""

import argparse
import json
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from faib_sources import BUFFER, PANEL, POINT, region
from faib_terrain import terrain


def pack(x, y, h):
    # Store each point once at the archive precision, without voxel thinning.
    valid = np.isfinite(h) & (h >= 2)
    x, y, h = x[valid], y[valid], h[valid]
    if (
        np.any(x % 10)
        or np.any(y % 10)
        or np.any(h > 655.35)
        or np.any(x < 0)
        or np.any(y < 0)
        or np.any(x >= PANEL * 1000)
        or np.any(y >= PANEL * 1000)
    ):
        raise ValueError("Expected centimetre XY on a 200 m panel")
    return np.column_stack([x // 10, y // 10, np.rint(100 * h)]).astype("<u2")


def extract(args):
    path, stage, dest = args
    panel = tuple(map(int, path.stem.split("_")))
    points = None

    def capture(x, y, h):
        nonlocal points
        points = pack(x, y, h)

    _, chm, height, *_ = terrain(panel, stage, BUFFER, capture=capture)
    with np.load(path) as stored:
        if not np.array_equal(chm, stored["chm"], equal_nan=True) or not np.array_equal(
            height, stored["height"]
        ):
            raise ValueError(
                f"Replayed point heights differ from the archived panel {path}"
            )
    if points is None:
        points = np.empty((0, 3), dtype="<u2")
    np.save(dest / (path.stem + ".npy"), points, allow_pickle=False)
    return path.stem, len(points)


def run(work, output, workers):
    stage = work / "stage"
    sources = region(stage)
    for key, digest in sources.items():
        folder = stage / key
        meta = json.loads((folder / "source.json").read_text())
        if (
            meta["sha256"] != digest
            or meta["xy_step_mm"] != 10
            or sum(f.stat().st_size for f in folder.glob("*.bin"))
            != meta["retained"] * POINT.itemsize
        ):
            raise ValueError(f"Unexpected stage for {key}")
    paths = sorted((work / "terrain").glob("*/*.npz"), reverse=True)
    if (
        len(paths)
        != json.loads((work / "terrain/completed.json").read_text())["panels"]
    ):
        raise ValueError("Incomplete terrain")
    output.mkdir(parents=True)
    counts = {}
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for k, n in pool.map(extract, ((p, stage, output) for p in paths)):
            counts[k] = n
            if len(counts) % 20 == 0:
                print(len(counts), len(paths), sum(counts.values()), flush=True)
    (output / "complete.json").write_text(
        json.dumps(dict(panels=counts, sources=sources), indent=2)
    )
    print("Verified", len(counts), sum(counts.values()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=3, choices=[1, 2, 3, 4])
    run(**vars(parser.parse_args()))
