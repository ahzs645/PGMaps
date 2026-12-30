"""Extract NOAA GFS 1° winds at the exact valid times of the Milton replay.

Run python3 scripts/weather-studio/milton-wind.py [optional-cache-directory]
with numpy, eccodes and curl. Nineteen requests read ~1.8 MB of NOAA data.
No PGMaps build dependency. https://registry.opendata.aws/noaa-gfs-bdp-pds/
"""

import gzip
import json
from pathlib import Path
import subprocess
import sys

import eccodes
import numpy as np

ROOT = "https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20241008/12/atmos/gfs.t12z.pgrb2.1p00.f"
OUTPUT = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/weather-replays/output/gfs-milton-20241008.json.gz"
LEADS = [3, 12, 24, 36, 48, 60, 72, 96, 120]
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if CACHE:
    CACHE.mkdir(parents=True, exist_ok=True)


def fetch(hour, start=None, end=None):
    index = start is None
    limit = 65_536 if index else end - start + 1
    if not 0 < limit <= 200_000:
        raise ValueError("Unexpected NOAA range length")
    key = f"{hour:03}" + (".idx" if index else f".{start}-{end}.grib2")
    if CACHE and (CACHE / key).is_file():
        return (CACHE / key).read_bytes()
    args = [] if index else ["-r", f"{start}-{end}"]
    url = ROOT + f"{hour:03}" + (".idx" if index else "")
    data = subprocess.check_output([
        "curl", "-fsS", "--max-filesize", str(limit), "--max-time", "30", *args, url
    ])
    if not index and (len(data) != limit or not data.startswith(b"GRIB") or not data.endswith(b"7777")):
        raise ValueError(f"Unexpected NOAA response for {key}")
    if CACHE:
        (CACHE / key).write_bytes(data)
    return data


def decode(raw, name, hour):
    msg = eccodes.codes_new_from_message(raw)
    try:
        expected = {
            "shortName": name, "dataDate": 20241008, "dataTime": 1200,
            "stepType": "instant", "endStep": hour, "Ni": 360, "Nj": 181,
            "latitudeOfFirstGridPointInDegrees": 90, "longitudeOfFirstGridPointInDegrees": 0,
            "iDirectionIncrementInDegrees": 1, "jDirectionIncrementInDegrees": 1, "scanningMode": 0,
        }
        if name != "lsm":
            expected.update({"units": "m s**-1", "uvRelativeToGrid": 0, "level": 10})
        for key, value in expected.items():
            if eccodes.codes_get(msg, key) != value:
                raise ValueError(f"Unexpected {key} for {name} at +{hour}h")
        # Native 1° nodes at 146..9 W and 36 N..6 S include a one-node
        # margin for centred differences at every edge of the displayed grid.
        crop = eccodes.codes_get_values(msg).reshape(181, 360)[54:97, 214:352].copy()
        if eccodes.codes_get(msg, "bitmapPresent"):
            crop[crop == eccodes.codes_get(msg, "missingValue")] = np.nan
        return crop
    finally:
        eccodes.codes_release(msg)


def main():
    frames = []
    ocean = None
    for hour in LEADS:
        rows = [line.split(":") for line in fetch(hour).decode().splitlines()]
        offsets = [int(row[1]) for row in rows]
        names = [":".join(row[2:6]) for row in rows]
        suffix = f":{hour} hour fcst"
        if ocean is None:
            # LAND is the static model land/sea mask, distinct from sea ice.
            j = names.index("d=2024100812:LAND:surface" + suffix)
            ocean = decode(fetch(hour, offsets[j], offsets[j + 1] - 1), "lsm", hour) == 0
        i = names.index("d=2024100812:UGRD:10 m above ground" + suffix)
        if names[i + 1] != "d=2024100812:VGRD:10 m above ground" + suffix:
            raise ValueError("Expected adjacent wind components")
        raw = fetch(hour, offsets[i], offsets[i + 2] - 1)
        split = offsets[i + 1] - offsets[i]
        u = decode(raw[:split], "10u", hour)
        v = decode(raw[split:], "10v", hour)
        valid = ocean & np.isfinite(u) & np.isfinite(v)
        if not valid.any():
            raise ValueError("Missing marine winds")
        frame = {"hour": hour}
        for key, values in [("u", u), ("v", v)]:
            # Signed centimetres per second. JSON null preserves gaps.
            frame[key] = [int(x) if keep else None for x, keep in zip(np.rint(values * 100).flat, valid.flat)]
        frames.append(frame)
    archive = {
        "source": ROOT, "cycle": "2024-10-08T12:00:00Z", "unit": "cm/s",
        "bounds": [-146, -6, -9, 36], "frames": frames,
    }
    OUTPUT.write_bytes(gzip.compress(json.dumps(archive, separators=(",", ":")).encode(), mtime=0))
    print(f"{OUTPUT}: {OUTPUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
