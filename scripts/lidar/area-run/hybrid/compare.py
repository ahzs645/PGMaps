"""Compare three cached runs at native resolution, independently of COG compression."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import rasterio
from pyproj import CRS

PRODUCTS = ("bem", "chm", "slope_pct")


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def stats(left, right):
    a, b = np.isfinite(left), np.isfinite(right)
    both = a & b
    x, y = left[both], right[both]
    diff = np.abs(np.rint(x.astype("f8") * 100) - np.rint(y.astype("f8") * 100))
    return dict(cells=int(a.size), common=int(diff.size), mask_changed=int((a != b).sum()),
                changed=int((x != y).sum()), over_1=int((diff > 1).sum()),
                over_10=int((diff > 10).sum()), over_50=int((diff > 50).sum()),
                max_hundredths=int(diff.max(initial=0)), sum_hundredths=int(diff.sum()))


def pair(a, b, box):
    x, y, right, top = box
    with rasterio.open(a) as left, rasterio.open(b) as right_file:
        for src in (left, right_file):
            if (src.count != 1 or src.shape != (top - y, right - x)
                    or src.transform != rasterio.transform.from_origin(x, top, 1, 1)
                    or src.dtypes != ("float32",) or src.nodata is None or not np.isnan(src.nodata)):
                raise ValueError(f"Unexpected grid or data type for {src.name}")
        if CRS(left.crs) != CRS(right_file.crs):
            raise ValueError(f"Different coordinate references for {a} and {b}")
        z = stats(left.read(1, masked=True).filled(np.nan), right_file.read(1, masked=True).filled(np.nan))
    z["byte_equal"] = int(digest(a) == digest(b))
    z["pixel_equal"] = int(z["changed"] == 0 and z["mask_changed"] == 0)
    return z


def compare(rows, left, right):
    summary, detail = {}, {}
    for kind in PRODUCTS:
        by_tile = {}
        for n, row in rows.items():
            filename = f"{n}_{kind}_1m.tif"
            by_tile[n] = pair(left / filename, right / filename, row["box"])
        summary[kind] = {k: (max if k == "max_hundredths" else sum)(z[k] for z in by_tile.values())
                         for k in next(iter(by_tile.values()))}
        detail[kind] = by_tile
        print(kind, summary[kind], flush=True)
    return dict(summary=summary, detail=detail)


def load(path):
    return json.loads(path.read_text())


def main():
    p = argparse.ArgumentParser()
    p.add_argument("reference", type=Path)
    p.add_argument("hybrid", type=Path)
    p.add_argument("cpu", type=Path, help="CPU bundle with sha.json, fetch.json and products/")
    p.add_argument("result", type=Path)
    args = p.parse_args()
    rows = load(Path("manifest.json"))
    sha = load(Path("sha.json"))
    if not rows or rows.keys() != sha.keys() or sha != load(args.cpu / "sha.json"):
        raise ValueError("Input tile hashes do not match")
    runs = dict(reference=load(args.reference / "gpu.json"), hybrid=load(args.hybrid / "gpu.json"),
                cpu=load(args.cpu / "products/cpu.json"))
    if any(rows.keys() != r["detail"].keys() for r in runs.values()):
        raise ValueError("Timing records are incomplete")
    result = dict(runs=runs, sha=sha, points=sum(int(r["points"]) for r in rows.values()),
                  gpu_fetch=load(Path("fetch.json")), cpu_fetch=load(args.cpu / "fetch.json"))
    for key, other in [("vs_reference", args.reference), ("vs_cpu", args.cpu / "products")]:
        print(key)
        result[key] = compare(rows, args.hybrid, other)
    args.result.write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
