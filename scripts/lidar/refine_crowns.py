"""Propose child crowns within existing PGMaps 1 m watershed regions.

Keep the source grid, official-style treetop list and 20 m products immutable.
A proposal only changes ownership within its parent and keeps every parent apex.
"""

import argparse
import csv
from pathlib import Path

import numpy as np
import rasterio
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.segmentation import watershed

PRESETS = {
    "conservative": (3.5, 0.4),
    "balanced": (3.0, 0.0),
}
BASE = "faib-watershed"
MIN_AREA = 35
MIN_CHILD = 6
SIGMA = 0.45
COMPACTNESS = 0.2


def load_sheet(sheet):
    with rasterio.open(sheet / (BASE + ".tif")) as src:
        labels = src.read(1)
        transform = src.transform
        if (
            src.crs.to_epsg() != 3153
            or transform.a != 1
            or transform.e != -1
            or transform.b
            or transform.d
            or src.nodata != -1
        ):
            raise ValueError("Expected a north-up BC Albers metre grid")
    with rasterio.open(sheet / "bem_chm.tif") as src:
        if (
            src.crs.to_epsg() != 3153
            or src.transform != transform
            or src.shape != labels.shape
        ):
            raise ValueError("Canopy and crown grids differ")
        z = src.read(2, masked=True).filled(0)
    table = np.loadtxt(sheet / (BASE + ".csv"), skiprows=1, delimiter=",", ndmin=2)
    check_grid(labels, table, transform)
    return labels, z, table, transform


def check_grid(labels, table, transform):
    ids, counts = np.unique(labels[labels > 0], return_counts=True)
    if not np.array_equal(ids, table[:, 0]) or not np.array_equal(counts, table[:, 4]):
        raise ValueError("Crown areas and IDs must match the inventory")
    owned = table[table[:, 5] == 1]
    if len(owned):
        r, c = rasterio.transform.rowcol(transform, owned[:, 1], owned[:, 2])
        if (
            np.any(r < 0)
            or np.any(c < 0)
            or np.any(r >= labels.shape[0])
            or np.any(c >= labels.shape[1])
            or not np.array_equal(labels[r, c], owned[:, 0])
        ):
            raise ValueError("Apex does not lie in its own region")


def proposals(labels, z, table, transform, preset):
    separation, margin = PRESETS[preset]
    # Only a large, sheet-owned parent can receive a second peak.
    r, c = rasterio.transform.rowcol(transform, *table[:, 1:3].T)
    n = int(labels.max(initial=0)) + 1
    eligible = np.zeros(n, bool)
    xy = np.zeros((n, 2), int)
    pick = (table[:, 5] == 1) & (table[:, 4] >= MIN_AREA)
    ids = table[pick, 0].astype(int)
    eligible[ids] = True
    xy[ids] = np.c_[r[pick], c[pick]]
    surface = ndi.gaussian_filter(z, SIGMA)
    peaks = (
        (surface == ndi.maximum_filter(surface, 3))
        & (z >= 8)
        & eligible[np.maximum(labels, 0)]
    )
    if margin:
        # Five reconstruction steps measure local saddle depth, not global prominence.
        lowered = surface - margin
        for _ in range(5):
            np.minimum(ndi.maximum_filter(lowered, 3), surface, out=lowered)
        peaks &= surface - lowered >= margin - 1e-4
    peaks[[0, -1], :] = False
    peaks[:, [0, -1]] = False
    dr, dc = np.where(peaks)
    # Require neighbouring cells high enough to support this local maximum.
    support = sum(
        (z[dr + i, dc + j] >= z[dr, dc] - 1.5).astype("i4")
        for i in (-1, 0, 1)
        for j in (-1, 0, 1)
    )
    keep = (support >= 4) & (cKDTree(np.c_[r, c]).query(np.c_[dr, dc])[0] >= separation)
    dr, dc = dr[keep], dc[keep]
    tags = labels[dr, dc]
    order = np.lexsort((dc, dr, -surface[dr, dc], tags))
    selected = {}
    for j in order:
        key = tags[j]
        if all(
            (dr[j] - u) ** 2 + (dc[j] - v) ** 2 >= separation**2
            for u, v in selected.get(key, ())
        ):
            selected.setdefault(key, []).append((dr[j], dc[j]))
    return surface, xy, selected


def refine(labels, z, table, transform, preset):
    out = labels.copy()
    added = []
    if not len(table):
        return out, np.empty((0, 6))
    surface, xy, selected = proposals(labels, z, table, transform, preset)
    boxes = ndi.find_objects(labels)
    first = int(labels.max()) + 1
    for key, locations in selected.items():
        sl = boxes[key - 1]
        mask = labels[sl] == key
        pos = np.array([tuple(xy[key])] + locations) - [sl[0].start, sl[1].start]
        markers = np.zeros(mask.shape, "i4")
        markers[tuple(pos.T)] = np.arange(1, len(pos) + 1)
        w = watershed(-surface[sl], markers, mask=mask, compactness=COMPACTNESS)
        # Reject the whole proposal if any child is a sliver, or the original
        # region is fragmented by the edge of this sheet.
        areas = np.bincount(w.ravel(), minlength=len(pos) + 1)
        if (areas[1:] < MIN_CHILD).any() or np.any(mask & (w == 0)):
            continue
        for j, (u, v) in enumerate(locations, 2):
            new_id = first + len(added)
            out[sl][w == j] = new_id
            added.append([new_id, key, u, v, z[u, v], areas[j]])
    return out, np.asarray(added, dtype=float).reshape((-1, 6))


def inventory(grid, table, added, transform):
    # Local IDs of all pre-existing treetops remain valid.
    result = np.column_stack([table, table[:, 0]])
    if len(added):
        x, y = rasterio.transform.xy(transform, *added[:, 2:4].astype(int).T)
        extra = np.column_stack(
            [
                added[:, 0],
                x,
                y,
                np.round(added[:, 4], 2),
                added[:, 5],
                np.ones(len(added)),
                added[:, 1],
            ]
        )
        result = np.vstack([result, extra])
    result[:, 4] = np.bincount(grid[grid > 0])[result[:, 0].astype(int)]
    check_grid(grid, result, transform)
    return result


def write_sheet(folder, preset, grid, table, tr):
    folder.mkdir(exist_ok=True, parents=True)
    name = "pg-" + preset
    with rasterio.open(
        folder / (name + ".tif"),
        "w",
        driver="GTiff",
        count=1,
        height=len(grid),
        width=grid.shape[1],
        transform=tr,
        crs="EPSG:3153",
        dtype="int32",
        nodata=-1,
        compress="deflate",
        tiled=True,
        blockxsize=256,
        blockysize=256,
        predictor=1,
        zlevel=6,
    ) as ds:
        ds.write(grid, 1)
    with (folder / (name + ".csv")).open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "local_id",
                "easting_3153",
                "northing_3153",
                "height_m",
                "area_in_sheet_m2",
                "apex_in_sheet",
                "parent_id",
            ]
        )
        for label, x, y, h, area, owned, parent in table:
            writer.writerow([int(label), x, y, h, int(area), int(owned), int(parent)])


def run(sheet, output, preset):
    labels, z, table, tr = load_sheet(sheet)
    for name in PRESETS if preset == "both" else [preset]:
        grid, children = refine(labels, z, table, tr, name)
        changed = inventory(grid, table, children, tr)
        write_sheet(output / sheet.name, name, grid, changed, tr)
        print(sheet.name, name, len(children), "additional peaks", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sheet", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--preset", choices=[*PRESETS, "both"], default="both")
    run(**vars(parser.parse_args()))
