"""Compare a full LAZ scan and a COPC lookup with the same original row IDs."""

import argparse
import json
import statistics
import subprocess
import time
from pathlib import Path
import laspy
import numpy as np
from benchmark_compression import check, file_hash, save


def inside(pts, x, y, width):
    # The study sheet uses integer centimetres from a zero origin.
    return (
        (pts.X >= x * 100)
        & (pts.X < (x + width) * 100)
        & (pts.Y >= y * 100)
        & (pts.Y < (y + width) * 100)
    )


def crop(path, output):
    chunks = []
    ids = []
    start = 0
    with laspy.open(path) as f:
        h = f.header.copy()
        check(
            np.all(h.scales == 0.01)
            and np.all(h.offsets == 0)
            and h.point_count < 2**32,
            "Expected 093G086444",
        )
        for block in f.chunk_iterator(1_000_000):
            selected = np.flatnonzero(inside(block, 511700, 5972150, 250))
            chunks.append(block.array[selected])
            ids.append((start + selected).astype(np.uint32))
            start += len(block)
    rows = np.concatenate(ids)
    original = np.concatenate(chunks)
    check(len(rows) > 0, "Empty crop")
    h.add_extra_dim(laspy.ExtraBytesParams(name="original_row", type=np.uint32))
    pts = laspy.ScaleAwarePointRecord.zeros(len(rows), header=h)
    for field in original.dtype.names:
        pts.array[field] = original[field]
    pts.original_row = rows
    cloud = laspy.LasData(h, pts)
    cloud.update_header()
    cloud.write(output)
    check(
        laspy.read(output).points.array.tobytes() == pts.array.tobytes(),
        "LAZ changed source",
    )
    print(len(rows), "rows", flush=True)


def convert(pdal, src, target):
    pipeline = [
        dict(type="readers.las", filename=str(src)),
        dict(
            type="writers.copc",
            filename=str(target),
            threads=4,
            forward="all",
            extra_dims="all",
            fixed_seed=True,
        ),
    ]
    subprocess.run(
        [pdal, "pipeline", "--stdin"], input=json.dumps(pipeline), text=True, check=True
    )


def read(src, method, xy=None):
    if method == "LAZ":
        data = laspy.read(src)
        return data.points if xy is None else data.points[inside(data, *xy, 50)]
    with laspy.CopcReader.open(src) as f:
        if xy is None:
            return f.query()
        # laspy uses inclusive maxima. Enforce half-open bounds after reading.
        pts = f.query(laspy.copc.Bounds(np.array(xy), np.array(xy) + 50))
        return pts[inside(pts, *xy, 50)]


def verify(pts, other):
    check(len(pts) == len(other), "count mismatch")
    fields = pts.array.dtype.names
    check(set(fields) == set(other.array.dtype.names), "field mismatch")
    check(
        np.array_equal(pts.scales, other.scales)
        and np.array_equal(pts.offsets, other.offsets),
        "scale/offset mismatch",
    )
    recovered = other.array[np.argsort(other.original_row)]
    for field in fields:
        check(np.array_equal(pts.array[field], recovered[field]), field + " mismatch")


def run(args):
    args.work.mkdir(parents=True, exist_ok=True)
    laz = args.work / "crop.laz"
    copc = args.work / "crop.copc.laz"
    source_hash = file_hash(args.source)
    crop(args.source, laz)
    conversion = []
    for _ in range(args.repeats):
        t = time.perf_counter()
        convert(args.pdal, laz, copc)
        conversion.append((time.perf_counter() - t) * 1000)
    with laspy.open(laz) as f, laspy.open(copc) as g:
        check(f.header.parse_crs().equals(g.header.parse_crs()), "CRS mismatch")
    source = read(laz, "LAZ")
    ordered = read(copc, "COPC")
    verify(source, ordered)
    check(
        np.all(np.diff(source.original_row.astype("i8")) > 0),
        "unsorted or duplicate rows",
    )
    result = dict(
        source_sha256=source_hash,
        crop=[511700, 5972150, 511950, 5972400],
        rows=len(source),
        reordered=int(np.count_nonzero(source.original_row != ordered.original_row)),
        convert_ms=conversion,
        queries=[],
        stats={},
    )
    del ordered
    files = {"LAZ": laz, "COPC": copc}
    for xy in [None, (511800, 5972250), (511750, 5972300), (511850, 5972200)]:
        expected = source if xy is None else source[inside(source, *xy, 50)]
        record = {"xy": xy, "points": len(expected), "LAZ": [], "COPC": []}
        for j in range(args.repeats):
            for name in list(files)[:: 1 if j % 2 == 0 else -1]:
                t = time.perf_counter()
                actual = read(files[name], name, xy)
                record[name].append((time.perf_counter() - t) * 1000)
                verify(expected, actual)
                del actual
        result["queries"].append(record)
    for name, path in files.items():
        result["stats"][name] = dict(
            bytes=path.stat().st_size,
            read_ms=statistics.median(result["queries"][0][name]),
            window_ms=statistics.median(
                [v for rec in result["queries"][1:] for v in rec[name]]
            ),
        )
    save(args.output, "spatial", result)
    print(result["stats"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--pdal", default="pdal")
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repeats", type=int, default=3)
    run(parser.parse_args())
