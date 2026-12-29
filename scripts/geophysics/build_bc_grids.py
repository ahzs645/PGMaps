"""Cut British Columbia's magnetic and gravity grids for the map from the USGS's continental ones.

    python build_bc_grids.py GeophysicsMag_USCanada.tif GeophysicsGravity_USCanada.tif public/data/geophysics

Needs rasterio. Sources, terms and what is changed: docs/geophysics-rasters.md. Written as whole numbers
in Web Mercator, so the map draws a province-wide picture without bending it.
"""

import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds

# West, south, east, north: the province with a margin.
BC = (-139.5, 48.0, -113.5, 60.3)
NODATA = 0
# name, cell (Web Mercator m; about 0.59 of it on the ground at 54 N), size of one step, value of cell 0
GRIDS = [("bc-magnetic", 1500, 1.0, -5000.0), ("bc-gravity", 4000, 0.01, -400.0)]


def cut(source: str, folder: Path, name: str, cell: int, scale: float, offset: float) -> None:
    west, south, east, north = transform_bounds("EPSG:4326", "EPSG:3857", *BC)
    width, height = int((east - west) // cell), int((north - south) // cell)
    transform = from_origin(west, north, cell, cell)
    values = np.full((height, width), np.nan, dtype="float32")
    with rasterio.open(source) as grid:
        reproject(
            rasterio.band(grid, 1),
            values,
            src_nodata=grid.nodata,
            dst_transform=transform,
            dst_crs="EPSG:3857",
            dst_nodata=np.nan,
            resampling=Resampling.bilinear,
        )
    known = np.isfinite(values)
    steps = np.round((values[known] - offset) / scale)
    if steps.min() < 1 or steps.max() > 65535:
        raise SystemExit(f"{name}: {values[known].min()} to {values[known].max()} does not fit in 16 bits")
    cells = np.full(values.shape, NODATA, dtype="uint16")
    cells[known] = steps
    path = folder / f"{name}.tif"
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        width=width,
        height=height,
        count=1,
        dtype="uint16",
        crs="EPSG:3857",
        transform=transform,
        nodata=NODATA,
        compress="deflate",
        predictor=2,
        zlevel=9,
        tiled=True,
        blockxsize=256,
        blockysize=256,
    ) as out:
        out.write(cells, 1)
    print(path, f"{width} x {height}", f"{path.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    magnetic, gravity, folder = sys.argv[1:]
    for source, grid in zip((magnetic, gravity), GRIDS):
        cut(source, Path(folder), *grid)
