"""Experimental PGMaps 2D crown delineation on a one-metre canopy surface."""

import csv

import numpy as np
import rasterio
from scipy import ndimage as ndi
from skimage.segmentation import watershed
from shapely import contains_xy

METHODS = ("pg-raw", "pg-mean", "pg-wide", "faib-watershed")


def raster_method(z, mode):
    if mode not in ("raw", "mean", "wide"):
        raise ValueError("Unsupported peak window")
    ok = np.isfinite(z)
    surface = np.where(ok, z, 0.0)
    if mode == "raw":
        smooth = surface
    else:
        smooth = ndi.uniform_filter(surface, 3)
    k = 5 if mode == "wide" else 3
    peak = (smooth == ndi.maximum_filter(smooth, k)) & (surface >= 5)
    markers, n = ndi.label(peak)
    # Deterministic single winner for each plateau.
    idx = np.flatnonzero(peak)
    if len(idx) != n:
        _, first = np.unique(markers.ravel()[idx], return_index=True)
        idx = idx[first]
    r, c = np.unravel_index(idx, z.shape)
    if n == 0:
        return r, c, markers
    return r, c, watershed(-surface, markers, mask=surface >= 2)


def inventory(method, chm, rows, cols, left, top, polygon, folder, crop):
    """Segment with adjacent-sheet context and retain local apex ownership."""
    if method not in METHODS:
        raise ValueError("Unknown watershed method")
    if method == "faib-watershed":
        markers = np.zeros(chm.shape, np.int32)
        markers[rows, cols] = np.arange(1, len(rows) + 1)
        labels = watershed(-chm, markers, mask=chm >= 2)
    else:
        rows, cols, labels = raster_method(chm, method[3:])
    x, y = left + cols + 0.5, top - rows - 0.5
    owned = contains_xy(polygon, x, y)
    labels = labels.astype("f4")
    labels[~np.isfinite(chm)] = np.nan
    clipped, tr = crop(labels[None, :, :], 1, left, top, polygon)
    grid = np.where(np.isfinite(clipped[0]), clipped[0], -1).astype("i4")
    # Only report the part visible on this sheet. Neighbour-owned segments
    # retain a label for display but must not be counted again in rollups.
    area = np.bincount(grid[grid > 0], minlength=len(x) + 1)
    with (folder / (method + ".csv")).open("w", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(
            [
                "local_id",
                "easting_3153",
                "northing_3153",
                "height_m",
                "area_in_sheet_m2",
                "apex_in_sheet",
            ]
        )
        for label in np.flatnonzero(area):
            i = label - 1
            writer.writerow(
                [
                    label,
                    x[i],
                    y[i],
                    round(float(chm[rows[i], cols[i]]), 2),
                    area[label],
                    int(owned[i]),
                ]
            )
    with rasterio.open(
        folder / (method + ".tif"),
        "w",
        driver="GTiff",
        count=1,
        dtype="int32",
        transform=tr,
        width=grid.shape[1],
        height=grid.shape[0],
        crs="EPSG:3153",
        compress="deflate",
        tiled=True,
        blockxsize=256,
        blockysize=256,
        predictor=1,
        zlevel=6,
        nodata=-1,
    ) as out:
        out.write(grid, 1)
        out.update_tags(
            status="Experimental PGMaps crown IDs, 0 is unassigned", method=method
        )
        out.set_band_description(1, "crown_id")
    return int(owned.sum())
