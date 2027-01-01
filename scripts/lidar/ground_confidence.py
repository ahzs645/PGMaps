"""Classify ground support on the original survey grid and package a categorical preview."""

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

# 0 is outside the observed footprint and is the only no-data value.
CLASSES = (("Measured", "#16887f"), ("Interpolated", "#efb34c"), ("Missing", "#b23770"))


def ground_classes(distance, terrain):
    """Zero distance means a ground return in the cell, not a zero elevation."""
    if distance.shape != terrain.shape or distance.ndim != 2:
        raise ValueError("Ground grids must have matching dimensions")
    observed = np.isfinite(distance) & (distance >= 0)
    present = observed & np.isfinite(terrain)
    labels = np.zeros(distance.shape, dtype="uint8")
    labels[present & (distance == 0)] = 1
    labels[present & (distance > 0)] = 2
    labels[observed & ~present] = 3
    return labels


def publish_ground_confidence(out, summary):
    """Publish ground classes and return the support preview inputs from the same source cells."""
    with (
        rasterio.open(out / "dtm-1m.tif") as dtm,
        rasterio.open(out / "ground-support-distance.tif") as support,
    ):
        if (
            not dtm.crs
            or dtm.crs != support.crs
            or dtm.transform != support.transform
            or dtm.shape != support.shape
        ):
            raise ValueError("Terrain and ground distance must be on the same grid")
        distance = support.read(1, masked=True).astype("float32").filled(np.nan)
        classes = ground_classes(
            distance, dtm.read(1, masked=True).astype("float32").filled(np.nan)
        )
        transform, crs = dtm.transform, dtm.crs

    counts = np.bincount(classes.ravel(), minlength=4)
    for key, n in (
        ("ground_observed_cells", counts[1]),
        ("ground_interpolated_cells", counts[2]),
    ):
        if key in summary and summary[key] != int(n):
            raise ValueError(f"Ground grids disagree with {key}")
        summary[key] = int(n)
    summary["observed_cells"] = int(counts[1:].sum())
    summary["ground_missing_cells"] = int(counts[3])
    if not summary["observed_cells"]:
        raise ValueError("No ground support distances in the observed footprint")

    rgba = np.array(
        [[0, 0, 0, 0]] + [[*bytes.fromhex(color[1:]), 255] for _, color in CLASSES],
        dtype="uint8",
    )
    with rasterio.open(
        out / "ground-confidence.tif",
        "w",
        driver="GTiff",
        width=classes.shape[1],
        height=classes.shape[0],
        count=1,
        crs=crs,
        transform=transform,
        dtype="uint8",
        nodata=0,
        compress="deflate",
        tiled=True,
    ) as dst:
        dst.write(classes, 1)
        dst.write_colormap(1, dict(enumerate(map(tuple, rgba.tolist()))))
        dst.set_band_description(1, "Ground support")
        dst.update_tags(
            1, **{f"class_{i}": name for i, (name, _) in enumerate(CLASSES, 1)}
        )

    grid = summary["sample_grid"]
    width, height = grid["width"], grid["height"]
    preview = np.zeros((height, width), dtype="uint8")
    reproject(
        classes,
        preview,
        src_transform=transform,
        src_crs=crs,
        dst_transform=from_bounds(*grid["bounds_mercator"], width, height),
        dst_crs="EPSG:3857",
        resampling=Resampling.nearest,
    )
    Image.fromarray(rgba[preview]).save(out / "confidence.png")
    summary["rasters"]["confidence"] = {
        "file": "confidence.png",
        "title": "Terrain confidence",
        "min": 1,
        "max": 3,
        "unit": "ground support",
        "colors": [color for _, color in CLASSES],
    }
    summary["downloads"].append(
        {
            "file": "ground-confidence.tif",
            "label": "Terrain confidence · classes 1–3 · GeoTIFF",
        }
    )
    # A cell can have a distance even when interpolation could not reach it.
    # Mask only the outside and cover the longest distance on the legend.
    distance[classes == 0] = np.nan
    return distance, max(1, int(np.ceil(np.nanmax(distance))))
