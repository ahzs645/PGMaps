"""Audit the single OA-0568 source and recover only its intact, full LAZ chunks.

Run outside production. Dependencies: laspy, laszip, lazrs, numpy, pyproj.
The input and retained point digest pin this exception to one reviewed file.
The optional manifest records hashes, counts, bounds and a LAZ chunk table.
"""

import argparse
import hashlib
import io
import json
from pathlib import Path
import shutil
import struct
import tempfile

import laspy
import lazrs
import numpy as np
from pyproj import Transformer


SOURCE = "b483f23cd30de46489dae073c1b66ec0a26d3a29606e8b7a1fa4e67e0a583360"
POINTS = "95d6abc2920368a27228a929b7ce346f6b00442c1e62fd35c51ddbb136db9d03"
REBUILT = "13c2e7f53b13b5e07cfeecad25c87c612e897a200c021a8971801c6daec4d61a"
CHUNK = 50_000
KEEP = 91
OFFSET = 571


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(path):
    with path.open("rb") as src:
        return hashlib.file_digest(src, "sha256").hexdigest()


def inspect(path, backend, original):
    """Read one chunk at a time and compare the entire retained point stream."""
    digest = hashlib.sha256()
    counts = np.zeros(15, dtype=np.int64)
    low, high = np.full(3, np.inf), np.full(3, -np.inf)
    with laspy.open(path, laz_backend=backend) as src:
        h = src.header
        expected = 4_568_742 if original else KEEP * CHUNK
        require(h.point_count == expected and h.offset_to_point_data == OFFSET, "Unexpected layout")
        require(h.parse_crs().to_epsg() == 3156, "Unexpected UTM reference")
        project = Transformer.from_crs(3156, 3153, always_xy=True)
        vlr = lazrs.LazVlr(h.vlrs.get("LasZipVlr")[0].record_data_bytes())
        for _ in range(KEEP):
            r = src.read_points(CHUNK)
            require(len(r) == CHUNK, "Short chunk")
            digest.update(r.array.tobytes())
            a, b = np.asarray(r.return_number), np.asarray(r.number_of_returns)
            require(((a > 0) & (a <= b)).all(), "Malformed retained return")
            counts += np.bincount(a, minlength=16)[1:]
            xyz = np.array([r.x, r.y, r.z])
            low, high = np.minimum(low, xyz.min(axis=1)), np.maximum(high, xyz.max(axis=1))
            x, y = project.transform(*xyz[:2])
            require(
                ((885262 <= x) & (x < 886876) & (1179639 < y) & (y <= 1181081)).all(),
                "Return outside the planned grid",
            )
        require(digest.hexdigest() == POINTS, "Point digest differs")
        if original:
            tail = src.read_points(expected - KEEP * CHUNK)
            a, b = np.asarray(tail.return_number), np.asarray(tail.number_of_returns)
            require(np.count_nonzero((a == 0) | (a > b)) == 72, "Unexpected final chunk")
        else:
            require(np.array_equal(h.number_of_points_by_return, counts), "Incorrect return counts")
            require(np.array_equal(h.mins, low) and np.array_equal(h.maxs, high), "Incorrect bounds")
    return counts.tolist(), np.column_stack((high, low)).ravel().tolist(), vlr


def recover(source, output, manifest=None):
    """Copy 91 compressed chunks unchanged and rebuild only the LAS metadata and index."""
    require(sha(source) == SOURCE, "Different source. Review it before attempting recovery.")
    if output.exists() or (manifest and (manifest.exists() or manifest.resolve() == output.resolve())):
        raise FileExistsError("Use distinct new paths for the candidate and manifest.")
    backends = (laspy.LazBackend.Lazrs, laspy.LazBackend.Laszip)
    counts, bounds, vlr = inspect(source, backends[0], True)
    require(inspect(source, backends[1], True)[:2] == (counts, bounds), "Readers disagree")
    with source.open("rb") as src, tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        header = bytearray(src.read(OFFSET))
        entries = lazrs.read_chunk_table(src, vlr)
        require(len(entries) == KEEP + 1 and all(n == CHUNK for n, _ in entries), "Chunk layout")
        require(src.tell() == OFFSET + 8, "Unexpected first chunk offset")
        length = sum(size for _, size in entries[:KEEP])
        table = io.BytesIO()
        lazrs.write_chunk_table(table, entries[:KEEP], vlr)
        # LAS 1.4 stores both legacy and extended return counts for point format 1.
        # The eight bytes following the VLRs point to the new LAZ chunk table.
        struct.pack_into("<6I", header, 107, KEEP * CHUNK, *counts[:5])
        struct.pack_into("<6d", header, 179, *bounds)
        struct.pack_into("<16Q", header, 247, KEEP * CHUNK, *counts)
        candidate = Path(tmp) / "candidate.laz"
        with candidate.open("xb") as dest:
            dest.write(header)
            dest.write(struct.pack("<Q", OFFSET + 8 + length))
            left = length
            while left:
                block = src.read(min(left, 1024 * 1024))
                require(block, "Short compressed stream")
                dest.write(block)
                left -= len(block)
            dest.write(table.getvalue())
        for backend in backends:
            inspect(candidate, backend, False)
        require(sha(candidate) == REBUILT, "Output differs from the PAVICS pilot")
        receipt = dict(
            source=SOURCE,
            points=POINTS,
            output=sha(candidate),
            counts=counts,
            bounds=bounds,
            length=length,
            table=table.getvalue().hex(),
        )
        with candidate.open("rb") as src_copy, output.open("xb") as target:
            shutil.copyfileobj(src_copy, target)
        require(sha(output) == receipt["output"], "Copy failed")
        if manifest:
            with manifest.open("x") as dest:
                json.dump(receipt, dest)
        return receipt["output"]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--manifest", type=Path)
    args = parser.parse_args()
    print(recover(args.source, args.output, args.manifest))
