"""Rebuild the 15 November 2021 Fraser Valley atmospheric river replay.

python3 scripts/weather-studio/fraser-radar.py [cache-directory]
Python 3.11+, NumPy and GDAL with PNG support. The optional directory
retains the 156 compressed GRIB2 source objects (~91 MB) for offline use.

NOAA MRMS, accessed 2026-12-30 via https://registry.opendata.aws/noaa-mrms-pds/
Canadian radar data was provided courtesy of Environment Canada.
PGMaps cropped and quantized NOAA's merged, quality-controlled altitude
grids. No individual radar observations or estimated velocities are included.
Product codes: https://www.nssl.noaa.gov/projects/mrms/operational/tables.php
"""

from datetime import UTC, datetime
import gzip
from hashlib import sha256
import json
from pathlib import Path
from struct import unpack_from
import sys
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import numpy as np
from osgeo import gdal

REPLAYS = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/weather-replays/output"
OUTPUT = Path(__file__).resolve().parents[2] / "src/pages/dev-weather-studio/radar-volume"
SOURCE = "https://noaa-mrms-pds.s3.amazonaws.com/CONUS/"
OBJECT = "MergedReflectivityQC_{km:05.2f}/20211115/MRMS_MergedReflectivityQC_{km:05.2f}_20211115-{time}.grib2.gz"
# All selected altitudes have the exact same valid time. 16:40:58 lacks 500 m.
TIMES = ("150049", "152034", "154035", "160050", "162033", "163836")
METRES = [*range(500, 3001, 250), *range(3500, 9001, 500), 10000, 11000, 12000]
# SHA-256 of uncompressed GRIB messages in ascending height, then time.
SOURCE_SHA256 = "e983756647abc8cdfebb2bc20d36001ea3807dad0ab918bee9c1aa16c8657ebe"
# Native 0.01 degree cells, edges measured from 130 W and 55 N.
X, Y, WIDTH, HEIGHT = 632, 509, 256, 153


def read_object(cache, metres, time):
    key = OBJECT.format(km=metres / 1000, time=time)
    path = cache / Path(key).name
    if path.is_file():
        data = path.read_bytes()
    else:
        with urlopen(SOURCE + key, timeout=30) as response:
            data = response.read(3_000_000)
        if len(data) >= 3_000_000:
            raise ValueError(f"Unexpected MRMS file size: {key}")
    raw = gzip.decompress(data)
    if raw[:8] != b"GRIB\x00\x00\xd1\x02" or raw[-4:] != b"7777" or int.from_bytes(raw[8:16]) != len(raw):
        raise ValueError(f"Invalid GRIB2 message: {key}")
    if not path.exists():
        path.write_bytes(data)
    return raw


def plane(raw, metres, time):
    """Decode just the regional window of this archive's GRIB2 template 5.41."""
    sections = {}
    pos = 16
    for expected in (1, 3, 4, 5, 6, 7):
        size, number = unpack_from(">IB", raw, pos)
        if number != expected or size < 5:
            raise ValueError("Unexpected GRIB2 section")
        sections[number] = raw[pos:pos + size]
        pos += size
    grid, product = sections[3], sections[4]
    stamp = datetime(*unpack_from(">H5B", sections[1], 12), tzinfo=UTC)
    if (
        pos != len(raw) - 4
        or stamp.strftime("%Y%m%d-%H%M%S") != "20211115-" + time
        or unpack_from(">HH", sections[1], 5) != (161, 0)
        or unpack_from(">H", grid, 12)[0] != 0
        or unpack_from(">II", grid, 30) != (7000, 3500)
        or unpack_from(">II", grid, 46) != (54_995_000, 230_005_000)
        or unpack_from(">IIB", grid, 63) != (10000, 10000, 0)
        or unpack_from(">HBB", product, 7) != (0, 9, 0)
        or unpack_from(">BBI", product, 22) != (102, 0, metres)
        or unpack_from(">IHfHHBB", sections[5], 5) != (24500000, 41, -9990, 0, 1, 16, 0)
        or sections[6][5] != 255
    ):
        raise ValueError(f"Unexpected MRMS grid, packing, height or UTC time: {metres} m {time}")
    name = "/vsimem/fraser-mrms.png"
    gdal.FileFromMemBuffer(name, sections[7][5:])
    try:
        raster = gdal.Open(name)
        if (raster.RasterXSize, raster.RasterYSize, raster.RasterCount) != (7000, 3500, 1):
            raise ValueError("Unexpected PNG raster")
        values = raster.ReadAsArray(X, Y, WIDTH, HEIGHT)
    finally:
        raster = None
        gdal.Unlink(name)

    # PNG unsigned codes + reference value, decimal scale 1. Flip north-first
    # to south-first and round tenths of dBZ to half dBZ in the studio encoding.
    tenths = values[::-1].astype(np.int32) - 9990
    codes = (tenths + 2) // 5 + 66
    codes[tenths == -9990] = 0  # no coverage
    codes[tenths == -990] = 1  # missing
    if np.any((codes < 2) & (tenths != -9990) & (tenths != -990)) or np.any(codes > 255):
        raise ValueError("Unrepresentable MRMS reflectivity")
    return codes


def build(cache):
    cache.mkdir(parents=True, exist_ok=True)
    gdal.UseExceptions()
    cube = np.empty((len(TIMES), len(METRES), HEIGHT, WIDTH), dtype=np.uint8)
    digest = sha256()
    for z, metres in enumerate(METRES):
        for index, time in enumerate(TIMES):
            raw = read_object(cache, metres, time)
            digest.update(raw)
            cube[index, z] = plane(raw, metres, time)
    if digest.hexdigest() != SOURCE_SHA256:
        raise ValueError("Source files changed. Verify them before replacing the replay.")

    manifest = {
        "source": SOURCE + OBJECT,
        "credit": "NOAA MRMS, modified by PGMaps. Canadian radar data was provided courtesy of Environment Canada.",
        "encoding": "Gzip uint8 [time, altitude, south to north, west to east], delta from previous altitude mod 256. 0 no coverage, 1 missing, else (code - 66) / 2 dBZ.",
        "width": WIDTH,
        "height": HEIGHT,
        "bounds": [(X - 13000) / 100, (5500 - Y - HEIGHT) / 100, (X + WIDTH - 13000) / 100, (5500 - Y) / 100],
        "levelsKm": [z / 1000 for z in METRES],
        "times": [f"2021-11-15T{t[:2]}:{t[2:4]}:{t[4:]}.000Z" for t in TIMES],
    }
    cube[:, 1:] = np.diff(cube, axis=1)
    packed = gzip.compress(cube.tobytes(), compresslevel=9, mtime=0)
    (REPLAYS / "fraser.bin").write_bytes(packed)
    (OUTPUT / "fraser.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Fraser Valley: {len(TIMES)} UTC frames, {len(METRES)} heights, {len(packed)} bytes")


if __name__ == "__main__":
    with TemporaryDirectory() as temporary:
        build(Path(sys.argv[1] if len(sys.argv) > 1 else temporary))
