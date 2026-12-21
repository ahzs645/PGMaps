"""Compare native 1 m DSM reduction on four complete, distinct BC LAZ sheets."""

import argparse
import hashlib
import json
import os
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path
from time import perf_counter

import laspy
import numpy as np

from benchmark_tiles import surface
from faib_sources import OUTPUTS, sha, sheets


def measure(path):
    with laspy.open(path) as f:
        h = f.header
        west, south = np.floor(h.mins[:2]).astype(int)
        east, north = np.ceil(h.maxs[:2]).astype(int)
        expected = h.point_count
    result, seen = surface(path, (west, north, north - south, east - west), None)
    if seen != expected:
        raise ValueError("Incomplete LAZ")
    return dict(
        file=path.name,
        returns=seen,
        cells=int(np.isfinite(result).sum()),
        sha256=hashlib.sha256(result.tobytes()).hexdigest(),
    )


def run(index, folder, repeat):
    info = sheets(index)
    paths = [folder / info[key]["file"] for key in OUTPUTS]
    if any(sha(p) != OUTPUTS[k] for p, k in zip(paths, OUTPUTS)):
        raise ValueError("Unrecognized BC source")
    expected = None
    for workers, threads in ((1, 4), (2, 2), (4, 1)):
        os.environ["RAYON_NUM_THREADS"] = str(threads)
        times = []
        with ProcessPoolExecutor(workers, mp_context=get_context("spawn")) as executor:
            for _ in range(repeat):
                start = perf_counter()
                result = list(executor.map(measure, paths))
                times.append(round(perf_counter() - start, 3))
                if expected is not None and result != expected:
                    raise ValueError("Surface changed")
                expected = result
        print(
            json.dumps(
                dict(workers=workers, threads=threads, seconds=times, results=result)
            ),
            flush=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--index", type=Path, required=True)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--repeat", type=int, default=2)
    args = parser.parse_args()
    if args.repeat < 1:
        parser.error("At least one pass is required")
    run(args.index, args.source, args.repeat)
