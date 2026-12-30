"""Rebuild the El Reno near-surface wind context for the Level II replay.

python3 scripts/weather-studio/el-reno-wind.py [GRIB-directory]
Requires curl, NumPy, GDAL with GRIB support and pyproj. Fetches four
byte ranges (~35 MB) unless already present in the optional directory.

Derived by PGMaps from NOAA/NCEP Real-Time Mesoscale Analysis (RTMA),
accessed 2026-12-29 via NOAA Open Data Dissemination. Public use terms
and attribution: https://registry.opendata.aws/noaa-rtma/

Two hourly 10 m AGL analyses bracket the radar volumes. These products
contain no gust field. They cannot resolve tornado-scale winds.
"""

from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import numpy as np
from osgeo import gdal
from pyproj import Proj

ROOT = Path(__file__).resolve().parents[2] / "src/pages/dev-weather-studio"
OUTPUT = ROOT / "storm/el-reno-wind.json"
BUCKET = "https://noaa-rtma-pds.s3.amazonaws.com"
# GRIB2 byte ranges from each file's .idx: records 5–6 are UGRD and VGRD.
# Records 8–9 supply WDIR and WIND for an independent orientation check.
SOURCES = [
    (
        datetime(2013, 5, 31, 23, tzinfo=UTC),
        "5ddecee6d68bfebe9527d698b39f0f18fe876ffe26785111becceacf1d48bb5e",
        "d60adaf4fbdf70f0451a10efca04f3dfdce5baf7c0e7f632a20746d96d885c00",
    ),
    (
        datetime(2013, 6, 1, 0, tzinfo=UTC),
        "2e9cf0edb44ebaf1eb84e0daef0a6c5f885fd34e13c0b4fd504443264dc3a1a9",
        "d78e94592423aa6ef3921a28ea10b065742df16b6998f8320f1b4d219f4ca77a",
    ),
]


def pair(folder, stamp, kind, byte_range, digest, names):
    url = f"{BUCKET}/rtma2p5.{stamp:%Y%m%d}/rtma2p5.t{stamp:%H}z.2dvaranl_ndfd.grb2"
    path = folder / f"{stamp:%H}-{kind}.grib2"
    if path.exists():
        content = path.read_bytes()
    else:
        content = subprocess.check_output([
            "curl", "-fsS", "--max-time", "60", "--max-filesize", "9000000",
            "--range", byte_range, url,
        ])
    if sha256(content).hexdigest() != digest:
        raise ValueError(f"Unexpected GRIB range in {path} from {url}")
    if not path.exists():
        path.write_bytes(content)

    dataset = gdal.Open(str(path))
    for band, name in enumerate(names, 1):
        meta = dataset.GetRasterBand(band).GetMetadata()
        if (
            meta["GRIB_ELEMENT"] != name
            or meta["GRIB_SHORT_NAME"] != "10-HTGL"
            or int(meta["GRIB_VALID_TIME"].split()[0]) != stamp.timestamp()
            or int(meta["GRIB_FORECAST_SECONDS"]) != 0
        ):
            raise ValueError(f"Expected {name} analysis at {stamp}")
    return dataset


def frame(folder, stamp, uv_hash, speed_hash, lon, lat):
    uv = pair(folder, stamp, "uv", "20307200-29168571", uv_hash, ("UGRD", "VGRD"))
    check = pair(folder, stamp, "speed", "34706882-", speed_hash, ("WDIR", "WIND"))
    if uv.GetGeoTransform() != check.GetGeoTransform() or uv.GetProjection() != check.GetProjection():
        raise ValueError("Mismatched RTMA grids")

    # GDAL normalizes row order to north-first. Its affine origin is the
    # corner of the first pixel, while RTMA samples sit at pixel centres.
    projection = Proj(uv.GetProjection())
    x0, dx, rx, y0, ry, dy = uv.GetGeoTransform()
    if rx or ry or dx != 2539.703 or dy != -dx:
        raise ValueError("Expected the 2013 CONUS Lambert grid")
    x, y = projection(lon, lat)
    col, row = (x - x0) / dx - 0.5, (y - y0) / dy - 0.5
    left, top = int(np.floor(col.min())), int(np.floor(row.min()))
    right, bottom = int(np.floor(col.max())) + 2, int(np.floor(row.max())) + 2
    if left < 0 or top < 0 or right > uv.RasterXSize or bottom > uv.RasterYSize:
        raise ValueError("Radar extent outside the analysis")
    window = left, top, right - left, bottom - top
    u, v = uv.ReadAsArray(*window)
    direction, speed = check.ReadAsArray(*window)

    # Both pinned files have GRIB2 grid template 3.30, resolution and
    # component flags 0x08 (grid-relative). Rotate each native vector
    # before interpolation. WDIR is meteorological FROM, true degrees.
    j, i = np.mgrid[top:bottom, left:right]
    native = projection(x0 + (i + 0.5) * dx, y0 + (j + 0.5) * dy, inverse=True)
    angle = np.radians(projection.get_factors(*native).meridian_convergence)
    east = u * np.cos(angle) + v * np.sin(angle)
    north = v * np.cos(angle) - u * np.sin(angle)
    # Allow for source rounding: 0.1 degrees in WDIR, 0.01 m/s in speed.
    np.testing.assert_allclose(east, -speed * np.sin(np.radians(direction)), atol=0.03, rtol=0)
    np.testing.assert_allclose(north, -speed * np.cos(np.radians(direction)), atol=0.03, rtol=0)

    col -= left
    row -= top
    i, j = np.floor(col).astype(int), np.floor(row).astype(int)
    fx, fy = col - i, row - j

    def sample(field):
        a = field[j, i] * (1 - fx) + field[j, i + 1] * fx
        b = field[j + 1, i] * (1 - fx) + field[j + 1, i + 1] * fx
        values = a * (1 - fy) + b * fy
        return [round(float(x), 2) if np.isfinite(x) else None for x in values.ravel()]

    time = stamp.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    return {"time": time, "u": sample(east), "v": sample(north)}


def build(folder):
    gdal.UseExceptions()
    folder.mkdir(parents=True, exist_ok=True)
    radar = json.loads((ROOT / "radar-volume/el-reno.json").read_text())
    west, south, east, north = radar["grid"]["bounds"]
    # 37×37 nodes inclusive of all four edges, near the native 2.5 km
    # spacing. U is eastward and V northward, both in metres per second.
    grid = dict(west=west, south=south, east=east, north=north, width=37, height=37)
    lon, lat = np.meshgrid(np.linspace(west, east, 37), np.linspace(north, south, 37))
    frames = [frame(folder, *source, lon, lat) for source in SOURCES]
    if not all(
        frames[0]["time"] <= scan["time"] <= scan["endTime"] <= frames[-1]["time"]
        for scan in radar["frames"]
    ):
        raise ValueError("Analysis hours do not cover the radar scans")
    record = dict(
        provider="NOAA RTMA",
        sourceUrl="https://registry.opendata.aws/noaa-rtma/",
        grid=grid,
        frames=frames,
    )
    OUTPUT.write_text(json.dumps(record, separators=(",", ":"), allow_nan=False) + "\n")


if __name__ == "__main__":
    if len(sys.argv) > 1:
        build(Path(sys.argv[1]))
    else:
        with TemporaryDirectory() as tmp:
            build(Path(tmp))
