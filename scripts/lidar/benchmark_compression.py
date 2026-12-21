"""Lossless LiDAR benchmark. All outputs are separate from deployment assets."""

import argparse
import gzip
import hashlib
import io
import json
import lzma
import random
import statistics
import time
from collections import defaultdict
from pathlib import Path

import brotli
import laspy
import lz4.frame
import numpy as np
import zstandard as zstd


def encoders():
    yield "Uncompressed", lambda b: b, lambda b: b
    yield "LZ4", lz4.frame.compress, lz4.frame.decompress
    for level in (1, 3, 9):
        yield f"Zstd {level}", zstd.ZstdCompressor(
            level=level
        ).compress, zstd.ZstdDecompressor().decompress
    for level in (1, 6):
        yield f"Gzip {level}", lambda b, k=level: gzip.compress(
            b, compresslevel=k, mtime=0
        ), gzip.decompress
    yield "Brotli 4", lambda b: brotli.compress(b, quality=4), brotli.decompress
    yield "XZ 3", lambda b: lzma.compress(b, preset=3), lzma.decompress


def fingerprint(raw):
    return hashlib.sha256(raw).hexdigest()


def check(value, msg):
    if not value:
        raise ValueError(msg)


def file_hash(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def save(output, section, records):
    output.mkdir(parents=True, exist_ok=True)
    (output / f"{section}.json").write_text(
        json.dumps(records, indent=2, allow_nan=False) + "\n"
    )


def run_trials(cases, n, check_output):
    """Time memory buffers and check fidelity outside measured sections."""
    rng = random.Random(20261211)
    results = defaultdict(list)
    for run in range(n):
        order = cases.copy()
        rng.shuffle(order)
        for label, encode, decode in order:
            start = time.perf_counter()
            packed = encode()
            middle = time.perf_counter()
            rebuilt = decode(packed)
            end = time.perf_counter()
            check_output(label, rebuilt)
            results[label].append(
                dict(
                    bytes=len(packed),
                    write_ms=(middle - start) * 1000,
                    read_ms=(end - middle) * 1000,
                )
            )
            del rebuilt, packed
    return {
        label: {
            "bytes": max(t["bytes"] for t in ts),
            "write_ms": statistics.median(t["write_ms"] for t in ts),
            "read_ms": statistics.median(t["read_ms"] for t in ts),
            "runs": ts,
        }
        for label, ts in results.items()
    }


def to_las(cloud, backend):
    buf = io.BytesIO()
    cloud.write(buf, do_compress=backend is not None, laz_backend=backend)
    return buf.getvalue()


def point_benchmark(path, npoints, repeats):
    with laspy.open(path) as r:
        start = (r.header.point_count - npoints) // 2
        check(start >= 0, "Source smaller than benchmark block")
        r.seek(start)
        points = r.read_points(npoints)
        cloud = laspy.LasData(r.header.copy(), points)
        cloud.update_header()

    def vlrs(c):
        return [
            (v.user_id, v.record_id, v.record_data_bytes())
            for v in c.header.vlrs
            if v.user_id != "laszip encoded"
        ]

    raw = to_las(cloud, None)

    def read(data, backend=None):
        return laspy.read(io.BytesIO(data), laz_backend=backend)

    def verify(name, other):
        check(
            other.points.array.tobytes() == points.array.tobytes(),
            name + " point mismatch",
        )
        check(
            np.array_equal(other.header.scales, cloud.header.scales)
            and np.array_equal(other.header.offsets, cloud.header.offsets)
            and vlrs(cloud) == vlrs(other),
            name + " header mismatch",
        )

    cases = []
    for key, backend in [
        ("LAS", None),
        ("LAZ parallel", laspy.LazBackend.LazrsParallel),
        ("LAZ serial", laspy.LazBackend.Lazrs),
        ("LAZ LASzip", laspy.LazBackend.Laszip),
    ]:
        if backend is not None and not backend.is_available():
            continue
        cases.append(
            (
                key,
                lambda b=backend: to_las(cloud, b),
                lambda data, b=backend: read(data, b),
            )
        )
    for label, encode, decode in encoders():
        if label != "Uncompressed":
            cases.append(
                (
                    label,
                    lambda f=encode: f(to_las(cloud, None)),
                    lambda data, g=decode: read(g(data)),
                )
            )
    stats = run_trials(cases, repeats, verify)
    return dict(
        name=path.name,
        sha256=file_hash(path),
        first_row=start,
        points=len(points),
        point_format=cloud.header.point_format.id,
        las_bytes=len(raw),
        point_sha256=fingerprint(points.array.tobytes()),
        stats=stats,
    )


def wrap(path):
    # Stream the actual file through one compressor. Chunk boundaries do not reset it.
    import zlib

    ref = file_hash(path)
    out = {}
    for name, c, d in [
        (
            "Zstd 3",
            zstd.ZstdCompressor(level=3).compressobj(),
            zstd.ZstdDecompressor().decompressobj(),
        ),
        ("Gzip 6", zlib.compressobj(6, wbits=31), zlib.decompressobj(31)),
    ]:
        n = 0
        dur = 0
        digest = hashlib.sha256()
        with path.open("rb") as f:
            while True:
                b = f.read(4 * 1024 * 1024)
                start = time.perf_counter()
                part = c.compress(b) if b else c.flush()
                dur += time.perf_counter() - start
                n += len(part)
                digest.update(d.decompress(part))
                if not b:
                    break
        digest.update(d.flush())
        check(digest.hexdigest() == ref, name + " wrapper mismatch")
        out[name] = dict(bytes=n, encode_s=dur)
    return dict(source=path.name, sha256=ref, bytes=path.stat().st_size, stats=out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--sources", type=Path, nargs="+")
    parser.add_argument("--points", type=int, default=500000)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--wrap", type=Path)
    args = parser.parse_args()
    if args.sources:
        samples = []
        for path in args.sources:
            result = point_benchmark(path, args.points, args.repeats)
            samples.append(result)
            print(
                path.name,
                {k: v["bytes"] for k, v in result["stats"].items()},
                flush=True,
            )
            save(args.output, "points", samples)
    if args.wrap:
        save(args.output, "wrapper", wrap(args.wrap))


if __name__ == "__main__":
    main()
