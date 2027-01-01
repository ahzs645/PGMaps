#!/usr/bin/env python3
"""Extract the 3Dtrees DTM for Nazko dataset 3794 from the reviewed HAR offline.

Liam A.K. Irwin, Nazko beetle-disturbed natural forest, UAV LiDAR, 5 Oct 2024.
https://doi.org/10.5281/zenodo.16413742 • https://creativecommons.org/licenses/by/4.0/
This grid describes the ground fitted to already normalized source heights.
Treat it as a residual in metres. The source has no absolute vertical datum.

Requires NumPy and the GDAL 3.8+ Python bindings. Never publish the source HAR.
  python prepare_nazko_terrain.py --source 3dtrees.earth.har --output terrain.json.gz
"""

import argparse
import hashlib
import uuid
from pathlib import Path

import numpy as np

from prepare_nazko_preview import (
    load_ranges,
    read_json,
    require,
    selected_responses,
    validate_public_source,
    write_preview,
)


DTM_RANGES = (820, 821, 827)
DTM_SHA256 = "39926de1edb21c6cf40ef295a2ce0c8401574cb8ea41706a9d38b57c2b971ced"


def reconstruct_cog(ranges, size, digest):
    """Accept overlapping identical ranges. Never fill a missing raster byte."""
    data = bytearray()
    for start, block in sorted(ranges.items()):
        end = start + len(block)
        require(0 <= start <= len(data) and end <= size, "Gap or out-of-bounds range")
        overlap = min(end, len(data)) - start
        require(data[start : start + overlap] == block[:overlap], "Conflicting range")
        data.extend(block[overlap:])
    # The HTTP client omitted exactly one redundant GDAL COG block trailer.
    # Only restore that specified copy, then check the published full-file hash.
    if len(data) == size - 4 and b"BLOCK_TRAILER=LAST_4_BYTES_REPEATED\n" in data[:192]:
        data.extend(data[-4:])
    require(len(data) == size, "Incomplete COG")
    require(hashlib.sha256(data).hexdigest() == digest, "DTM checksum mismatch")
    return bytes(data)


def numeric_cells(values, no_data):
    """Keep IEEE double precision and distinguish zero from missing cells."""
    return [
        float(v) if np.isfinite(v) and v != no_data else None
        for v in values.ravel(order="C")
    ]


def decode_dtm(data):
    from osgeo import gdal

    name = f"/vsimem/nazko-{uuid.uuid4().hex}.tif"
    gdal.FileFromMemBuffer(name, data)
    dataset = None
    try:
        with gdal.ExceptionMgr():
            dataset = gdal.OpenEx(name, gdal.OF_RASTER, allowed_drivers=["GTiff"])
        require(dataset is not None and dataset.RasterCount == 1, "Expected a single-band DTM")
        width, height = dataset.RasterXSize, dataset.RasterYSize
        transform = dataset.GetGeoTransform()
        crs = dataset.GetSpatialRef()
        require(
            (width, height) == (101, 101)
            and transform == (1163610, 1, 0, 886189, 0, -1)
            and crs is not None
            and crs.GetAuthorityCode(None) == "3005"
            and dataset.GetMetadataItem("AREA_OR_POINT") == "Area",
            "Unexpected raster dimensions, projection or pixel registration",
        )
        band = dataset.GetRasterBand(1)
        require(band.DataType == gdal.GDT_Float64, "Unexpected DTM precision")
        no_data = band.GetNoDataValue()
        require(no_data == -999999, "Unexpected DTM NoData value")
        values = band.ReadAsArray()
        require(values is not None and values.shape == (height, width), "Incomplete DTM")
        return {
            "schema": "nazko-terrain-v1",
            "crs": "EPSG:3005",
            "width": width,
            "height": height,
            "west": int(transform[0]),
            "north": int(transform[3]),
            "resolution": int(transform[1]),
            "noData": int(no_data),
            "values": numeric_cells(values, no_data),
        }
    finally:
        dataset = None
        gdal.Unlink(name)


def build_terrain(source):
    responses = selected_responses(source, {13, 234, 236, 308, 480, *DTM_RANGES})
    validate_public_source(responses)
    manifest = read_json(responses[308])["raster"]["files"]
    size = next(item["size"] for item in manifest if item["role"] == "dtm")
    digest = read_json(responses[480])["dtm"]["sha256"]
    require(size == 11201 and digest == DTM_SHA256, "Unexpected DTM product")
    ranges = load_ranges(responses, DTM_RANGES, expected_size=size)
    return decode_dtm(reconstruct_cog(ranges, size, digest))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if args.output.exists() and args.source.samefile(args.output):
        parser.error("Use a separate output file")
    terrain = build_terrain(args.source)
    digest = write_preview(terrain, args.output)
    available = sum(value is not None for value in terrain["values"])
    print(f"{available:,} valid residuals, {terrain['resolution']} m grid. JSON SHA-256 {digest}")


if __name__ == "__main__":
    main()
