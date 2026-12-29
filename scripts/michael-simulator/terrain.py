"""Build the small, app-owned Nevada height texture from public-domain USGS 3DEP.

Usage: python scripts/michael-simulator/terrain.py PATH_TO_TILES
Requires Python, NumPy, rasterio and Pillow. Missing 1 arc-second tiles download
into the supplied scratch directory. No elevation services run during a trip.
"""

import argparse
from pathlib import Path
from urllib.request import urlretrieve

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.windows import Window

BASE = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/current"
OUT = Path(__file__).resolve().parents[2] / "src/pages/dev-michael-simulator/nevada.png"
DENSITY = 224  # cells per degree, geographic. See relief.ts for decoding.


def build(folder: Path):
    folder.mkdir(parents=True, exist_ok=True)
    height = np.empty((6 * DENSITY, 9 * DENSITY), dtype=np.float32)
    for row, lat in enumerate(range(41, 35, -1)):
        for column, west in enumerate(range(122, 113, -1)):
            tile = f"n{lat}w{west}"
            path = folder / f"{tile}.tif"
            if not path.is_file():
                urlretrieve(f"{BASE}/{tile}/USGS_1_{tile}.tif", path)
            with rasterio.open(path) as src:
                # Overlap on all four edges. Only the central 1° belongs to this tile.
                assert src.width == src.height and src.width in (3604, 3612)
                border = (src.width - 3600) // 2
                cells = src.read(
                    1,
                    window=Window(border, border, 3600, 3600),
                    out_shape=(DENSITY, DENSITY),
                    resampling=Resampling.average,
                )
            y, x = row * DENSITY, column * DENSITY
            height[y:y + DENSITY, x:x + DENSITY] = cells

    assert np.isfinite(height).all() and height.min() >= -100 and height.max() < 4490
    # One byte per cell. This is for the small locator and distant relief, never navigation.
    Image.fromarray(np.rint((height + 100) / 18).astype('uint8')).save(OUT, optimize=True)
    print(OUT, OUT.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    build(parser.parse_args().folder)
