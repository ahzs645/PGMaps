"""Recorded fields of the inventory cores' returns, for the explorer.

A core keeps the row number of each return in the LiDAR BC tile. This reads those
rows from the tile and writes what the scanner recorded for them beside the core:
intensity, returns, class, scan angle, flight line and GPS time. The core files
and every analysis made from them stay as they are.

python scripts/lidar/inventory_returns.py bc_093g086_…laz
"""

import argparse
import gzip
import hashlib
import json
from pathlib import Path
import struct

import numpy as np

MAGIC = b"PGR1"
POINTS = Path("src/pages/dev-lidar/inventory/points")
# In this order in the file. The explorer's reader has the same list.
COLUMNS = (
    ("intensity", "<u2"),
    ("returns", "u1"),
    ("classification", "u1"),
    ("scan_angle", "<i2"),
    ("point_source", "<u2"),
    ("gps_time", "<f8"),
)


def pack(values, dtype):
    """Differences between rows, with the first bytes of all rows before the second."""
    values = np.asarray(values)
    if not np.array_equal(values.astype(dtype), values):
        raise ValueError("Recorded value would change")
    raw = values.astype(dtype).view("<u" + dtype[-1])
    diffs = np.diff(raw, prepend=raw.dtype.type(0))
    return diffs.view(np.uint8).reshape(len(raw), -1).T.tobytes()


def unpack(data, n, dtype):
    size = int(dtype[-1])
    diffs = np.frombuffer(data, np.uint8).reshape(size, n).T.copy()
    raw = np.cumsum(diffs.view("<u" + dtype[-1])[:, 0], dtype="<u" + dtype[-1])
    return raw.view(dtype)


def encode(core, fields):
    n = len(core["points"])
    if any(len(fields[name]) != n for name, _ in COLUMNS):
        raise ValueError("Recorded fields do not cover the core")
    meta = {k: core[k] for k in ("source_sha256", "run_id", "chunk")}
    header = json.dumps(dict(**meta, n=n), separators=(",", ":")).encode()
    body = b"".join(pack(fields[name], dtype) for name, dtype in COLUMNS)
    return gzip.compress(
        MAGIC + struct.pack("<I", len(header)) + header + body,
        compresslevel=9,
        mtime=0,
    )


def decode(blob):
    raw = gzip.decompress(blob)
    if raw[:4] != MAGIC:
        raise ValueError("Unknown return fields")
    at = 8 + struct.unpack_from("<I", raw, 4)[0]
    header = json.loads(raw[8:at])
    fields = {}
    for name, dtype in COLUMNS:
        end = at + header["n"] * int(dtype[-1])
        fields[name] = unpack(raw[at:end], header["n"], dtype)
        at = end
    if at != len(raw):
        raise ValueError("Invalid return fields length")
    return header, fields


def recorded(rows):
    """Fields of LAS 1.4 rows by the names used here."""
    return {
        "intensity": rows["intensity"],
        # Return number in the low half of the byte and returns in the pulse in the high half, as in the file.
        "returns": rows["bit_fields"],
        "classification": rows["classification"],
        "scan_angle": rows["scan_angle"],
        "point_source": rows["point_source_id"],
        "gps_time": rows["gps_time"],
    }


def read_rows(tile, wanted):
    """The tile's rows with these sorted numbers, without holding the other rows."""
    import laspy

    parts, start = [], 0
    with laspy.open(tile) as file:
        scale, offset = file.header.scales[2], file.header.offsets[2]
        for points in file.chunk_iterator(5_000_000):
            first, last = np.searchsorted(wanted, [start, start + len(points)])
            parts.append(points.array[wanted[first:last] - start].copy())
            start += len(points)
    rows = np.concatenate(parts)
    if len(rows) != len(wanted):
        raise ValueError("The tile has fewer returns than the cores refer to")
    return rows, rows["Z"] * scale + offset


def main():
    from inventory_points import decode as decode_core

    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("tile", type=Path)
    parser.add_argument("--points", type=Path, default=POINTS)
    args = parser.parse_args()
    cores = [decode_core(p.read_bytes()) for p in sorted(args.points.glob("*.grid"))]
    with args.tile.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    if any(core["source_sha256"] != digest for core in cores):
        raise ValueError("The cores were cut from another tile")
    ids = [np.array([p[4] for p in core["points"]], dtype=np.int64) for core in cores]
    wanted = np.unique(np.concatenate(ids))
    rows, elevation = read_rows(args.tile, wanted)
    for core, own in zip(cores, ids):
        at = np.searchsorted(wanted, own)
        # The core also keeps the elevation, so a wrong row cannot pass unnoticed.
        if np.abs(elevation[at] - [p[2] for p in core["points"]]).max() > 0.006:
            raise ValueError("Row numbers do not match in " + core["chunk"])
        fields = recorded(rows[at])
        blob = encode(core, fields)
        if any(not np.array_equal(decode(blob)[1][k], v) for k, v in fields.items()):
            raise ValueError("Recorded fields changed in " + core["chunk"])
        target = args.points / (core["chunk"] + ".returns")
        target.write_bytes(blob)
        print(target.name, len(own), len(blob), flush=True)


if __name__ == "__main__":
    main()
