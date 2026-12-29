"""Build the small, app-owned Nevada height texture from public-domain USGS 3DEP.

Usage: python scripts/michael-simulator/terrain.py PATH_TO_TILES
Requires Python, NumPy, rasterio and Pillow. Missing 1 arc-second tiles download
into the supplied scratch directory. No elevation services run during a trip.
"""

import argparse
import json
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


def fine_grid(folder: Path):
    """Preserve original samples around the places with useful ridge views.

    One PNG, with a 16-bit decimetre height per cell. Windows are stacked in
    manifest order. Coordinates refer to the upper left edge of each block.
    """
    windows = json.loads((OUT.parent / "matching/terrain-windows.json").read_text())
    arrays = []
    for region in windows:
        size = region["size"]
        rows = region.get("rows", size)
        density = region["density"]
        west = round(region["west"] * density)
        north = round(region["north"] * density)
        array = np.full((rows, size), np.nan, dtype=np.float32)
        for y in range((north - rows) // density + 1, (north - 1) // density + 2):
            for x in range(west // density, (west + size - 1) // density + 1):
                tile = f"n{y}w{-x}"
                path = folder / f"{tile}.tif"
                if density == 10800:
                    # This small 1/3 arc-second crop resolves the cliffs at Potosi.
                    # Read only intersecting GeoTIFF blocks from USGS.
                    path = folder / f"USGS_13_{tile}.tif"
                    if not path.exists():
                        path = f"/vsicurl/{BASE.replace('/1/', '/13/')}/{tile}/USGS_13_{tile}.tif"
                left = max(0, x * density - west)
                right = min(size, (x + 1) * density - west)
                top = max(0, north - y * density)
                bottom = min(rows, north - (y - 1) * density)
                with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"), rasterio.open(path) as src:
                    assert abs(src.transform.a * density - 1) < 1e-6
                    col, row = (~src.transform) * ((west+left)/density, (north-top)/density)
                    win = Window(round(col), round(row), right-left, bottom-top)
                    array[top:bottom, left:right] = src.read(1, window=win)
        assert np.isfinite(array).all() and array.min() > 0 and array.max() < 6500
        arrays.append(np.rint(array * 10).astype('uint16'))
    width = max(a.shape[1] for a in arrays)
    packed = np.vstack([np.pad(a, ((0, 0), (0, width-a.shape[1])), 'edge') for a in arrays])
    path = OUT.with_name("ridges.png")
    Image.fromarray(packed).save(path, optimize=True)
    print(path, packed.shape, path.stat().st_size)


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
    fine_grid(folder)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    build(parser.parse_args().folder)
