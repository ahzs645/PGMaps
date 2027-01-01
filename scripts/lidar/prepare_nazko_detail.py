#!/usr/bin/env python3
"""Write an optional, local, seekable Nazko detail pack from the reviewed HAR.

  python prepare_nazko_detail.py --source 3dtrees.earth.har --detail-dir ./output

Requires NumPy and Brotli. See prepare_nazko_preview.py for source and attribution.
The complete Potree levels 0 through 3 provide 3,242,039 spatially sampled rows.
Level 4 has unequal coverage and is deliberately excluded. A detail tile includes
the preview points inside it. Replace them when viewing detail to avoid duplicates.

Nazko-detail.pgmaps is 25 independent gzip members, ordered south to north and
west to east in each row. Use detail-index.json from the same build. Its byte
offsets, lengths and SHA-256 digests refer to compressed bytes and may depend on
the zlib version. Each member's XY remains local to the whole plot. Each
version 2 member has the same 27 point columns as the version 2 preview.
"""

import argparse
import gzip
import hashlib
import io
import json
from contextlib import ExitStack
from pathlib import Path

import numpy as np

from prepare_nazko_preview import (
    NODE,
    ORIGIN,
    POINT_COLUMNS,
    SOURCE_COUNT,
    decode_columns,
    display_rows,
    load_ranges,
    require,
    selected_responses,
    validate_source,
)


LEVELS = ((1, 44_128), (4, 155_589), (16, 679_306), (125, 2_363_016))
DETAIL_COUNT = sum(returns for _, returns in LEVELS)
OCTREE_SIZE = 327_869_285
TILES = 25


def detail_nodes(hierarchy):
    """Walk only complete coarse levels, in Potree breadth-first order."""
    paths = [()]
    entries = []
    for expected_nodes, expected_count in LEVELS:
        require(len(paths) == expected_nodes, "Incomplete level")
        children = []
        total = 0
        for path in paths:
            require((len(entries) + 1) * NODE.size <= len(hierarchy), "Truncated hierarchy")
            kind, mask, count, offset, size = NODE.unpack_from(hierarchy, NODE.size * len(entries))
            require(kind != 2 and size > 0, "Missing coarse node")
            entries.append((path, count, offset, size))
            children.extend((*path, bit) for bit in range(8) if mask & (1 << bit))
            total += count
        require(total == expected_count, "Unexpected level size")
        paths = children
    return entries


def load_nodes(source):
    # The first complete traversal ends at entry 769. Keep only the octree
    # responses named by the hierarchy, regardless of network arrival order.
    window = range(352, 770)
    responses = selected_responses(source, {13, 232, 234, 236, *window})
    meta, hierarchy = validate_source(responses)
    nodes = detail_nodes(hierarchy)
    needed = {offset: size for _, _, offset, size in nodes}
    blocks = {}
    for i in window:
        response = responses[i]
        if response["status"] != 206 or not any(
            h["name"].lower() == "content-range" and h["value"].endswith(f"/{OCTREE_SIZE}")
            for h in response["headers"]
        ):
            continue
        for start, block in load_ranges(responses, [i], OCTREE_SIZE).items():
            if start in needed:
                require(len(block) == needed[start], "Truncated detail node")
                require(blocks.setdefault(start, block) == block, "Conflicting repeated node")
    require(len(blocks) == len(nodes), "Missing detail nodes")
    return meta, nodes, blocks


def point_batches(source):
    import brotli

    meta, nodes, blocks = load_nodes(source)
    seen = np.zeros(SOURCE_COUNT, dtype=bool)
    for path, count, offset, _ in nodes:
        columns = decode_columns(brotli.decompress(blocks.pop(offset)), count, meta["attributes"])
        ids = columns["OriginalPointIndex"]
        require(np.all(ids < SOURCE_COUNT), "Invalid source row")
        require(np.unique(ids).size == count and not seen[ids].any(), "Duplicate source row")
        seen[ids] = True
        yield display_rows(columns, meta, path[0] if path else None)
    require(seen.sum() == DETAIL_COUNT, "Incomplete detail sample")


def json_bytes(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode()


def tile_members(batches):
    """Compress one node at a time, keeping only compressed tiles in memory."""
    buffers = [io.BytesIO() for _ in range(TILES)]
    counts = [0] * TILES
    with ExitStack() as stack:
        outputs = []
        for i, buffer in enumerate(buffers):
            member = stack.enter_context(
                gzip.GzipFile(filename="", mode="wb", fileobj=buffer, compresslevel=6, mtime=0)
            )
            header = {
                "schema": "nazko-tile-v2",
                "tile": i + 1,
                "sourceCount": SOURCE_COUNT,
                "origin": ORIGIN,
            }
            member.write(json_bytes(header)[:-1] + b',"points":[')
            outputs.append(member)
        for batch in batches:
            groups = [[] for _ in range(TILES)]
            for row in batch:
                require(len(row) == POINT_COLUMNS, "Unexpected point column count")
                x, y = row[:2]
                require(0 <= x < 100 and 0 <= y < 100, "Point outside plot")
                groups[int(x // 20) + 5 * int(y // 20)].append(row)
            for i, rows in enumerate(groups):
                if rows:
                    if counts[i]:
                        outputs[i].write(b",")
                    outputs[i].write(json_bytes(rows)[1:-1])
                    counts[i] += len(rows)
        require(all(counts), "Missing tile")
        for member in outputs:
            member.write(b"]}")
    return [(buffer.getvalue(), count) for buffer, count in zip(buffers, counts)]


def write_members(members, directory):
    directory.mkdir(parents=True, exist_ok=True)
    index = []
    with (directory / "Nazko-detail.pgmaps").open("wb") as output:
        for tile, (member, count) in enumerate(members, start=1):
            index.append({
                "tile": tile,
                "offset": output.tell(),
                "bytes": len(member),
                "sha256": hashlib.sha256(member).hexdigest(),
                "count": count,
            })
            output.write(member)
    (directory / "detail-index.json").write_bytes(json_bytes(index) + b"\n")
    return index


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--detail-dir", required=True, type=Path)
    args = parser.parse_args()
    for name in ("Nazko-detail.pgmaps", "detail-index.json"):
        destination = args.detail_dir / name
        if destination.exists() and args.source.samefile(destination):
            parser.error("Use a separate output path")
    members = tile_members(point_batches(args.source))
    index = write_members(members, args.detail_dir)
    size = sum(item["bytes"] for item in index)
    print(f"{DETAIL_COUNT:,} display points in {len(index)} detail tiles, {size:,} bytes")


if __name__ == "__main__":
    main()
