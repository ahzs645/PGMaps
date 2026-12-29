"""Time independent LAZ workers on four disjoint quarters of the pinned BC tile.

Only the cell-local DSM aggregation is tiled. No terrain or crown decisions
are made across artificial boundaries. Temporary files are private to this run.
"""

import argparse
from concurrent.futures import ProcessPoolExecutor
from contextlib import ExitStack
import hashlib
import json
from multiprocessing import get_context
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from time import perf_counter

import laspy
import numpy as np
import rasterio

from process import ANALYSIS_FIELDS, SOURCE_SHA


def cells(p, grid):
    west, north, height, width = grid
    col = np.clip((np.asarray(p.x) - west).astype("int32"), 0, width - 1)
    row = np.clip((north - np.asarray(p.y)).astype("int32"), 0, height - 1)
    return row, col


def split(source, grid, paths):
    _, _, height, width = grid
    with laspy.open(source) as reader, ExitStack() as stack:
        writers = [
            stack.enter_context(laspy.open(p, mode="w", header=reader.header))
            for p in paths
        ]
        for points in reader.chunk_iterator(1_000_000):
            r, c = cells(points, grid)
            owner = 2 * (r >= height // 2) + (c >= width // 2)
            for i, writer in enumerate(writers):
                mask = owner == i
                if mask.any():
                    writer.write_points(points[mask])


def surface(path, grid, tile):
    _, _, height, width = grid
    h, w = (height, width) if tile is None else (height // 2, width // 2)
    result = np.full(h * w, -np.inf, dtype="float32")
    seen = 0
    with laspy.open(path, decompression_selection=ANALYSIS_FIELDS) as reader:
        for p in reader.chunk_iterator(1_000_000):
            seen += len(p)
            r, c = cells(p, grid)
            if tile is not None:
                r -= h * (tile // 2)
                c -= w * (tile % 2)
            if (r < 0).any() or (r >= h).any() or (c < 0).any() or (c >= w).any():
                raise ValueError("Outside local grid")
            cls = np.asarray(p.classification)
            ok = (
                (cls != 7)
                & (cls != 12)
                & (cls != 18)
                & ~np.asarray(p.withheld, dtype=bool)
            )
            np.maximum.at(
                result, (r * w + c)[ok], np.asarray(p.z)[ok].astype("float32")
            )
    return result.reshape(h, w), seen


def run(source, reference, repeat):
    with source.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != SOURCE_SHA:
            raise ValueError("Expected the pinned LAZ")
    with rasterio.open(reference) as ds:
        target = ds.read(1, masked=True)
        if ds.res != (1, 1) or ds.shape != (1396, 1648) or ds.crs.to_epsg() != 3157:
            raise ValueError("Expected native 1 m DSM")
        grid = (ds.bounds.left, ds.bounds.top, ds.height, ds.width)
    with TemporaryDirectory(prefix="pgmaps-quarters-") as tmp:
        paths = [Path(tmp) / f"quarter-{i}.laz" for i in range(4)]
        start = perf_counter()
        split(source, grid, paths)
        print(
            json.dumps(
                {
                    "split_s": round(perf_counter() - start, 3),
                    "bytes": sum(p.stat().st_size for p in paths),
                }
            ),
            flush=True,
        )
        expected = None
        for workers, threads in ((1, 1), (1, 4), (2, 2), (4, 1)):
            os.environ["RAYON_NUM_THREADS"] = str(threads)
            durations = []
            # Spawn avoids inheriting the parent's initialized Rayon pool.
            with ProcessPoolExecutor(workers, mp_context=get_context("spawn")) as pool:
                for _ in range(repeat + 1):
                    start = perf_counter()
                    parts = list(pool.map(surface, paths, [grid] * 4, range(4)))
                    result = np.block(
                        [[parts[0][0], parts[1][0]], [parts[2][0], parts[3][0]]]
                    )
                    durations.append(round(perf_counter() - start, 3))
                    if sum(part[1] for part in parts) != 84_608_005:
                        raise ValueError("Incomplete return coverage")
                    valid = ~np.ma.getmaskarray(target)
                    np.testing.assert_array_equal(result[valid], target.data[valid])
                    digest = hashlib.sha256(result.tobytes()).hexdigest()
                    if expected is not None and expected != digest:
                        raise ValueError("Worker results changed")
                    expected = digest
            print(
                json.dumps(
                    dict(
                        workers=workers,
                        decoder_threads=threads,
                        cold_s=durations[0],
                        warm_s=durations[1:],
                        median_s=float(np.median(durations[1:])),
                        cells=int(valid.sum()),
                        sha256=digest,
                    )
                ),
                flush=True,
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--dsm", required=True, type=Path)
    parser.add_argument("--repeat", default=3, type=int)
    args = parser.parse_args()
    run(args.source, args.dsm, args.repeat)
