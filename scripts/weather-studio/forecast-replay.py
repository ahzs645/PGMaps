"""Build the app-owned Pacific cyclone replay. Not part of the PGMaps build.

Run with Python 3.12, numpy 2.6, eccodes 2.51 and curl. Only the cropped
binary goes into the app. The optional first argument is a local cache
directory for the original NOAA GRIB2 ranges (~180 MB).

NOAA/NCEP GFS, cycle 19 November 2024 00 UTC, 3 to 72 hours ahead.
https://registry.opendata.aws/noaa-gfs-bdp-pds/
"""

from concurrent.futures import ThreadPoolExecutor
import gzip
from pathlib import Path
import subprocess
import sys

import eccodes
import numpy as np

BASE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20241119/00/atmos/gfs.t00z.pgrb2.0p50.f"
OUTPUT = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/weather-replays/output/gfs-pacific-20241119.bin.gz"
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else None
LEVELS = ("10 m above ground", "925 mb", "850 mb", "700 mb", "500 mb", "300 mb", "250 mb", "200 mb")

# Each group shares an HTTP range. For duplicate names, the first match
# is instantaneous (cloud) or the shorter accumulation (APCP).
GROUPS = [
    ("PRMSL:mean sea level",),
    ("PRES:surface",),
    ("GUST:surface",),
    ("TMP:2 m above ground",),
    ("RH:2 m above ground", "APTMP:2 m above ground"),
    ("CPOFP:surface",),
    ("APCP:surface",),
    ("CAPE:surface",),
    ("LCDC:low cloud layer", "MCDC:middle cloud layer", "HCDC:high cloud layer", "TCDC:entire atmosphere"),
] + [(f"UGRD:{level}", f"VGRD:{level}") for level in LEVELS]


def fetch(hour, start=None, end=None):
    name = f"{hour:03}"
    key = name + (".idx" if start is None else f".{start}-{end}.grib2")
    if CACHE and (CACHE / key).exists():
        return (CACHE / key).read_bytes()
    args = [] if start is None else ["-r", f"{start}-{end}"]
    url = BASE + name + (".idx" if start is None else "")
    data = subprocess.check_output(["curl", "-sSf", "--retry", "3", "--max-time", "60", *args, url])
    if start is not None and (len(data) != end - start + 1 or not data.startswith(b"GRIB")):
        raise ValueError(f"Invalid GRIB range {key}")
    if CACHE:
        (CACHE / key).write_bytes(data)
    return data


def extract(hour):
    index = [line.split(":") for line in fetch(hour).decode().splitlines()]
    positions = [int(row[1]) for row in index]
    names = [":".join(row[3:5]) for row in index]
    fields = {}
    for group in GROUPS:
        ids = [names.index(name) for name in group]
        start = positions[ids[0]]
        data = fetch(hour, start, positions[ids[-1] + 1] - 1)
        for i, field in zip(ids, group):
            message = eccodes.codes_new_from_message(data[positions[i] - start : positions[i + 1] - start])
            try:
                assert eccodes.codes_get(message, "Ni") == 720
                assert eccodes.codes_get(message, "Nj") == 361
                assert eccodes.codes_get(message, "latitudeOfFirstGridPointInDegrees") == 90
                assert eccodes.codes_get(message, "longitudeOfFirstGridPointInDegrees") == 0
                assert eccodes.codes_get(message, "scanningMode") == 0
                assert eccodes.codes_get(message, "dataDate") == 20241119
                assert eccodes.codes_get(message, "dataTime") == 0
                assert eccodes.codes_get(message, "endStep") == hour
                if field == "APCP:surface":
                    assert eccodes.codes_get(message, "startStep") == (hour - 1) // 6 * 6
                # Native 0.5° nodes at 68..34° N, 160..100° W.
                values = eccodes.codes_get_values(message).reshape(361, 720)[44:113, 400:521].copy()
                if eccodes.codes_get(message, "bitmapPresent"):
                    values[values == eccodes.codes_get(message, "missingValue")] = np.nan
                fields[field] = values
            finally:
                eccodes.codes_release(message)
    return fields


def encode(fields, previous):
    temperature = fields["TMP:2 m above ground"] - 273.15
    # The shorter APCP resets every six hours. Difference hours 6, 12, ...
    # against the preceding 3-hour total to recover disjoint intervals.
    precip = fields["APCP:surface"]
    if previous is not None:
        precip = precip - previous["APCP:surface"]
    assert np.nanmin(precip) >= 0
    # Estimated phase only. Use the end-of-step frozen fraction. Where GFS
    # gives a negative flag, grade from all snow at 0°C to all rain at 2°C.
    fraction = fields["CPOFP:surface"] / 100
    share = np.clip(np.where(fraction < -0.0001, 1 - temperature / 2, fraction), 0, 1)

    # Field order and scales match replay.ts. At a nominal 10:1 snow ratio,
    # a mm of frozen liquid equivalent represents one cm of snow.
    arrays = [
        temperature * 10,
        (fields["APTMP:2 m above ground"] - 273.15) * 10,
        fields["RH:2 m above ground"] * 10,
        fields["PRMSL:mean sea level"] / 10,
        fields["TCDC:entire atmosphere"] * 10,
        fields["GUST:surface"] * 36,
        precip * 16,
        precip * share * 16,
        fields["CAPE:surface"],
        fields["LCDC:low cloud layer"] * 10,
        fields["MCDC:middle cloud layer"] * 10,
        fields["HCDC:high cloud layer"] * 10,
    ]
    for level in LEVELS:
        for component in ("UGRD", "VGRD"):
            wind = fields[f"{component}:{level}"]
            if level.endswith(" mb"):
                above_ground = fields["PRES:surface"] >= int(level.split()[0]) * 100
                wind = np.where(above_ground, wind, np.nan)
            arrays.append(wind * 10)

    scaled = np.rint(np.stack(arrays))
    assert np.nanmax(np.abs(scaled)) < 32768
    return np.where(np.isfinite(scaled), scaled, -32768).astype("<i2")


if __name__ == "__main__":
    if CACHE:
        CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        frames = list(pool.map(extract, range(3, 73, 3)))
    values = np.stack([encode(frame, frames[i - 1] if i % 2 else None) for i, frame in enumerate(frames)])
    # One plane of low bytes then one of high bytes compresses better than interleaving.
    planes = values.view("u1").reshape(-1, 2).T
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(gzip.compress(b"GFS2411\n" + planes.tobytes(), compresslevel=9, mtime=0))
    print(OUTPUT, OUTPUT.stat().st_size)
