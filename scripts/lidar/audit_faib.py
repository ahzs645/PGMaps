#!/usr/bin/env python3
"""Screen the pinned BC tile against selected FAIB v4 criteria and compare
height methods on the existing one-hectare GeoLibre plot. No products are edited.
"""

import argparse
import hashlib
import json
from pathlib import Path

import laspy
import numpy as np
import rasterio
import shapefile
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.transform import rowcol
from rasterio.warp import transform_geom
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import distance_transform_edt

from process import ANALYSIS_FIELDS, SOURCE_SHA

TILE = "093G086444"
FILENAME = "bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz"
PLOT = (512700, 5971550, 512800, 5971650)  # EPSG:3157, geolibre_tools.py
BUFFER = 20


def sheet_mask(index, grid):
    """Use the actual mapsheet, including empty cells inside its boundary."""
    with shapefile.Reader(str(index)) as reader:
        sheet = next(
            (r for r in reader.iterRecords()
             if r.map_tile == TILE and r.file == FILENAME),
            None,
        )
        if sheet is None:
            raise ValueError(f"FAIB index has no matching acquisition for {TILE}")
        geometry = transform_geom(3153, grid.crs, reader.shape(sheet.oid).__geo_interface__)
        mask = geometry_mask([geometry], grid.shape, grid.transform, invert=True)
        return mask, {
            field: sheet[field]
            for field in ("map_tile", "file", "status", "objstore")
        }


def density(counts, mask, minimum):
    values = counts.reshape(mask.shape)[mask]
    if not values.size:
        raise ValueError("Mapsheet and height grid do not intersect")
    return {
        "cells": int(values.size),
        "mean_last_returns_per_m2": round(float(values.mean()), 3),
        "zero_cells": int((values == 0).sum()),
        "threshold_per_m2": minimum,
        "below_threshold_percent": round(float((values < minimum).mean() * 100), 3),
    }


def steep_buffer(slope):
    """Cell-centre approximation of the ITD steep terrain exclusion."""
    steep = np.isfinite(slope) & (slope > 70)
    return distance_transform_edt(~steep) <= 4 if steep.any() else steep


def review_slopes(analysis, grid):
    with rasterio.open(analysis / "slope.tif") as src:
        if (src.transform, src.shape, src.crs) != (grid.transform, grid.shape, grid.crs):
            raise ValueError("Slope and height grids differ")
        slope = src.read(1, masked=True).filled(np.nan)
    trees = json.loads((analysis / "tree-candidates.geojson").read_text())["features"]
    lonlat = np.array([tree["geometry"]["coordinates"] for tree in trees])
    to_grid = Transformer.from_crs(4326, grid.crs, always_xy=True)
    rows, cols = rowcol(grid.transform, *to_grid.transform(*lonlat.T))
    flagged = steep_buffer(slope)[rows, cols]
    return {
        "cells_over_70_degrees": int((slope > 70).sum()),
        "candidate_ids_within_4m": [
            tree["properties"]["id"] for tree, flag in zip(trees, flagged) if flag
        ],
    }


def point_normalized_chm(points, bounds):
    """Interpolate class 2 at class 1 XY before taking 1 m maxima. Ground-only
    cells stay missing here so the comparison uses cells with a class 1 return.
    """
    west, south, east, north = bounds
    ground = points[:, 3] == 2
    # Average coincident ground elevations before triangulation.
    xy, ids, counts = np.unique(
        points[ground, :2], axis=0, return_inverse=True, return_counts=True
    )
    z = np.bincount(ids, weights=points[ground, 2]) / counts
    terrain = LinearNDInterpolator(xy, z)
    x, y, z = points[points[:, 3] == 1, :3].T
    cols = np.floor(x - west).astype(int)
    rows = np.floor(north - y).astype(int)
    output = np.full((north - south, east - west), np.nan)
    core = (cols >= 0) & (rows >= 0) & (cols < output.shape[1]) & (rows < output.shape[0])
    h = z[core] - terrain(x[core], y[core])
    # Leave points outside the ground hull unsupported. Inspect extremes before
    # choosing a height cutoff, as in the first FAIB QC pass.
    np.fmax.at(output, (rows[core], cols[core]), np.maximum(h, 0))
    return output


def compare_heights(current, pilot):
    both = np.isfinite(current) & np.isfinite(pilot)
    if not both.any():
        raise ValueError("Height grids have no shared observations")
    change = pilot[both] - current[both]
    return {
        "current_cells": int(np.isfinite(current).sum()),
        "pilot_cells": int(np.isfinite(pilot).sum()),
        "common_cells": int(both.sum()),
        "mean_pilot_minus_current_m": float(change.mean()),
        "median_absolute_difference_m": float(np.median(np.abs(change))),
        "p95_absolute_difference_m": float(np.percentile(np.abs(change), 95)),
        "absolute_difference_over_0_5m_cells": int((np.abs(change) > 0.5).sum()),
        "pilot_max_m": float(np.nanmax(pilot)),
    }


def audit(source, analysis, index):
    summary = json.loads((analysis / "summary.json").read_text())
    with source.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != SOURCE_SHA or summary["source_sha256"] != digest:
        raise ValueError("Expected the original BC tile and its analysis")
    with rasterio.open(analysis / "height-1m.tif") as grid:
        if (
            grid.crs.to_epsg() != 3157
            or grid.res != (1, 1)
            or list(grid.bounds) != summary["bounds_utm"]
        ):
            raise ValueError("Expected the native EPSG:3157 height grid")
        mask, sheet = sheet_mask(index, grid)
        slopes = review_slopes(analysis, grid)
        transform = grid.transform
        current = grid.read(1, window=grid.window(*PLOT), masked=True).filled(np.nan)
    last_all = np.zeros(mask.size, dtype=np.int64)
    last_screened = np.zeros_like(last_all)
    scan_max = over_limit = 0
    source_ids = set()
    chunks = []
    west, south, east, north = PLOT
    fields = ANALYSIS_FIELDS.decompress_scan_angle().decompress_point_source_id()
    with laspy.open(source, decompression_selection=fields) as reader:
        header = reader.header
        for p in reader.chunk_iterator(2_000_000):
            # LAS 1.4 format 6 stores scan angle in units of 0.006 degrees.
            angles = np.abs(p.scan_angle.astype(np.int32))
            scan_max = max(scan_max, int(angles.max()))
            over_limit += int((angles > 5000).sum())
            source_ids.update(np.unique(p.point_source_id).tolist())
            x, y = np.asarray(p.x), np.asarray(p.y)
            c = np.asarray(p.classification)
            usable = ~np.asarray(p.withheld, dtype=bool) & (c != 7) & (c != 18)
            last = usable & (p.return_number == p.number_of_returns)
            # Match process.py's 1 m cell ownership, including outer boundaries.
            cols = np.clip((x[last] - transform.c).astype(int), 0, mask.shape[1] - 1)
            rows = np.clip((transform.f - y[last]).astype(int), 0, mask.shape[0] - 1)
            cells = rows * mask.shape[1] + cols
            excluded = (c[last] == 12) | np.asarray(p.overlap, dtype=bool)[last]
            last_all += np.bincount(cells, minlength=mask.size)
            last_screened += np.bincount(cells[~excluded], minlength=mask.size)
            roi = (
                usable & ((c == 1) | (c == 2))
                & (x >= west - BUFFER) & (x < east + BUFFER)
                & (y > south - BUFFER) & (y <= north + BUFFER)
            )
            if roi.any():
                chunks.append(np.column_stack((x[roi], y[roi], p.z[roi], c[roi])))
    pilot = point_normalized_chm(np.concatenate(chunks), PLOT)
    return {
        "scope": "Diagnostic only. Class 12 indicates high scan angles in this survey. Sidelap is unresolved.",
        "source_sha256": digest,
        "index_record": sheet,
        "las_version": str(header.version),
        "point_format": header.point_format.id,
        "global_encoding": header.global_encoding.value,
        "point_source_id_count": len(source_ids),
        "max_abs_scan_angle_deg": scan_max * 0.006,
        "returns_over_30_degrees": over_limit,
        "including_overlap": density(last_all, mask, 13.2),
        "excluding_class_12_and_overlap_flag": density(last_screened, mask, 8),
        "slope_review": slopes,
        "point_normalization_pilot": {
            "bounds_epsg3157": PLOT,
            "buffer_m": BUFFER,
            **compare_heights(current, pilot),
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--analysis", type=Path, required=True, help="Published run.py output")
    parser.add_argument("--index", type=Path, required=True, help="FAIB index ZIP")
    args = parser.parse_args()
    print(json.dumps(audit(args.source, args.analysis, args.index), indent=2, allow_nan=False))
