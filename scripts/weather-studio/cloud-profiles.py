"""Prepare optional GFS upper-air context for the two GOES cases.

Run python3 scripts/weather-studio/cloud-profiles.py [cache-directory] [--check]
with Python 3.12, numpy, eccodes and curl. Two indices and 50 byte ranges
total about 39 MB. --check compares the uncompressed JSON byte for byte.
Reuses the native grid and single forecast
valid time in each corresponding storm/*-wind.json. Surface pressure masks
underground isobars. HGT is geopotential height in geopotential metres ASL.
NOAA/NCEP GFS archive https://registry.opendata.aws/noaa-gfs-bdp-pds/
"""

import argparse
from datetime import datetime, timedelta
import gzip
from hashlib import sha256
import json
from pathlib import Path
import subprocess

import eccodes as ec
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
STUDIO = ROOT / "src/pages/dev-weather-studio/storm"
OUTPUT = ROOT / "vendor/bcdatamapper/datascrapers/weather-replays/output"
BASE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
LEVELS = (975, 925, 850, 700, 500, 300, 250, 200, 150, 100, 70, 50)
# Initialization, lead hours, spacing, SHA-256 of NOAA's index and of the
# selected GRIB messages in extraction order (PRES, then HGT/U/V per level).
CASES = {
    "pacific": (
        "2024-11-19T00:00:00.000Z", 24, 0.5,
        "49333357a16afc6723f758fc568f0d6a12b960ff99fd787073ae609a151825ca",
        "73576be407599e3226ce85c946ade4aa1f4db844b06ad794298d2abfde600a7d",
    ),
    "milton": (
        "2024-10-09T12:00:00.000Z", 7, 0.25,
        "70b9473aab67e260eaae4659a67a3126a40748695ecc2e2030166e88d0c50145",
        "6483d71b84762a0ff5de77226fce89be8c50fe0ac5e8db850eb87edeaf7db189",
    ),
}


def read(cache, url, label, span=None):
    name = f"{label}.idx" if span is None else f"{label}.{span[0]}-{span[1]}.grib2"
    path = cache / name if cache else None
    limit = 64000 if span is None else span[1] - span[0] + 1
    if not 0 < limit < 2_200_000:
        raise ValueError(f"Unexpected data length for {name}")
    if path and path.is_file():
        data = path.read_bytes()
    else:
        args = ["--range", f"{span[0]}-{span[1]}", url] if span else [url + ".idx"]
        data = subprocess.check_output(["curl", "-fsS", "--max-time", "60", "--max-filesize", str(limit), *args])
    if span and (len(data) != limit or data[:4] != b"GRIB" or data[-4:] != b"7777"):
        raise ValueError(f"Invalid GRIB block {name}")
    if path and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


def decode(data, field, level, issued, lead, grid):
    units = {"u": "m s**-1", "v": "m s**-1", "gh": "gpm", "sp": "Pa"}
    step = (grid["east"] - grid["west"]) / (grid["width"] - 1)
    ni, nj = int(360 / step), int(180 / step) + 1
    valid = issued + timedelta(hours=lead)
    if len(data) != int.from_bytes(data[8:16], "big"):
        raise ValueError(f"Corrupt GRIB size for {field} {level}")
    message = ec.codes_new_from_message(data)
    try:
        expected = {
            "shortName": field, "units": units[field], "level": level, "uvRelativeToGrid": 0,
            "typeOfLevel": "surface" if level == 0 else "isobaricInhPa",
            "dataDate": int(issued.strftime("%Y%m%d")), "dataTime": issued.hour * 100,
            "validityDate": int(valid.strftime("%Y%m%d")), "validityTime": valid.hour * 100,
            "stepType": "instant", "startStep": lead, "endStep": lead, "gridType": "regular_ll",
            "scanningMode": 0, "Ni": ni, "Nj": nj, "latitudeOfFirstGridPointInDegrees": 90,
            "longitudeOfFirstGridPointInDegrees": 0, "iDirectionIncrementInDegrees": step,
            "jDirectionIncrementInDegrees": step,
        }
        for key, value in expected.items():
            if ec.codes_get(message, key) != value:
                raise ValueError(f"Invalid {key} on {field} {level}")
        row = int((90 - grid["north"]) / step)
        col = int((grid["west"] % 360) / step)
        values = ec.codes_get_values(message).reshape(nj, ni)
        data = values[row:row + grid["height"], col:col + grid["width"]].flatten()
        if len(data) != grid["height"] * grid["width"]:
            raise ValueError("GFS does not cover the forecast crop")
        if ec.codes_get(message, "bitmapPresent"):
            data[data == ec.codes_get(message, "missingValue")] = np.nan
        return data
    finally:
        ec.codes_release(message)


def build(case, cache):
    surface = json.loads((STUDIO / f"{case}-wind.json").read_text())
    cycle, lead, step, index_hash, data_hash = CASES[case]
    issued = datetime.fromisoformat(cycle)
    grid = surface["grid"]
    label = f"{lead:03}"
    frame, = surface["frames"]
    stamp = frame["time"]
    if surface["issuedAt"] != cycle or datetime.fromisoformat(stamp) != issued + timedelta(hours=lead):
        raise ValueError("Wind replay and profile times differ")
    resolution = f"{step:.2f}".replace(".", "p")
    url = f"{BASE}/gfs.{issued:%Y%m%d/%H}/atmos/gfs.t{issued:%H}z.pgrb2.{resolution}.f{label}"
    if surface["sourceUrl"] != url or surface["provider"] != f"NOAA / NCEP GFS {step}°":
        raise ValueError("Wind replay and profile sources differ")
    if (
        grid["west"] % step or grid["north"] % step
        or grid["east"] - grid["west"] != (grid["width"] - 1) * step
        or grid["north"] - grid["south"] != (grid["height"] - 1) * step
    ):
        raise ValueError("Wind replay grid is off the native GFS grid")
    idx = read(cache, url, label)
    if sha256(idx).hexdigest() != index_hash:
        raise ValueError("Unexpected NOAA index")
    rows = [line.split(":") for line in idx.decode().splitlines()]
    spans = {(row[3], row[4]): (int(row[1]), int(rows[i + 1][1]) - 1) for i, row in enumerate(rows[:-1])}
    digest = sha256()

    def extract(data, field, level):
        digest.update(data)
        return decode(data, field, level, issued, lead, grid)

    pressure = extract(read(cache, url, label, spans["PRES", "surface"]), "sp", 0)
    planes = []
    previous = None
    for level in LEVELS:
        name = f"{level} mb"
        h = extract(read(cache, url, label, spans["HGT", name]), "gh", level)
        span = (spans["UGRD", name][0], spans["VGRD", name][1])
        pair = read(cache, url, label, span)
        split = int.from_bytes(pair[8:16], "big")
        u = extract(pair[:split], "u", level)
        v = extract(pair[split:], "v", level)
        valid = (pressure >= 100 * level) & np.isfinite(pressure + h + u + v)
        if not valid.any() or (previous is not None and (h[valid] <= previous[valid]).any()):
            raise ValueError(f"Missing or inverted height at {level} hPa")
        previous = np.where(valid, h, np.nan if previous is None else previous)
        planes.append(np.stack([np.where(valid, a, np.nan) for a in (u, v, h)]))
    if digest.hexdigest() != data_hash:
        raise ValueError(f"Unexpected NOAA data for {case}")
    metadata = {key: surface[key] for key in ("provider", "sourceUrl", "issuedAt", "grid")}
    metadata.update(time=stamp)
    return metadata, np.stack(planes)


def package(metadata, planes):
    # Preserve 0.1 m/s and 1 gpm, matching the Pacific map wind precision.
    # Nulls in all three fields mark an unsupported model level.
    records = []
    for level, fields in zip(LEVELS, planes, strict=True):
        record = {"level": level}
        for field, plane in zip(("u", "v", "height"), fields, strict=True):
            digits = None if field == "height" else 1
            record[field] = [round(float(n), digits) if np.isfinite(n) else None for n in plane]
        records.append(record)
    archive = dict(metadata, levels=records, units={"u": "m/s", "v": "m/s", "height": "gpm"})
    return json.dumps(archive, separators=(",", ":"), allow_nan=False, ensure_ascii=False).encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, nargs="?")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for key in CASES:
        metadata, planes = build(key, args.cache / key if args.cache else None)
        payload = package(metadata, planes)
        path = OUTPUT / f"{key}-wind-profile.json.gz"
        if args.check:
            if gzip.decompress(path.read_bytes()) != payload:
                raise ValueError(f"Stale GFS profile {path}")
        else:
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(gzip.compress(payload, compresslevel=9, mtime=0))
        print(path, path.stat().st_size, metadata["time"])
