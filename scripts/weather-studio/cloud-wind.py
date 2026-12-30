"""Extract one independent GFS surface forecast for each 3D GOES replay.

Run python3 scripts/weather-studio/cloud-wind.py [cache-directory] [--check]
with Python 3.12, numpy, eccodes and curl. Four HTTP ranges total 3.3 MB.
The PGMaps build uses only the generated JSON. --check compares it byte for byte.
NOAA/NCEP GFS archive https://registry.opendata.aws/noaa-gfs-bdp-pds/
"""

import argparse
from datetime import datetime, timedelta
from hashlib import sha256
import json
from pathlib import Path
import subprocess

import eccodes
import numpy as np

STUDIO = Path(__file__).resolve().parents[2] / "src/pages/dev-weather-studio"
BASE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"

# Initialization, lead hours, native spacing, then inclusive byte ranges from
# each sourceUrl + ".idx" for GUST:surface and contiguous UGRD/VGRD:10 m above ground.
CASES = {
    "pacific": (
        "2024-11-19T00:00:00.000Z", 24, 0.5,
        (1971125, 2158412, "1b7a75699297adb44dd4444ce5d37bad5dfac1a4b54ae2bdf7e15296a83df361"),
        (125758909, 126321259, "a8d43ed0a9674ef0a0acd547341f1659e35a7d1b7f679d6738a76de4b0247593"),
    ),
    "milton": (
        "2024-10-09T12:00:00.000Z", 7, 0.25,
        (6541384, 7161489, "25e44b532f26294220e46100d662ffd4cc011f1ef3079d58b063a8ec6dae543a"),
        (426345788, 428280479, "f3f5eb7dc6868d7848c9fe7de9750bd28fc313190c51c84e8569488c9e252a1a"),
    ),
}


def fetch(url, interval, cache):
    first, last, digest = interval
    span = f"{first}-{last}"
    path = cache / f"{url[-3:]}.{span}.grib2" if cache else None
    size = last - first + 1
    if path and path.is_file():
        data = path.read_bytes()
    else:
        data = subprocess.check_output([
            "curl", "-fsS", "--max-time", "60", "--retry", "3",
            "--max-filesize", str(size), "--range", span, url,
        ])
    if len(data) != size or sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected NOAA data for {url} bytes {span}")
    if path and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


def scene_grid(case, valid, step):
    scans = json.loads((STUDIO / "imagery" / f"{case}-clouds.json").read_text())["frames"]
    bounds = scans[0]["bounds"]
    for scan in scans:
        offsets = [abs(datetime.fromisoformat(scan[k]) - valid) for k in ("time", "startTime", "endTime")]
        if scan["bounds"] != bounds or max(offsets) > timedelta(hours=1):
            raise ValueError(f"Recheck GFS coverage for {case} at {scan['time']}")
    # Both scenes use native nodes west of Greenwich. Include one extra node
    # on every side so even the edges can be sampled without extrapolating.
    w, s, e, n = bounds
    if not (-180 < w < e < 0 and -90 < s < n < 90) or any(v % step for v in bounds):
        raise ValueError(f"Unexpected {case} bounds {bounds}")
    return {
        "west": w - step, "south": s - step, "east": e + step, "north": n + step,
        "width": int((e - w) / step) + 3, "height": int((n - s) / step) + 3,
    }


def decode(raw, name, issued, lead, valid, step, grid):
    msg = eccodes.codes_new_from_message(raw)
    try:
        ni, nj = int(360 / step), int(180 / step) + 1
        expected = {
            "shortName": name, "units": "m s**-1",
            "typeOfLevel": "surface" if name == "gust" else "heightAboveGround",
            "level": 0 if name == "gust" else 10, "uvRelativeToGrid": 0,
            "dataDate": int(issued.strftime("%Y%m%d")), "dataTime": issued.hour * 100,
            "validityDate": int(valid.strftime("%Y%m%d")), "validityTime": valid.hour * 100,
            "stepType": "instant", "startStep": lead, "endStep": lead,
            "gridType": "regular_ll", "scanningMode": 0, "Ni": ni, "Nj": nj,
            "latitudeOfFirstGridPointInDegrees": 90, "longitudeOfFirstGridPointInDegrees": 0,
            "iDirectionIncrementInDegrees": step, "jDirectionIncrementInDegrees": step,
        }
        for key, value in expected.items():
            if eccodes.codes_get(msg, key) != value:
                raise ValueError(f"Unexpected {key} for {name} at {valid}")
        # Native row order is north to south with longitude increasing eastward.
        row, col = int((90 - grid["north"]) / step), int((grid["west"] % 360) / step)
        values = eccodes.codes_get_values(msg).reshape(nj, ni)
        crop = values[row:row + grid["height"], col:col + grid["width"]].flatten()
        if eccodes.codes_get(msg, "bitmapPresent"):
            crop[crop == eccodes.codes_get(msg, "missingValue")] = np.nan
        if name == "gust":
            # The separate gust diagnostic can be lower than |U,V| at 10 m.
            # Preserve its values in km/h. Earth-relative U/V stay in m/s.
            crop *= 3.6
        return [round(float(v), 2) if np.isfinite(v) else None for v in crop]
    finally:
        eccodes.codes_release(msg)


def generate(case, cache):
    stamp, lead, step, gust_range, wind_range = CASES[case]
    issued = datetime.fromisoformat(stamp)
    valid = issued + timedelta(hours=lead)
    grid = scene_grid(case, valid, step)
    resolution = f"{step:.2f}".replace(".", "p")
    url = f"{BASE}/gfs.{issued:%Y%m%d/%H}/atmos/gfs.t{issued:%H}z.pgrb2.{resolution}.f{lead:03}"
    gust = fetch(url, gust_range, cache)
    wind = fetch(url, wind_range, cache)
    # GRIB2 Section 0 includes the length in bytes of the first (U) message.
    split = int.from_bytes(wind[8:16], "big")
    frame = {"time": valid.strftime("%Y-%m-%dT%H:%M:%S.000Z")}
    for field, name, data in (("u", "10u", wind[:split]), ("v", "10v", wind[split:]), ("gust", "gust", gust)):
        frame[field] = decode(data, name, issued, lead, valid, step, grid)
    return {
        "provider": f"NOAA / NCEP GFS {step}°", "sourceUrl": url, "issuedAt": stamp,
        "grid": grid, "frames": [frame],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, nargs="?")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for key in CASES:
        forecast = generate(key, args.cache / key if args.cache else None)
        payload = json.dumps(forecast, separators=(",", ":"), allow_nan=False, ensure_ascii=False) + "\n"
        output = STUDIO / "storm" / f"{key}-wind.json"
        if args.check:
            if output.read_bytes() != payload.encode():
                raise ValueError(f"Stale GFS snapshot {output}")
        else:
            output.write_bytes(payload.encode())
        print(output, output.stat().st_size, forecast["frames"][0]["time"])
