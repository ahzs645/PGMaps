"""Compare experimental mapsheets with pinned provincial archives."""

import argparse
import csv
import io
import json
from pathlib import Path
import zipfile

import numpy as np
import rasterio
from rasterio.windows import from_bounds
import shapefile
from shapely.geometry import shape
from rasterio.features import geometry_mask

from faib_sources import sha, BUFFER, SOUTH, region
from faib_metrics import NAMES
from faib_products import write_grid

REFS = {
    SOUTH: "8975c34cf7da836a0e6e6a44953ad77b4c0775312ced8511d2593000b66e22a8",
    "093B096444": "c1b86561e233ef62bbc737bb5581abd17a0926f3c5f00df85f4ed3305566ed8e",
    "093B096443": "6cbb206f93828286510c9756f2ef904b6a2f89246bf69d9b59cbbf4c91775f39",
}


def compare(local, official):
    """Bias is always PGMaps minus FAIB. Report mask errors separately."""
    if local.shape != official.shape:
        raise ValueError("Extent mismatch")
    a = np.isfinite(local)
    b = np.isfinite(official)
    both = a & b
    result = dict(
        shared=int(both.sum()),
        only_pg=int((a & ~b).sum()),
        only_faib=int((b & ~a).sum()),
    )
    if both.any():
        delta = local[both].astype(float) - official[both]
        err = np.abs(delta)
        result.update(
            bias=float(delta.mean()),
            mean_abs=float(err.mean()),
            median_abs=float(np.median(err)),
            p95_abs=float(np.percentile(err, 95)),
            max_abs=float(err.max()),
        )
    return result


def aligned(path, reference, alternatives=False):
    with rasterio.open(path) as src:
        if (
            src.crs != reference.crs
            or src.crs.to_epsg() != 3153
            or src.res != reference.res
        ):
            raise ValueError("CRS or resolution mismatch")
        if src.count != (4 if alternatives else reference.count):
            raise ValueError("Band count mismatch")
        if set(src.dtypes) != {"float32"} or src.compression.name != "deflate":
            raise ValueError("Expected lossless float32")
        if not alternatives and src.descriptions != reference.descriptions:
            raise ValueError("Band order mismatch")
        w = from_bounds(*reference.bounds, transform=src.transform)
        if w != w.round_offsets().round_lengths():
            raise ValueError("Pixel lattice mismatch")
        data = src.read(
            window=w, boundless=True, masked=True, fill_value=np.nan
        ).filled(np.nan)
        extra = np.isfinite(src.read()).sum(axis=(1, 2)) - np.isfinite(data).sum(
            axis=(1, 2)
        )
        return data, extra


def reference(z, pattern):
    (name,) = [n for n in z.namelist() if pattern in n and n.endswith(".tif")]
    return rasterio.MemoryFile(z.read(name))


def points(path):
    with shapefile.Reader(str(path)) as reader:
        xy = np.array([s.points[0] for s in reader.iterShapes()])
        if len(xy) != len(np.unique(xy, axis=0)):
            raise ValueError("Repeated treetop")
        return {tuple(p): r.CHM for p, r in zip(xy, reader.iterRecords())}


def outliers(dest, transform, local, official):
    """Write the locations of large differences and missing cells for GIS review."""
    with dest.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            ["layer", "easting_3153", "northing_3153", "pg_m", "faib_m", "delta_m"]
        )
        for layer, a, b in zip(("BEM", "CHM"), local, official):
            delta = a.astype(float) - b
            i, j = np.where((np.isfinite(a) != np.isfinite(b)) | (np.abs(delta) > 0.5))
            for idx in np.argsort(-np.abs(delta[i, j]), kind="stable"):
                row, col = i[idx], j[idx]
                x, y = transform * (col + 0.5, row + 0.5)
                writer.writerow(
                    [layer, x, y]
                    + [
                        round(float(v[row, col]), 6) if np.isfinite(v[row, col]) else ""
                        for v in (a, b, delta)
                    ]
                )


def validate(key, src, products, stage):
    if sha(src) != REFS[key]:
        raise ValueError("Unexpected reference archive")
    folder = products / key
    result = {"sheet": key, "reference_sha256": REFS[key]}
    with zipfile.ZipFile(src) as z:
        (csv_path,) = [n for n in z.namelist() if n.endswith(".csv")]
        names = [
            row["bandname"]
            for row in csv.DictReader(io.StringIO(z.read(csv_path).decode("utf-8-sig")))
        ]
        if names != NAMES:
            raise ValueError("Provincial band list differs")
        with reference(z, "_bem_chm_") as mem, mem.open() as ref:
            data, extra = aligned(folder / "bem_chm.tif", ref)
            official = ref.read(masked=True).filled(np.nan)
            outliers(folder / "review_cells.csv", ref.transform, data, official)
            write_grid(
                folder / "pg_minus_faib.tif",
                data - official,
                ["BEM_difference_m", "CHM_difference_m"],
                ref.transform,
            )

            def geom(k):
                return shape(
                    json.loads((stage / k / "source.json").read_text())["geometry"]
                )

            sheet = geom(key)
            other = geom("093B096443" if key == "093B096444" else "093B096444")
            joint = sheet.boundary.intersection(other.boundary)
            if joint.length < 1000:
                raise ValueError("Missing shared boundary")
            masks = dict(
                all=np.ones(ref.shape, bool),
                interior=geometry_mask(
                    [sheet.buffer(-BUFFER)], ref.shape, ref.transform, invert=True
                ),
                shared_edge=geometry_mask(
                    [joint.buffer(BUFFER)], ref.shape, ref.transform, invert=True
                ),
            )
            dy, dx = np.gradient(official[0])
            slope = np.degrees(np.arctan(np.hypot(dx, dy)))
            masks.update(
                slope_under_15=slope < 15,
                slope_15_to_30=(slope >= 15) & (slope < 30),
                slope_at_least_30=slope >= 30,
            )
            for i, name in enumerate(("BEM", "CHM")):
                result[name] = {
                    group: compare(data[i][mask], official[i][mask])
                    for group, mask in masks.items()
                }
                result[name]["all"]["only_pg"] += int(extra[i])
                result[name]["all"]["above_half_m"] = int(
                    (abs(data[i] - official[i]) > 0.5).sum()
                )
        with reference(z, "_csm_") as mem, mem.open() as ref:
            data, extra = aligned(folder / "csm.tif", ref)
            official = ref.read(masked=True).filled(np.nan)
            result["bands"] = {}
            for i, name in enumerate(names):
                stats = compare(data[i], official[i])
                stats["only_pg"] += int(extra[i])
                result["bands"][name] = stats
            alternatives, _ = aligned(
                folder / "cutoff_check.tif", ref, alternatives=True
            )
            result["gap_candidates"] = {
                name: compare(alternatives[i], official[25 + i % 2])
                for i, name in enumerate(
                    (
                        "first_above_130",
                        "all_above_130",
                        "first_below_130",
                        "all_below_130",
                    )
                )
            }
    a = points(folder / "treetops.shp")
    b = points(src)
    keys = sorted(a.keys() & b.keys())
    result["tops"] = dict(
        local=len(a),
        official=len(b),
        same_cell=len(keys),
        precision=len(keys) / len(a),
        recall=len(keys) / len(b),
        chm=compare(np.array([a[k] for k in keys]), np.array([b[k] for k in keys])),
    )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stage", required=True, type=Path)
    parser.add_argument("--products", required=True, type=Path)
    parser.add_argument(
        "--references",
        required=True,
        type=Path,
        help="Directory containing the two official ZIPs, original names",
    )
    args = parser.parse_args()
    for key in (
        [SOUTH] if SOUTH in region(args.stage) else sorted(set(REFS) - {SOUTH})
    ):
        meta = json.loads((args.stage / key / "source.json").read_text())
        src = args.references / Path(meta["reference"]).name
        report = validate(key, src, args.products, args.stage)
        (args.products / key / "comparison.json").write_text(
            json.dumps(report, allow_nan=False, indent=2)
        )
        print(
            key, report["BEM"]["all"], report["CHM"]["all"], report["tops"], flush=True
        )
