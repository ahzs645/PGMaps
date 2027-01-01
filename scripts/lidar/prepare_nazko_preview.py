#!/usr/bin/env python3
"""Build the Nazko display sample from a user-supplied capture, entirely offline.

Liam A.K. Irwin, Nazko beetle-disturbed natural forest, UAV LiDAR, 5 Oct 2024.
https://doi.org/10.5281/zenodo.16413742 • CC BY 4.0
https://creativecommons.org/licenses/by/4.0/
3Dtrees dataset 3794 supplies the Potree hierarchy, predictions and tile metrics.
Changes here are sampling, local XY, 8-bit RGB and numeric serialization. Z is
already normalized in the original scan. Preserve negative heights.
Version 2 keeps all original display columns and appends GPS time, source ID,
user data, raw scan angle, classification flags and two display colour groups.

Requires NumPy and Brotli (tested with 2.2.4 and 1.1.0). Example:
  python prepare_nazko_preview.py --source 3dtrees.earth.har --output nazko.json.gz

Keep the HAR private. This one-off importer accepts exactly the reviewed capture.
It reads only selected responses, never replays requests and carries no request
metadata, upstream code, links, personal records or credentials into the output.
"""

import argparse
import base64
import gzip
import hashlib
import json
import math
import mmap
import re
import struct
from pathlib import Path

import numpy as np


HAR_SHA256 = "9ec39945e881f9ce466dc9a6fdbbf4f2797456ce664917913b644c1073af6013"
ORIGIN = (1163610.5119417312, 886088.8889310315)  # southwest tile edge, EPSG:3005
SOURCE_COUNT = 20_327_256
SAMPLE_COUNT = 199_717
METHOD = "Potree 2 root and all four first-level nodes, sampled for display across the full plot."
EXTRA_FIELDS = (
    "gps-time", "point source id", "user data", "scan angle", "classification flags",
    "coloring_id_sat", "coloring_id_fm",
)
POINT_COLUMNS = 20 + len(EXTRA_FIELDS)
NODE = struct.Struct("<BBIQQ")  # node type, child mask, count, byte offset, length
FIRST_LOAD = (352, 358, 359, 360, 361)
REPEAT_LOAD = (483, 484, 485, 486, 487)
PREVIEW_RESPONSES = frozenset({
    13, 232, 234, 236, 450, 457, 469, 481, 2169, 2170, *FIRST_LOAD, *REPEAT_LOAD
})
METRICS = """
    tile_id tile_xmin tile_ymin edge_tile n_tiles_plot
    vox_filled vox_total metric_height_upper_m veg_density zsd zskew zkurt zq90
    box_dim_fixed vci rumple gap_fraction chm_sd chm_cv height_max height_mean
    n_seg_total n_trees tree_height_max tree_height_mean tree_height_gini
    tree_crownarea_mean tree_crownarea_max tree_crownarea_gini
    tree_volume_mean tree_volume_max tree_volume_gini
""".split()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def selected_responses(source, wanted=PREVIEW_RESPONSES):
    """Use the pinned Chrome HAR layout to avoid decoding 355 MiB of unrelated data."""
    responses = {}
    with source.open("rb") as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
        require(hashlib.sha256(data).hexdigest() == HAR_SHA256, "Unexpected capture checksum")
        start = data.find(b'"entries": [')
        for index in range(max(wanted) + 1):
            start = data.find(b"\n      {", start + 1)
            require(start >= 0, "Missing HAR entry")
            if index in wanted:
                end = data.find(b"\n      }", start + 8)
                require(end > start, "Incomplete HAR entry")
                responses[index] = json.loads(data[start : end + 8])["response"]
    return responses


def read_json(response):
    require(response["status"] == 200, "Missing capture product")
    return json.loads(response["content"]["text"])


def validate_public_source(responses):
    source = read_json(responses[13])[0]
    require(
        source["id"] == 3794
        and source["visibility"] == "public"
        and not source["location_hidden"]
        and source["epsg"] == 3005
        and source["point_count"] == SOURCE_COUNT
        and "Original Z is normalized height" in source["description"]
        and read_json(responses[234])[0]["doi"] == "10.5281/zenodo.16413742"
        and read_json(responses[236])["license"]["spdx_id"] == "CC-BY-4.0",
        "Unexpected Nazko source, height convention or licence",
    )


def validate_source(responses):
    validate_public_source(responses)
    start = read_json(responses[232])["bundle"]["viewer_start"]
    meta = start["metadata"]
    require(
        start == read_json(responses[450])["bundle"]["viewer_start"]
        and all(meta == read_json(responses[i]) for i in (457, 469, 481))
        and meta["version"] == "2.0"
        and meta["encoding"] == "BROTLI"
        and meta["points"] == SOURCE_COUNT,
        "Inconsistent Potree metadata",
    )
    hierarchy = base64.b64decode(start["hierarchy"], validate=True)
    require(len(hierarchy) == meta["hierarchy"]["firstChunkSize"], "Incomplete hierarchy")
    return meta, hierarchy


def load_ranges(responses, indices, expected_size=None):
    ranges = {}
    for i in indices:
        response = responses[i]
        content = response["content"]
        require(response["status"] == 206 and content["encoding"] == "base64", "Invalid block")
        header = next(
            (h["value"] for h in response["headers"] if h["name"].lower() == "content-range"),
            "",
        )
        match = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", header)
        require(match is not None, "Missing byte range")
        start, end, total = map(int, match.groups())
        require(expected_size is None or total == expected_size, "Wrong object size")
        block = base64.b64decode(content["text"], validate=True)
        require(start <= end < total and len(block) == end - start + 1, "Truncated byte range")
        require(start not in ranges, "Duplicate block in load")
        ranges[start] = block
    return ranges


def deinterleave(words):
    """Recover three 16-bit channels from 48 interleaved Morton bits per word."""
    axes = np.zeros((len(words), 3), dtype=np.uint32)
    for axis in range(3):
        for bit in range(16):
            axes[:, axis] |= (((words >> (3 * bit + axis)) & 1) << bit).astype(np.uint32)
    return axes


def decode_columns(raw, count, attributes):
    """Potree Brotli stores consecutive columns, with XYZ and RGB Morton-packed."""
    sizes = {"position": 16, "rgb": 8}
    stride = sum(sizes.get(a["name"], a["size"]) for a in attributes)
    require(0 < count <= 65_536 and len(raw) == stride * count, "Unexpected node size")
    columns = {}
    offset = 0
    for attr in attributes:
        key = attr["name"]
        if key == "position":
            words = np.frombuffer(raw, "<u8", 2 * count, offset)
            values = (deinterleave(words[::2]) << 16) | deinterleave(words[1::2])
        elif key == "rgb":
            values = deinterleave(np.frombuffer(raw, "<u8", count, offset))
        else:
            dtype = np.dtype({"float": "<f4", "double": "<f8"}.get(attr["type"], attr["type"]))
            require(dtype.itemsize == attr["size"], "Unexpected attribute width")
            values = np.frombuffer(raw, dtype.newbyteorder("<"), count, offset)
        if key != "position":
            require(
                np.all(values >= attr["min"]) and np.all(values <= attr["max"]),
                "Point attribute outside declared range",
            )
        offset += count * sizes.get(key, attr["size"])
        columns[key] = values
    return columns


def display_rows(columns, meta, child):
    c = columns
    xyz = c["position"] * meta["scale"] + meta["offset"]
    bounds = meta["attributes"][0]
    require(
        np.all(xyz >= np.array(bounds["min"]) - 1e-7)
        and np.all(xyz <= np.array(bounds["max"]) + 1e-7),
        "Point outside source bounds",
    )
    if child is not None:
        box = meta["boundingBox"]
        halfway = (np.array(box["min"]) + box["max"]) / 2
        expected = [(child >> bit) & 1 for bit in (2, 1, 0)]
        require(np.all((xyz >= halfway) == expected), "Point in wrong octant")
    xyz[:, :2] -= ORIGIN
    require(np.all((xyz[:, :2] >= 0) & (xyz[:, :2] < 100)), "Point outside plot")
    require(np.all(c["rgb"] % 256 == 0), "Unexpected RGB precision")
    require(np.all(c["OriginalPointIndex"] < SOURCE_COUNT), "Invalid source row")
    require(
        np.all((c["return number"] >= 1) & (c["return number"] <= c["number of returns"])),
        "Invalid return numbers",
    )
    x, y, z = xyz.round(5).T
    red, green, blue = (c["rgb"] >> 8).T
    # Keep assignment, semantics, species and probabilities separate. Zero is a
    # valid class, 255 is unassigned species, and -1 is a missing FM score.
    # Preserve GPS time as a double, the signed scan angle in its raw units,
    # and the viewer colour groups independently of the segmented tree IDs.
    values = (
        x, y, z, c["OriginalPointIndex"], red, green, blue, c["intensity"],
        c["classification"], c["return number"], c["number of returns"],
        c["PredInstance_SAT"], c["PredInstance_FM"], c["PredSemantic_SAT"],
        c["PredSemantic_FM"], c["species_id_SAT"], c["species_id_FM"],
        c["species_prob_SAT"].astype(float).round(8),
        c["species_prob_FM"].astype(float).round(8),
        c["PredScore_FM"].astype(float).round(8),
        *(c[name] for name in EXTRA_FIELDS),
    )
    return list(zip(*(column.tolist() for column in values), strict=True))


def sample_points(meta, hierarchy, blocks):
    import brotli

    # Breadth-first hierarchy. These complete levels fit our display budget.
    # Deeper nodes loaded for a particular camera would bias the sample.
    require(NODE.unpack_from(hierarchy)[:2] == (0, 0b01010101), "Wrong root or child mask")
    points = []
    for i, child in enumerate((None, 0, 2, 4, 6)):
        kind, _, count, start, size = NODE.unpack_from(hierarchy, NODE.size * i)
        block = blocks.get(start)
        require(kind != 2 and block and len(block) == size, "Incomplete coarse node")
        columns = decode_columns(brotli.decompress(block), count, meta["attributes"])
        points.extend(display_rows(columns, meta, child))
    require(len(points) == len({p[3] for p in points}) == SAMPLE_COUNT, "Unexpected sample rows")
    require(len({(int(p[0]), int(p[1])) for p in points}) == 10_000, "Incomplete spatial coverage")
    return points


def read_tiles(data):
    require(data["crs"]["properties"]["name"] == "urn:ogc:def:crs:EPSG::3005", "Wrong grid CRS")
    rows = []
    for i, feature in enumerate(data["features"]):
        props = feature["properties"]
        row = {key: props[key] for key in METRICS}
        require(
            all(
                type(v) is bool if k == "edge_tile" else type(v) in (int, float) and math.isfinite(v)
                for k, v in row.items()
            ),
            "Invalid tile metric",
        )
        x, y = row["tile_xmin"], row["tile_ymin"]
        ring = [[x, y], [x + 20, y], [x + 20, y + 20], [x, y + 20], [x, y]]
        require(
            feature["geometry"] == {"type": "Polygon", "coordinates": [ring]}
            and row["tile_id"] == i + 1
            and row["n_tiles_plot"] == 25
            and abs(x - ORIGIN[0] - (i % 5) * 20) < 1e-6
            and abs(y - ORIGIN[1] - (i // 5) * 20) < 1e-6,
            "Unexpected grid geometry",
        )
        rows.append(row)
    require(len(rows) == 25, "Incomplete grid")
    return rows


def build_preview(source):
    responses = selected_responses(source)
    meta, hierarchy = validate_source(responses)
    ranges = load_ranges(responses, FIRST_LOAD)
    require(ranges == load_ranges(responses, REPEAT_LOAD), "Conflicting repeat load")
    return {
        "schema": "nazko-preview-v2",
        "sourceCount": SOURCE_COUNT,
        "origin": ORIGIN,
        "sampleMethod": METHOD,
        "points": sample_points(meta, hierarchy, ranges),
        "tiles": {
            "fm": read_tiles(read_json(responses[2169])),
            "sat": read_tiles(read_json(responses[2170])),
        },
    }


def write_preview(preview, output):
    data = json.dumps(preview, separators=(",", ":"), allow_nan=False).encode()
    with output.open("wb") as file, gzip.GzipFile(
        filename="", mode="wb", fileobj=file, compresslevel=6, mtime=0
    ) as archive:
        archive.write(data)
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.output.exists() and args.source.samefile(args.output):
        parser.error("Use a separate output file")
    preview = build_preview(args.source)
    digest = write_preview(preview, args.output)
    print(f"{len(preview['points']):,} display points, 25 FM and 25 SAT tiles. JSON SHA-256 {digest}")


if __name__ == "__main__":
    main()
