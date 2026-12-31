"""Rebuild the Prince George HRDPS replay, independently of the app build.

python3 scripts/weather-studio/hrdps-interior.py [external-cache-dir] [--check]
Python 3.12, NumPy 2.6.0, ecCodes 2.50.2 with JPEG2000, curl. A cold
run reads 189 GRIB2 files (~238 MB). --check compares uncompressed bytes.

Data Source: Environment and Climate Change Canada, via Dynamical.
https://eccc-msc.github.io/open-data/en/msc-data/nwp_hrdps/readme_hrdps-datamart/
https://eccc-msc.github.io/open-data/en/licence/
https://source.coop/dynamical/eccc-hrdps-grib

PGMaps resamples the 2.5 km rotated grid to a geographic grid near Prince
George, BC. Each level is a forecast pressure surface with its own height.
Relative humidity (%) alone cannot determine cloud fraction or radar reflectivity.
"""

import argparse
from datetime import datetime, timedelta, timezone
import gzip
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from zlib import crc32

import eccodes as ec
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "src/pages/dev-weather-studio/forecast/interior.json"
OUTPUT = ROOT / "vendor/bcdatamapper/datascrapers/weather-replays/output/hrdps-interior.bin.gz"
BASE = "https://s3-us-west-2.amazonaws.com/us-west-2.opendata.source.coop/dynamical/eccc-hrdps-grib"
ISSUED = datetime(2026, 12, 29, 0, tzinfo=timezone.utc)
# SHA-256 of all original GRIB messages per lead hour in field order below.
LEADS = {
    3: "822a6036b953e6e3aae57713343fab490d4e160271868afd51ebfad49c9ef619",
    6: "5711e2d629f0d04dcc102265c5dbe1529a712572def1e8ed40c014704285ac48",
    9: "dd0c00a16ab07af2664727e88aae97116e1cc2f9d1db2a276c3d05eb5a41febc",
}
LEVELS = [925, 900, 875, 850, 800, 750, 700, 650, 600, 550, 500, 450, 400, 300]
# Corner sample centres. 120 x 96 intervals of 2.5 km at 53.9114 N,
# 122.749 W using radius 6371.0088 km. West-to-east, northern row first.
GRID = dict(width=121, height=97, west=-125.0391512, south=52.83221556, east=-120.4588488, north=54.99058444)
MISSING = -32768
SURFACE = {
    "terrain": ("HGT_Sfc", "orog", "m", "surface", 0),
    "surfacePressure": ("PRES_Sfc", "sp", "Pa", "surface", 0),
    "temperature": ("TMP_AGL-2m", "2t", "K", "heightAboveGround", 2),
    "humidity": ("RH_AGL-2m", "2r", "%", "heightAboveGround", 2),
    "u": ("UGRD_AGL-10m", "10u", "m s**-1", "heightAboveGround", 10),
    "v": ("VGRD_AGL-10m", "10v", "m s**-1", "heightAboveGround", 10),
    "pressure": ("PRMSL_MSL", "prmsl", "Pa", "meanSea", 0),
}
UPPER = {
    "height": ("HGT", "gh", "gpm"),
    "humidity": ("RH", "r", "%"),
    "u": ("UGRD", "u", "m s**-1"),
    "v": ("VGRD", "v", "m s**-1"),
}
# Encoded value divided by this number gives m (terrain), gpm (height),
# hPa (both pressures), °C, % or m/s. No per-field offsets.
DIVISORS = dict(terrain=1, surfacePressure=10, temperature=10, humidity=10, u=10, v=10, pressure=10, height=1)
NATIVE = dict(
    edition=2, centre="cwao", gridType="rotated_ll", scanningMode=64, Nx=2540, Ny=1290,
    longitudeOfFirstGridPointInDegrees=345.17878, latitudeOfFirstGridPointInDegrees=-12.302501,
    iDirectionIncrementInDegrees=0.0225, jDirectionIncrementInDegrees=0.0225,
    longitudeOfSouthernPoleInDegrees=245.305142, latitudeOfSouthernPoleInDegrees=-36.08852,
    angleOfRotationInDegrees=0,
)


class Sampling:
    """Four native neighbours and their true wind bases at each sample."""

    def __init__(self):
        lon, lat = np.meshgrid(
            np.linspace(GRID["west"], GRID["east"], GRID["width"]),
            np.linspace(GRID["north"], GRID["south"], GRID["height"]),
        )
        lat = np.deg2rad(lat)
        delta = np.deg2rad(lon - NATIVE["longitudeOfSouthernPoleInDegrees"])
        tilt = np.deg2rad(90 + NATIVE["latitudeOfSouthernPoleInDegrees"])
        s, c = np.sin(tilt), np.cos(tilt)
        a, b, z = np.cos(lat) * np.cos(delta), np.cos(lat) * np.sin(delta), np.sin(lat)
        lon0 = NATIVE["longitudeOfFirstGridPointInDegrees"] - 360
        lat0 = NATIVE["latitudeOfFirstGridPointInDegrees"]
        step = NATIVE["iDirectionIncrementInDegrees"]
        x = (np.rad2deg(np.arctan2(b, a * c + z * s)) - lon0) / step
        y = (np.rad2deg(np.arcsin(z * c - a * s)) - lat0) / step
        i, j = np.floor(x).astype(int), np.floor(y).astype(int)
        if i.min() < 0 or j.min() < 0 or i.max() + 1 >= NATIVE["Nx"] or j.max() + 1 >= NATIVE["Ny"]:
            raise ValueError("HRDPS does not cover the requested crop")
        fx, fy = x - i, y - j
        self.weights = np.stack([(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy])
        ix = np.stack([i, i + 1, i, i + 1])
        iy = np.stack([j, j, j + 1, j + 1])
        self.indices = iy * NATIVE["Nx"] + ix
        # Rotate grid winds at each *source* cell before interpolation.
        xr, yr = np.deg2rad(lon0 + step * ix), np.deg2rad(lat0 + step * iy)
        east = s * np.sin(xr)
        north = c * np.cos(yr) - s * np.sin(yr) * np.cos(xr)
        scale = np.hypot(east, north)
        self.sin, self.cos = east / scale, north / scale

    def sample(self, fields, valid=True):
        u, v = fields["u"], fields["v"]
        fields = dict(fields, u=u * self.cos + v * self.sin, v=v * self.cos - u * self.sin)
        # A missing or below-ground contributor invalidates the interpolation.
        return {
            name: np.sum(np.where(self.weights == 0, 0, self.weights * np.where(valid, values, np.nan)), axis=0)
            for name, values in fields.items()
        }


def fetch(cache, lead, field):
    name = f"{ISSUED:%Y%m%dT%H}Z_MSC_HRDPS_{field}_RLatLon0.0225_PT{lead:03}H.grib2"
    path = cache / name if cache else None
    if path and path.is_file():
        data = path.read_bytes()
    else:
        url = f"{BASE}/{ISSUED:%Y%m%d/%H}/{lead:03}/{name}"
        data = subprocess.check_output([
            "curl", "-fsS", "--retry", "3", "--max-time", "60", "--max-filesize", "5000000", url,
        ])
    if data[:4] != b"GRIB" or data[-4:] != b"7777" or len(data) != int.from_bytes(data[8:16], "big"):
        raise ValueError(f"Invalid HRDPS GRIB block {name}")
    if path and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


def frame(lead, cache, sampling):
    digest = sha256()
    valid_at = ISSUED + timedelta(hours=lead)

    def read(field, short, units, kind, level):
        data = fetch(cache, lead, field)
        digest.update(data)
        message = ec.codes_new_from_message(data)
        try:
            expected = dict(
                NATIVE, shortName=short, units=units, typeOfLevel=kind, level=level, stepType="instant",
                dataDate=int(ISSUED.strftime("%Y%m%d")), dataTime=ISSUED.hour * 100,
                validityDate=int(valid_at.strftime("%Y%m%d")), validityTime=valid_at.hour * 100,
                startStep=lead, endStep=lead,
            )
            if units == "m s**-1":
                expected["uvRelativeToGrid"] = 1
            for key, value in expected.items():
                if ec.codes_get(message, key) != value:
                    raise ValueError(f"Unexpected {key} for {field} at +{lead} h")
            values = ec.codes_get_values(message)[sampling.indices]
            if ec.codes_get(message, "bitmapPresent"):
                values[values == ec.codes_get(message, "missingValue")] = np.nan
            return values
        finally:
            ec.codes_release(message)

    surface = {key: read(*args) for key, args in SURFACE.items()}
    surface["surfacePressure"] /= 100
    surface["pressure"] /= 100
    surface["temperature"] -= 273.15
    ground = sampling.sample(surface)
    arrays = [ground]
    previous = np.rint(ground["terrain"])
    for p in LEVELS:
        layer = {
            key: read(f"{field}_ISBL_{p:04}", short, units, "isobaricInhPa", p)
            for key, (field, short, units) in UPPER.items()
        }
        # Surface pressure excludes underground levels. Compare geopotential
        # metres against model terrain metres as an additional height screen.
        valid = (surface["surfacePressure"] > p) & (layer["height"] > surface["terrain"])
        result = sampling.sample(layer, valid)
        # Also discard ambiguous ties at the precision available to the app.
        height = np.rint(result["height"])
        valid = (np.rint(ground["surfacePressure"] * 10) > p * 10) & (height > np.rint(ground["terrain"]))
        if not valid.any() or (height[valid] <= previous[valid]).any():
            raise ValueError(f"Missing or inverted height at {p} hPa, +{lead} h")
        previous = np.where(valid, height, previous)
        arrays.append({key: np.where(valid, values, np.nan) for key, values in result.items()})
    if digest.hexdigest() != LEADS[lead]:
        raise ValueError(f"Original GRIB messages changed at +{lead} h")

    # No header. For each time, all surface planes followed by all upper
    # planes at each pressure level. Zero is a value, never a missing code.
    packed = np.stack([np.rint(a * DIVISORS[k]) for fields in arrays for k, a in fields.items()])
    if np.isinf(packed).any() or np.nanmax(np.abs(packed)) >= 32768:
        raise ValueError(f"Unrepresentable HRDPS value at +{lead} h")
    return np.where(np.isnan(packed), MISSING, packed).astype("<i2").tobytes()


def manifest(payload):
    issued = int(ISSUED.timestamp() * 1000)
    return dict(
        format=1, grid=GRID, issuedAt=issued, times=[issued + hour * 3600000 for hour in LEADS],
        levels=LEVELS, sourceUrl="https://source.coop/dynamical/eccc-hrdps-grib",
        attribution="Data Source: Environment and Climate Change Canada · HRDPS via Dynamical",
        missing=MISSING, surface=list(SURFACE), upper=list(UPPER), divisors=DIVISORS, crc32=crc32(payload),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, nargs="?")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    sampling = Sampling()
    payload = b"".join(frame(lead, args.cache, sampling) for lead in LEADS)
    metadata = manifest(payload)
    if args.check:
        if json.loads(MANIFEST.read_text(encoding="utf-8")) != metadata or gzip.decompress(OUTPUT.read_bytes()) != payload:
            raise ValueError("HRDPS replay or manifest differs from the pinned source data")
    else:
        lines = []
        for key, value in metadata.items():
            item = json.dumps(value, indent=2 if isinstance(value, dict) else None, ensure_ascii=False)
            lines.append(f'  "{key}": ' + item.replace("\n", "\n  "))
        OUTPUT.write_bytes(gzip.compress(payload, compresslevel=9, mtime=0))
        MANIFEST.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")
    print(OUTPUT.name, len(payload), "bytes uncompressed, SHA-256", sha256(payload).hexdigest())
