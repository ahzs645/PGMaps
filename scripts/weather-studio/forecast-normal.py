"""Build the Pacific cyclone replay's 1990–2019 ERA5 sea-level pressure climatology.

Run python3 scripts/weather-studio/forecast-normal.py with numpy, curl and
libblosc1 (1.21+). This standalone preparation step fetches six objects
totalling about 8 MB. The app reads only the regional 13-time crop.

WeatherBench 2's smoothed ERA5 climatology uses UTC hour and ordinal day
of year, including leap day. https://weatherbench2.readthedocs.io/en/latest/data-guide.html#era5-climatology
ERA5: https://doi.org/10.24381/cds.adbb2d47
Licence: https://storage.googleapis.com/weatherbench2/datasets/era5-hourly-climatology/LICENSE
"""

import ctypes as c
from ctypes.util import find_library
from datetime import UTC, datetime, timedelta
import gzip
import json
from pathlib import Path
import subprocess

import numpy as np

BASE = (
    "https://storage.googleapis.com/weatherbench2/datasets/era5-hourly-climatology/"
    "1990-2019_6h_240x121_equiangular_with_poles_conservative.zarr/"
)
FIELD = "mean_sea_level_pressure"
OUTPUT = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/weather-replays/output/era5-pacific-1990-2019.json.gz"
START = datetime(2024, 11, 19, tzinfo=UTC)
BL = c.CDLL(find_library("blosc"))


def fetch(path, limit):
    return subprocess.check_output([
        "curl", "-fsS", "--max-filesize", str(limit), "--max-time", "45", BASE + path
    ])


# One Blosc chunk per coordinate and one for the field. Check dimensions,
# byte lengths and ordering before decompressing into the fixed-size arrays.
def chunk(metadata, name, index, shape, dtype):
    meta = metadata[name + "/.zarray"]
    assert tuple(meta["chunks"]) == shape and meta["order"] == "C" and meta["dtype"] == dtype
    assert meta["compressor"]["id"] == "blosc" and not meta["filters"]
    result = np.empty(shape, dtype=dtype)
    encoded = fetch(name + "/" + index, 9_000_000 if name == FIELD else 8_192)
    size = c.c_size_t()
    valid = BL.blosc_cbuffer_validate(encoded, c.c_size_t(len(encoded)), c.byref(size))
    if valid != 0 or size.value != result.nbytes:
        raise ValueError("Invalid WeatherBench 2 chunk")
    count = BL.blosc_decompress(encoded, c.c_void_p(result.ctypes.data), size)
    if count != result.nbytes:
        raise ValueError("Incomplete WeatherBench 2 array")
    return result


def main():
    metadata = json.loads(fetch(".zmetadata", 150_000))["metadata"]
    attrs = metadata[FIELD + "/.zattrs"]
    assert attrs["units"] == "Pa" and attrs["_ARRAY_DIMENSIONS"] == ["hour", "dayofyear", "longitude", "latitude"]
    hours = chunk(metadata, "hour", "0", (4,), "<i8")
    days = chunk(metadata, "dayofyear", "0", (366,), "<i8")
    longitude = chunk(metadata, "longitude", "0", (240,), "<f8")
    latitude = chunk(metadata, "latitude", "0", (121,), "<f8")
    np.testing.assert_array_equal(hours, [0, 6, 12, 18])
    np.testing.assert_array_equal(days, np.arange(1, 367))
    np.testing.assert_allclose(longitude, np.arange(0, 360, 1.5))
    np.testing.assert_allclose(latitude, np.arange(-90, 91, 1.5), atol=1e-10)
    # Day chunk 10 starts at ordinal 301. Keep one surrounding node at every
    # edge of the 160–100° W, 34–68° N GFS grid for bilinear interpolation.
    index = "0.10.0.0"
    data = chunk(metadata, FIELD, index, (4, 30, 240, 121), "<f4")
    records = []
    for step in range(13):
        time = START + timedelta(hours=6 * step)
        day = time.timetuple().tm_yday
        offset = day - days[300]
        assert 0 <= offset < 30
        crop = data[time.hour // 6, offset, 133:175, 82:107].T[::-1]
        assert np.isfinite(crop).all() and 90_000 < crop.min() <= crop.max() < 110_000
        records.append({"day": day, "hour": time.hour, "pa": np.rint(crop).astype(int).ravel().tolist()})
    output = {
        "source": BASE + FIELD + "/" + index,
        "credit": (
            "Google WeatherBench 2. Contains modified Copernicus Climate Change Service information 2024. "
            "Neither the European Commission nor ECMWF is responsible for any use of the Copernicus "
            "information or data it contains."
        ),
        "period": "1990-2019",
        "grid": {"west": -160.5, "east": -99, "north": 69, "south": 33, "width": 42, "height": 25},
        "records": records,
    }
    OUTPUT.write_bytes(gzip.compress(json.dumps(output, separators=(",", ":")).encode(), mtime=0))
    print(f"{OUTPUT}: {OUTPUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
