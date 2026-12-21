"""Measure PGMaps input buffers, point-label caches and a tree register."""

import argparse
import io
import json
from pathlib import Path

import numpy as np
from inventory_points import decode as decode_core, point_files
import pyarrow as pa
import pyarrow.csv as pacsv
import pyarrow.parquet as parquet
from benchmark_compression import check, encoders, fingerprint, run_trials, save


def stage(file, n, shortlist=False):
    raw = file.read_bytes()
    check(len(raw) % 14 == 0, "Expected 14-byte terrain records")
    rows = np.frombuffer(raw, dtype="u1").reshape(-1, 14)
    cases = []
    for label, encode, decode in encoders():
        cases.append((label, lambda f=encode: f(raw), decode))
        if label in ["LZ4", "Zstd 1", "Zstd 3", "Zstd 9", "Gzip 6"]:
            # Same byte position across all records. Undo the transpose on read.
            cases.append(
                (
                    "Shuffled " + label,
                    lambda f=encode: f(np.ascontiguousarray(rows.T).tobytes()),
                    lambda b, g=decode: np.ascontiguousarray(
                        np.frombuffer(g(b), dtype="u1").reshape(14, -1).T
                    ).tobytes(),
                )
            )

    if shortlist:
        keep = {"Uncompressed", "Shuffled LZ4", "Shuffled Zstd 1", "Shuffled Zstd 3"}
        cases = [case for case in cases if case[0] in keep]

    def verify(name, rebuilt):
        check(rebuilt == raw, name + " staging record mismatch")

    return dict(
        name=file.name,
        rows=len(rows),
        sha256=fingerprint(raw),
        stats=run_trials(cases, n, verify),
    )


def cached(file, n):
    data = decode_core(file.read_bytes())
    names = [
        "original_row",
        "sat",
        "forainet",
        "semantic_sat",
        "semantic_forainet",
        "fixed",
        "variable",
    ]
    arrays = {
        key: np.array(
            [p[idx + 4] for p in data["points"]], dtype="<i4" if idx else "<u4"
        )
        for idx, key in enumerate(names)
    }
    arrays["source_sha256"] = np.asarray(data["source_sha256"])
    arrays["run_id"] = np.asarray(data["run_id"])
    arrays["chunk"] = np.asarray(data["chunk"])

    def pack(compressed=False, values=arrays):
        out = io.BytesIO()
        (np.savez_compressed if compressed else np.savez)(out, **values)
        return out.getvalue()

    def unpack(b):
        with np.load(io.BytesIO(b), allow_pickle=False) as doc:
            return dict(doc)

    cases = [("NPZ DEFLATE", lambda: pack(True), unpack)]
    for label, encode, decode in encoders():
        cases.append(
            (
                "NPZ " + label,
                lambda f=encode: f(pack()),
                lambda b, g=decode: unpack(g(b)),
            )
        )

    def difference():
        # Keep all 32 bits. NumPy unsigned subtraction and addition are modular.
        values = dict(arrays)
        for key in names:
            a = arrays[key]
            values[key] = np.diff(a, prepend=a[:1] * 0)
        return values

    def restore(values):
        for key in names:
            a = values[key]
            np.cumsum(a, dtype=a.dtype, out=a)
        return values

    cases.append(
        (
            "Delta NPZ DEFLATE",
            lambda: pack(True, difference()),
            lambda b: restore(unpack(b)),
        )
    )
    for label, encode, decode in encoders():
        if label in ["LZ4", "Zstd 1", "Zstd 3", "Zstd 9", "Gzip 1"]:
            cases.append(
                (
                    "Delta NPZ " + label,
                    lambda f=encode: f(pack(False, difference())),
                    lambda b, g=decode: restore(unpack(g(b))),
                )
            )

    def verify(name, other):
        check(
            other.keys() == arrays.keys()
            and all(
                other[k].dtype == v.dtype and np.array_equal(other[k], v)
                for k, v in arrays.items()
            ),
            name + " changed label or identity",
        )

    return dict(
        name=file.name,
        rows=len(data["points"]),
        sha256=fingerprint(file.read_bytes()),
        stats=run_trials(cases, n, verify),
    )


def register(file, n):
    raw = file.read_bytes()
    headers = raw.splitlines()[0].decode().split(",")
    # Treat each cell as text to keep identifier formatting, blanks and decimal strings.
    types = pacsv.ConvertOptions(
        column_types={key: pa.string() for key in headers}, strings_can_be_null=False
    )

    def read_csv(data):
        return pacsv.read_csv(
            pa.BufferReader(data),
            convert_options=types,
            read_options=pacsv.ReadOptions(use_threads=False),
        )

    table = read_csv(raw)

    def write_csv():
        sink = pa.BufferOutputStream()
        pacsv.write_csv(table, sink)
        return sink.getvalue().to_pybytes()

    def write_pq(codec, level):
        sink = pa.BufferOutputStream()
        parquet.write_table(table, sink, compression=codec, compression_level=level)
        return sink.getvalue().to_pybytes()

    cases = []
    for label, encode, decode in encoders():
        if label in ["Uncompressed", "Gzip 6", "Zstd 3", "LZ4"]:
            cases.append(
                (
                    "CSV " + label,
                    lambda f=encode: f(write_csv()),
                    lambda b, g=decode: read_csv(g(b)),
                )
            )
    for codec, level in [("NONE", None), ("snappy", None), ("zstd", 3), ("zstd", 9)]:
        cases.append(
            (
                "Parquet " + codec + (str(level) if level else ""),
                lambda c=codec, l=level: write_pq(c, l),
                lambda b: parquet.read_table(pa.BufferReader(b), use_threads=False),
            )
        )

    def verify(name, other):
        check(table.equals(other), name + " changed register")

    return dict(
        name=file.name,
        rows=table.num_rows,
        columns=table.num_columns,
        sha256=fingerprint(raw),
        source_bytes=len(raw),
        stats=run_trials(cases, n, verify),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", type=Path)
    parser.add_argument(
        "--full-stage", type=Path, help="Check the shortlist on every terrain panel"
    )
    parser.add_argument("--points", type=Path)
    parser.add_argument("--register", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--repeats", type=int, default=3)
    args = parser.parse_args()
    if args.points:
        save(
            args.output,
            "cache",
            [
                cached(f, args.repeats)
                for f in sorted(point_files(args.points).values())
            ],
        )
    if args.register:
        save(args.output, "register", [register(args.register, args.repeats)])
    if args.stage:
        files = sorted(
            args.stage.glob("*.bin"), key=lambda f: (f.stat().st_size, f.name)
        )
        selected = [files[round((len(files) - 1) * p)] for p in (0.25, 0.5, 0.75)]
        save(args.output, "stage", [stage(f, args.repeats) for f in selected])

    if args.full_stage:
        files = sorted(args.full_stage.glob("*.bin"))
        check(files, "No terrain panels")
        save(args.output, "full_stage", [stage(f, args.repeats, True) for f in files])
