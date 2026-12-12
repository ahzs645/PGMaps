"""Versioned gzip point columns for the inventory viewer and offline analyses."""

import argparse
import base64
import gzip
import json
from pathlib import Path
import struct

import numpy as np

MAGIC = b"PGI1"
SCALE = np.array([10**8, 10**8, 100, 100, 1, 1, 1, 1, 1, 1, 1])
MAX_ROWS = 2_000_000
MAX_HEADER = 4096


def encode(core):
    values = np.asarray(core["points"], dtype=np.float64)
    if (
        values.ndim != 2
        or values.shape[1] != len(SCALE)
        or not 0 < len(values) <= MAX_ROWS
    ):
        raise ValueError("Unexpected point count or columns")
    if not np.isfinite(values).all() or (np.abs(values[:, :2]) > [180, 90]).any():
        raise ValueError("Invalid geographic coordinates or non-finite values")
    if np.any((values[:, 4] < 0) | (values[:, 4] >= 2**32)) or np.any(
        np.abs(values * SCALE) > 2**53 - 1
    ):
        raise ValueError("Out of range point value")
    scaled = np.rint(values * SCALE).astype(np.int64)
    if not np.array_equal(scaled / SCALE, values):
        raise ValueError("Point would lose precision")
    meta = {k: core[k] for k in ("source_sha256", "run_id", "chunk")}
    header = json.dumps(
        dict(**meta, n=len(values), first=scaled[0].tolist()), separators=(",", ":")
    ).encode()
    if len(header) > MAX_HEADER:
        raise ValueError("Oversized inventory header")
    diffs = np.diff(scaled, axis=0)
    if (diffs < -(2**31)).any() or (diffs >= 2**31).any():
        raise ValueError("Inventory delta out of range")
    payload = (
        MAGIC
        + struct.pack("<I", len(header))
        + header
        + diffs.T.astype("<i4").tobytes()
    )
    return gzip.compress(payload, compresslevel=9, mtime=0)


def decode(blob):
    if blob[:2] != b"\x1f\x8b":
        old = json.loads(blob)
        if old.get("encoding") != "gzip-base64":
            raise ValueError("Unknown point encoding")
        return json.loads(gzip.decompress(base64.b64decode(old["data"], validate=True)))
    raw = gzip.decompress(blob)
    if len(raw) < 8 or raw[:4] != MAGIC:
        raise ValueError("Unknown point format")
    size = struct.unpack_from("<I", raw, 4)[0]
    if size > MAX_HEADER:
        raise ValueError("Oversized inventory header")
    header = json.loads(raw[8 : 8 + size])
    n = header.pop("n")
    first = np.array(header.pop("first"), dtype=np.int64)
    if (
        not 0 < n <= MAX_ROWS
        or first.shape != SCALE.shape
        or len(raw) != 8 + size + 44 * (n - 1)
    ):
        raise ValueError("Invalid point column length")
    diffs = np.frombuffer(raw, dtype="<i4", offset=8 + size).reshape(11, n - 1)
    rows = np.empty((n, 11), dtype=np.int64)
    rows[0] = first
    rows[1:] = diffs.T
    np.cumsum(rows, axis=0, out=rows)
    points = rows.tolist()
    for row, coords in zip(points, (rows[:, :4] / SCALE[:4]).tolist()):
        row[:4] = coords
    return dict(**header, points=points)


def point_files(folder):
    # Prefer the new format when an earlier build left both assets in place.
    files = {p.stem: p for p in folder.glob("*.json")}
    files.update({p.stem: p for p in folder.glob("*.grid")})
    return files


def write_core(folder, core):
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / (core["chunk"] + ".grid")
    tmp = target.with_suffix(".grid.tmp")
    tmp.write_bytes(encode(core))
    tmp.replace(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("legacy", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    for p in sorted(args.legacy.glob("*.json")):
        core = decode(p.read_bytes())
        if core["chunk"] != p.stem:
            raise ValueError("Wrong inventory chunk")
        write_core(args.output, core)
        new = args.output / (p.stem + ".grid")
        if decode(new.read_bytes()) != core:
            raise ValueError("Point round trip failed")
        print(
            p.name,
            len(core["points"]),
            p.stat().st_size,
            new.stat().st_size,
            flush=True,
        )
