"""Shared NOAA ETOPO 2022 surface grid extraction for radar replays.

Each generator pins the GeoTIFF byte ranges required for its radar footprint.
The data retain their signed bathymetry. The browser clamps it to sea level.
"""

import gzip
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen

import numpy as np
from osgeo import gdal

REPLAYS = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/weather-replays/output"
OUTPUT = Path(__file__).resolve().parents[2] / "src/pages/dev-weather-studio/radar-volume"
BASE = "https://www.ngdc.noaa.gov/mgg/global/relief/ETOPO2022/"
STEP = 0.005


def read_window(path, cache, source, tile_size, ranges, bounds):
    """Restore the original TIFF offsets in a sparse local file."""
    with path.open("wb") as stream:
        stream.truncate(tile_size)
        for first, last, digest in ranges:
            part = cache / f"bytes-{first}-{last}"
            if part.is_file():
                data = part.read_bytes()
            else:
                request = Request(source, headers={"Range": f"bytes={first}-{last}"})
                with urlopen(request, timeout=30) as response:
                    if response.status != 206:
                        raise ValueError("ETOPO service did not accept a partial request")
                    data = response.read(last - first + 2)
            if sha256(data).hexdigest() != digest:
                raise ValueError(f"ETOPO bytes {first}-{last} changed. Verify the source before rebuilding.")
            if not part.exists():
                part.write_bytes(data)
            stream.seek(first)
            stream.write(data)

    dataset = gdal.Open(str(path))
    origin_x, dx, skew_x, origin_y, skew_y, dy = dataset.GetGeoTransform()
    if (
        not np.allclose((dx, dy, skew_x, skew_y), (1 / 240, -1 / 240, 0, 0))
        or "EGM2008" not in dataset.GetProjection()
    ):
        raise ValueError("Unexpected NOAA elevation grid or datum")
    west, south, east, north = bounds
    width, height = round((east - west) / STEP), round((north - south) / STEP)
    # Align both grids by pixel centres. Use the exact radar footprint.
    x = (west - origin_x + (np.arange(width) + 0.5) * (east - west) / width) * 240 - 0.5
    y = (origin_y - north + (np.arange(height) + 0.5) * (north - south) / height) * 240 - 0.5
    left, top = x.astype(int), y.astype(int)
    grid = dataset.ReadAsArray(
        int(left[0]), int(top[0]), int(left[-1] - left[0] + 2), int(top[-1] - top[0] + 2)
    )
    if not (np.isfinite(grid).all() and grid.min() > -1000 and grid.max() < 3600):
        raise ValueError("Unexpected or missing radar-area elevations")
    dx, dy = x - left, (y - top)[:, None]
    rows, cols = top[:, None] - top[0], left - left[0]
    above = grid[rows, cols] * (1 - dx) + grid[rows, cols + 1] * dx
    below = grid[rows + 1, cols] * (1 - dx) + grid[rows + 1, cols + 1] * dx
    return np.rint(above * (1 - dy) + below * dy).astype("<i2")


def build(scene, tile, tile_size, ranges):
    gdal.UseExceptions()
    source = BASE + f"data/15s/15s_surface_elev_gtif/ETOPO_2022_v1_15s_{tile}_surface.tif"
    radar = "milton-radar.json" if scene == "milton" else "fraser.json"
    grid = json.loads((OUTPUT / radar).read_text())
    bounds = grid.get("grid", grid)["bounds"]
    with TemporaryDirectory() as tmp:
        cache = Path(sys.argv[1] if len(sys.argv) > 1 else tmp)
        cache.mkdir(parents=True, exist_ok=True)
        data = read_window(Path(tmp) / "etopo.tif", cache, source, tile_size, ranges, bounds)
    packed = gzip.compress(data.tobytes(), compresslevel=9, mtime=0)
    manifest = {
        "encoding": "Gzip signed little-endian int16 in metres, west to east, rows north to south.",
        "rangeMetres": [int(data.min()), int(data.max())],
        "sha256": sha256(packed).hexdigest(),
        "source": source,
        "product": "NOAA National Centers for Environmental Information. 2022. ETOPO 2022 15 Arc-Second Global Relief Model.",
        "doi": "https://doi.org/10.25921/fd45-gt74",
        "terms": BASE + "docs/1.2%20ETOPO%202022%20User%20Guide.pdf",
        "accessed": "2026-12-30",
        "method": "PGMaps clip and bilinear interpolation at pixel centres. Tidal elevations can be negative. Includes bathymetry. No masked cells in this crop.",
        "sourceResolution": "15 arcseconds",
        "horizontal": "WGS 84",
        "vertical": "EGM2008 geoid (metres)",
        "bounds": bounds,
        "width": data.shape[1],
        "height": data.shape[0],
        "stepDegrees": STEP,
        "ranges": [{"first": a, "last": b, "sha256": digest} for a, b, digest in ranges],
    }
    (REPLAYS / f"{scene}-dem.bin").write_bytes(packed)
    (OUTPUT / f"{scene}-dem.json").write_text(json.dumps(manifest, indent=2) + "\n")
