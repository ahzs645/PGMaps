"""Shared by the engine scripts: put an engine's own rasters on one grid and write them.

Every engine product is written on the same grid (origin x0, y1, aligned to whole metres like
lidR's) so `compare_engines.py` compares cell for cell. An engine that chose another origin is
resampled by nearest neighbour, and its own transform is recorded so the comparison says so.
"""

from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject


def aligned(path: Path, res: float, x0, y0, x1, y1, origins: dict):
    w, h = int(round((x1 - x0) / res)), int(round((y1 - y0) / res))
    data = np.full((h, w), np.nan, np.float32)
    with rasterio.open(path) as src:
        origins[path.stem] = [src.transform.c, src.transform.f, src.transform.a]
        band = src.read(1).astype(np.float32)
        if src.nodata is not None and not np.isnan(src.nodata):
            band[band == src.nodata] = np.nan
        reproject(band, data, src_transform=src.transform, src_crs=src.crs, dst_transform=from_origin(x0, y1, res, res),
                  dst_crs=src.crs, resampling=Resampling.nearest, src_nodata=np.nan, dst_nodata=np.nan)
        crs = src.crs
    return np.clip(data, 0, None), crs


def finish(work: Path, out: Path, prefix: str, bounds, products: dict, pitfree: list[str] | None = None) -> dict:
    """products: name -> resolution. pitfree: the layer files' stems, maximum written as pitfree_050."""
    origins = {}
    written = {}
    crs = None
    for name, res in products.items():
        data, crs = aligned(work / f"{name}.tif", res, *bounds, origins)
        written[name] = (data, res)
    if pitfree:
        written["pitfree_050"] = (np.fmax.reduce([aligned(work / f"{s}.tif", 0.5, *bounds, origins)[0] for s in pitfree]), 0.5)
    x0, _, _, y1 = bounds
    for name, (data, res) in written.items():
        with rasterio.open(out / f"{prefix}_{name}.tif", "w", driver="GTiff", width=data.shape[1], height=data.shape[0],
                           count=1, dtype="float32", crs=crs, transform=from_origin(x0, y1, res, res), nodata=np.nan,
                           compress="deflate", predictor=3, tiled=True) as dst:
            dst.write(data, 1)
    return origins
