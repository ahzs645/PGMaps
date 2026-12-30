"""Compute PGMaps Pacific integrated water vapour transport (IVT) magnitudes.

Run python3 scripts/weather-studio/pacific-ivt.py [cache-directory] with
Python 3.12, numpy 2.6, eccodes 2.50 and curl. Use the same external cache
as forecast-replay.py to reuse the 24 indexes and 144 wind and surface
pressure ranges. A cold cache requires about 335 MiB of NOAA data.
No PGMaps build dependency.

Derived by PGMaps from NOAA/NCEP GFS 19 Nov 2024 00 UTC, f003 to f072.
Source: https://registry.opendata.aws/noaa-gfs-bdp-pds/
This diagnostic describes horizontal moisture transport. A high value
alone cannot identify an atmospheric river.
"""

from concurrent.futures import ThreadPoolExecutor
import gzip
from pathlib import Path
import subprocess
import sys

import eccodes
import numpy as np

BASE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20241119/00/atmos/gfs.t00z.pgrb2.0p50.f"
OUTPUT = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/weather-replays/output/ivt-pacific-20241119.bin.gz"
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else None
LEVELS = (*range(300, 901, 50), 925, 950, 975, 1000)  # All 17 supplied pressure levels in hPa
GRAVITY = 9.80665  # m/s²
MISSING = 65535


def fetch(hour, start=None, end=None):
    index = start is None
    key = f"{hour:03}" + (".idx" if index else f".{start}-{end}.grib2")
    limit = 65536 if index else end - start + 1
    if not 0 < limit <= 1048576:
        raise ValueError(f"Unexpected NOAA range size for {key}")
    cached = CACHE / key if CACHE else None
    if cached and cached.is_file():
        data = cached.read_bytes()
    else:
        url = BASE + f"{hour:03}" + (".idx" if index else "")
        args = [] if index else ["--range", f"{start}-{end}"]
        data = subprocess.check_output([
            "curl", "-fsS", "--retry", "3", "--max-time", "60",
            "--max-filesize", str(limit), *args, url,
        ])
    if not index and (len(data) != limit or not data.startswith(b"GRIB") or not data.endswith(b"7777")):
        raise ValueError(f"Invalid NOAA range for {key}")
    if cached and not cached.exists():
        cached.write_bytes(data)
    return data


def decode(data, hour, name, level):
    msg = eccodes.codes_new_from_message(data)
    try:
        expected = {
            "dataDate": 20241119, "dataTime": 0, "stepType": "instant", "stepUnits": 1,
            "startStep": hour, "endStep": hour, "shortName": name, "level": level,
            "typeOfLevel": "isobaricInhPa" if level else "surface",
            "gridType": "regular_ll", "scanningMode": 0, "Ni": 720, "Nj": 361,
            "latitudeOfFirstGridPointInDegrees": 90, "longitudeOfFirstGridPointInDegrees": 0,
            "iDirectionIncrementInDegrees": 0.5, "jDirectionIncrementInDegrees": 0.5,
            "units": {"sp": "Pa", "q": "kg kg**-1", "u": "m s**-1", "v": "m s**-1"}[name],
        }
        if name in ("u", "v"):
            expected["uvRelativeToGrid"] = 0  # eastward and northward in earth coordinates
        for key, value in expected.items():
            if eccodes.codes_get(msg, key) != value:
                raise ValueError(f"Unexpected {key} for {name} at {level}, f{hour:03}")
        # The replay's native nodes at 68..34° N and 160..100° W.
        values = eccodes.codes_get_values(msg).reshape(361, 720)[44:113, 400:521].copy()
        if eccodes.codes_get(msg, "bitmapPresent"):
            values[values == eccodes.codes_get(msg, "missingValue")] = np.nan
        return values
    finally:
        eccodes.codes_release(msg)


def read_fields(hour):
    index = [line.split(":") for line in fetch(hour).decode().splitlines()]
    offsets = [int(row[1]) for row in index]
    rows = {
        (row[3], row[4]): i for i, row in enumerate(index)
        if row[2] == "d=2024111900" and row[5] == f"{hour} hour fcst"
    }
    i = rows["PRES", "surface"]
    surface = decode(fetch(hour, offsets[i], offsets[i + 1] - 1), hour, "sp", 0)
    humidity, east, north = [], [], []
    for level in LEVELS:
        label = f"{level} mb"
        i = rows["SPFH", label]
        humidity.append(decode(fetch(hour, offsets[i], offsets[i + 1] - 1), hour, "q", level))
        j = rows["UGRD", label]
        if rows["VGRD", label] != j + 1:
            raise ValueError(f"Unexpected GFS wind order at {label}, f{hour:03}")
        pair = fetch(hour, offsets[j], offsets[j + 2] - 1)
        split = offsets[j + 1] - offsets[j]
        east.append(decode(pair[:split], hour, "u", level))
        north.append(decode(pair[split:], hour, "v", level))
    return surface, np.stack(humidity), np.stack(east), np.stack(north)


def transport(surface, q, u, v):
    """Magnitude of the vector integral of q (u, v) dp/g in kg/(m·s).

    Integrate from 300 hPa to the lesser of 1000 hPa and GFS surface
    pressure. Use trapezoids on complete layers. On the final partial
    layer, hold the lowest above-ground moisture flux constant to the
    surface. This final depth is less than 25 hPa for surface pressures
    above 900 hPa, or 50 hPa otherwise. No below-ground sample contributes.
    Missing data inside a required layer invalidate the whole column.
    """
    p = np.asarray(LEVELS, dtype=np.float64)[:, None, None] * 100  # Pa
    bottom = np.minimum(surface, p[-1])
    dp = np.clip(bottom - p[:-1], 0, np.diff(p, axis=0))
    q = np.where((p <= bottom) & (q >= 0) & (q <= 1), q, np.nan)

    def component(wind):
        flux = q * wind
        lower = np.where(p[1:] <= bottom, flux[1:], flux[:-1])
        layers = np.where(dp > 0, 0.5 * (flux[:-1] + lower) * dp, 0)
        return layers.sum(axis=0) / GRAVITY

    magnitude = np.hypot(component(u), component(v))
    return np.where(np.isfinite(surface) & (bottom > p[0]), magnitude, np.nan)


def frame(hour):
    values = np.rint(transport(*read_fields(hour)))
    if not np.isfinite(values).any() or np.nanmax(values) >= MISSING:
        raise ValueError(f"Invalid IVT field at f{hour:03}")
    return np.where(np.isfinite(values), values, MISSING).astype("<u2")


if __name__ == "__main__":
    if CACHE:
        CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        frames = list(pool.map(frame, range(3, 73, 3)))
    # No header. Row-major, north-west first, unsigned little-endian
    # whole kg/(m·s), 65535 for missing nodes. See forecast/transport.ts.
    payload = b"".join(plane.tobytes() for plane in frames)
    if len(payload) != 24 * 69 * 121 * 2:
        raise ValueError("Incomplete IVT replay")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(gzip.compress(payload, compresslevel=9, mtime=0))
    print(OUTPUT, OUTPUT.stat().st_size)
