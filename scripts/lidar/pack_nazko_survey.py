"""Combine the verified, numeric Nazko products and optional Revelstoke pair into a seekable local PGMaps review file."""

import argparse
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re

MAGIC = b"PGMAPS-NAZKO-1\n"
HEADER = 512
DIGESTS = Path(__file__).resolve().parents[2] / "src/pages/dev-lidar/explorer/reviewHashes.ts"


def fingerprints():
    values = re.findall(r"['\"]([0-9a-f]{64})['\"]", DIGESTS.read_text())
    if len(values) != 30:
        raise ValueError("Missing reference fingerprints")
    return values[:29], values[29]


def members(overview: Path, terrain: Path, detail_dir: Path):
    yield overview.read_bytes()
    yield terrain.read_bytes()
    index = json.loads((detail_dir / "detail-index.json").read_text())
    if len(index) != 25 or sum(row["count"] for row in index) != 3_242_039:
        raise ValueError("Expected 25 complete tiles at depths 0–3")
    with (detail_dir / "Nazko-detail.pgmaps").open("rb") as points:
        for tile, row in enumerate(index, 1):
            if row["tile"] != tile or row["offset"] != points.tell():
                raise ValueError("Invalid tile directory")
            part = points.read(row["bytes"])
            if sha256(part).hexdigest() != row["sha256"]:
                raise ValueError(f"Compressed checksum mismatch for tile {tile}")
            yield part
        if points.read(1):
            raise ValueError("Trailing bytes after tile 25")


def pack(overview: Path, terrain: Path, detail_dir: Path, output: Path, pair_dir: Path | None = None):
    parts = list(members(overview, terrain, detail_dir))
    if pair_dir:
        parts.extend((pair_dir / f"{i}.preview").read_bytes() for i in (3792, 3793))
    # Recompression can differ across zlib versions. Verify decoded bytes before saving.
    expected, archive = fingerprints()
    for index, part in enumerate(parts):
        if len(part) > 12 * 1024**2:
            raise ValueError(f"Oversized member at index {index}")
        digest = sha256(gzip.decompress(part)).hexdigest()
        if digest != expected[index] and not (index == 0 and digest == archive):
            raise ValueError(f"Unrecognized product at index {index}")
    header = (b"PGMAPS-LIDAR-1\n" if pair_dir else MAGIC) + b",".join(str(len(chunk)).encode("ascii") for chunk in parts)
    if len(header) > HEADER:
        raise ValueError("Oversized directory")
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("xb") as target:
        target.write(header.ljust(HEADER, b" "))
        for chunk in parts:
            target.write(chunk)
    print(f"Saved {output.name}, {output.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--overview", type=Path, required=True)
    parser.add_argument("--terrain", type=Path, required=True)
    parser.add_argument("--detail-dir", type=Path, required=True)
    parser.add_argument("--pair-dir", type=Path, help="Directory containing 3792.preview and 3793.preview")
    parser.add_argument("--output", type=Path, required=True)
    pack(**vars(parser.parse_args()))
