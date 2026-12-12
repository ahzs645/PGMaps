"""Assess individual 3D canopy clouds within a regional or native inventory."""

import argparse
import csv
import json
from pathlib import Path
from collections import Counter, defaultdict

import laspy
import numpy as np
from pyproj import Transformer
import rasterio
import shapely
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

from faib_sources import sha, PANEL
from process import ANALYSIS_FIELDS, SOURCE_SHA
from tree_structure import assess
from refine_crowns import PRESETS

APP = Path(__file__).resolve().parents[2] / "src/pages/dev-lidar"


def roof_hits(lon, lat, products):
    patches = json.loads((products / "building-candidates.geojson").read_bytes())
    polys = [shapely.geometry.shape(f["geometry"]) for f in patches["features"]]
    return shapely.intersects_xy(shapely.union_all(polys), lon, lat)


def group_points(groups, grid, x, y, h, r, c):
    ok = (r >= 0) & (r < grid.shape[0]) & (c >= 0) & (c < grid.shape[1])
    rows = np.flatnonzero(ok)
    ids = grid[r[rows], c[rows]]
    selected = np.flatnonzero(ids > 0)
    if not len(selected):
        return
    order = selected[ids[selected].argsort(kind="stable")]
    labels = ids[order]
    idx = rows[order]
    p = np.column_stack([x[idx], y[idx], h[idx]]).astype("i4")
    cuts = np.r_[0, np.flatnonzero(np.diff(labels)) + 1, len(labels)]
    for lo, hi in zip(cuts, cuts[1:]):
        groups[int(labels[lo])].append(p[lo:hi])


def regional(sheet, cache, method):
    meta = json.loads((cache / "complete.json").read_text())
    if sheet.name not in meta["sources"]:
        raise ValueError("Wrong source region")
    with rasterio.open(sheet / (method + ".tif")) as ds:
        if ds.crs.to_epsg() != 3153 or ds.res != (1, 1):
            raise ValueError("Expected regional metre grid")
        labels = ds.read(1)
        l, b, r, t = map(int, ds.bounds)
    table = np.loadtxt(sheet / (method + ".csv"), skiprows=1, delimiter=",", ndmin=2)
    ids = table[:, 0].astype(int)
    edge = ndi.binary_dilation(
        labels < 0, structure=np.ones((3, 3), bool), border_value=1
    )
    boundary = np.unique(labels[edge])
    kept = table[:, 5] == 1
    labels[~np.isin(labels, ids[kept])] = 0
    if not np.array_equal(np.unique(labels[labels > 0]), ids[kept]):
        raise ValueError("Grid and inventory differ")
    groups = defaultdict(list)
    for key, n in meta["panels"].items():
        i, j = map(int, key.split("_"))
        x0, y0 = i * PANEL, j * PANEL
        if x0 >= r or y0 >= t or x0 + PANEL <= l or y0 + PANEL <= b or not n:
            continue
        points = np.load(cache / (key + ".npy"), mmap_mode="r")
        if len(points) != n:
            raise ValueError("Incomplete return panel")
        x = points[:, 0].astype("i4") + 100 * x0
        y = points[:, 1].astype("i4") + 100 * y0
        # The regional lattice indexes cells by their SW corner.
        group_points(groups, labels, x, y, points[:, 2], t - 1 - y // 100, x // 100 - l)
    return table[kept], np.isin(ids[kept], boundary), groups


def native(products, source):
    data = json.loads((APP / "treeIsolation.generated.json").read_bytes())
    if sha(source) != data["source_sha256"] or data["source_sha256"] != SOURCE_SHA:
        raise ValueError("Unexpected native source")
    for f, digest in data["input_sha256"].items():
        if sha(products / f) != digest:
            raise ValueError("Unexpected native input " + f)
    props = [f["properties"] for f in data["crowns"]["features"]]
    table = np.array(
        [
            [
                int(p["id"].split("-")[-1]),
                *p["centre_utm"],
                p["height_m"],
                p["crown_area_m2"],
            ]
            for p in props
        ]
    )
    with rasterio.open(products / "dtm-1m.tif") as ds:
        ground = ds.read(1, masked=True).filled(np.nan)
        l, _, _, t = map(int, ds.bounds)
    labels = np.zeros(ground.shape, dtype="i4")
    for entry, p in zip(table, props, strict=True):
        for row, col, length in p["runs"]:
            labels[row, col : col + length] = int(entry[0])
    groups = defaultdict(list)
    with laspy.open(source, decompression_selection=ANALYSIS_FIELDS) as f:
        for points in f.chunk_iterator(2_000_000):
            good = (
                ~np.isin(np.asarray(points.classification), [2, 7, 12, 18])
                & ~np.asarray(points.withheld, bool)
                & ~np.asarray(points.overlap, bool)
            )
            x = np.rint(np.asarray(points.x)[good] * 100).astype("i4")
            y = np.rint(np.asarray(points.y)[good] * 100).astype("i4")
            z = np.asarray(points.z)[good]
            col = x // 100 - l
            row = (100 * t - y) // 100
            idx = np.flatnonzero(
                (col >= 0)
                & (row >= 0)
                & (col < ground.shape[1])
                & (row < ground.shape[0])
            )
            height = z[idx] - ground[row[idx], col[idx]]
            ok = (height >= 2) & (height <= 80)
            i = idx[ok]
            group_points(
                groups, labels, x[i], y[i], np.rint(height[ok] * 100), row[i], col[i]
            )
    return table, np.array([p["edge"] for p in props]), groups


def run(products, output, source=None, sheet=None, cache=None, method="faib-watershed"):
    if source:
        name = "093G086444"
        method = "native"
        epsg = 3157
        table, edge, groups = native(products, source)
    else:
        name = sheet.name
        epsg = 3153
        table, edge, groups = regional(sheet, cache, method)
    print(
        "Loaded",
        name,
        method,
        len(table),
        sum(len(b) for parts in groups.values() for b in parts),
        flush=True,
    )
    lon, lat = Transformer.from_crs(epsg, 4326, always_xy=True).transform(
        table[:, 1], table[:, 2]
    )
    roof = (
        roof_hits(lon, lat, products) if name == "093G086444" else [None] * len(table)
    )
    distances, index = cKDTree(table[:, 1:3]).query(table[:, 1:3], k=2)
    counts = Counter()
    output.mkdir(parents=True, exist_ok=True)
    dest = output / (name + "-" + method + ".csv")
    tmp = dest.with_suffix(".part")
    with tmp.open("w", newline="") as f:
        for i, (label, x, y, height, area) in enumerate(table[:, :5]):
            label = int(label)
            parts = groups.pop(label, [])
            xyz = np.concatenate(parts) / 100 if parts else np.empty((0, 3))
            xyz[:, :2] -= [x, y]
            near = int(index[i, 1]) if len(table) > 1 else None
            result = assess(
                xyz,
                height,
                edge[i],
                distances[i, 1] if near is not None else None,
                roof[i],
            )
            counts[result["status"]] += 1
            row = dict(
                sheet=name,
                method=method,
                local_id=label,
                epsg=epsg,
                easting=x,
                northing=y,
                lon=round(lon[i], 8),
                lat=round(lat[i], 8),
                inventory_height_m=height,
                footprint_m2=int(area),
                edge=int(edge[i]),
                roof_screened=int(roof[i] is not None),
                nearest_id=int(table[near, 0]) if near is not None else None,
                **result,
            )
            if table.shape[1] == 7:
                row["parent_id"] = int(table[i, 6])
            if i == 0:
                writer = csv.DictWriter(f, fieldnames=list(row))
                writer.writeheader()
            writer.writerow(row)
    if groups:
        raise ValueError("Unknown label in point results")
    tmp.replace(dest)
    print(name, method, counts, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--products", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--source", type=Path)
    mode.add_argument("--sheet", type=Path)
    p.add_argument("--cache", type=Path)
    p.add_argument(
        "--method",
        choices=[
            "pg-raw",
            "pg-mean",
            "pg-wide",
            "faib-watershed",
            *("pg-" + k for k in PRESETS),
        ],
        default="faib-watershed",
    )
    args = p.parse_args()
    if args.sheet and not args.cache:
        p.error("A regional sheet needs its normalized point cache")
    run(**vars(args))
