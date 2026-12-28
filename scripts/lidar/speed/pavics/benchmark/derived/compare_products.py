"""Private paired replay. Inputs stay read-only and outputs go only to a new scratch directory."""

import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import random
import shutil
import tempfile
import time
from collections import Counter

from products import Products, classes, gdal, np

LAYERS = ("bem", "chm", "slope_pct", "hillshade", "slope_class", "chm_class")


def search(values, breaks):
    result = (
        np.searchsorted(np.asarray(breaks, np.float32), values, side="left").astype(
            np.uint8
        )
        + 1
    )
    result[~np.isfinite(values)] = 0
    return result


def time_call(stats, key, fn, *args, **kwargs):
    t = time.perf_counter()
    cpu = time.process_time()
    result = fn(*args, **kwargs)
    stats[key] += time.perf_counter() - t
    stats[key + "_cpu"] += time.process_time() - cpu
    return result


def digest(path):
    return hashlib.sha256(path.read_bytes()).digest()


def materialize(src, target, link):
    # Reuse is timed with the same SHA-256 readback in both modes.
    temp = target.with_suffix(".part.tif")
    if link:
        os.link(src, temp)
    else:
        shutil.copyfile(src, temp)
    temp.replace(target)
    return digest(target)


def candidates(base):
    rows = []
    for f in sorted(base.glob("*/tiles.csv")):
        with f.open(encoding="utf-8-sig") as fp:
            for r in csv.DictReader(fp):
                if int(r["returns"]) >= 80000000 and r["in_area"] == "True":
                    rows.append((f.parent, r))
    random.Random(171226).shuffle(rows)
    return rows


def compare(base, scratch, count, *, fast=True, reverse=False):
    folders = sorted(f.parent for f in base.glob("*/tiles.csv"))
    sizes = {k: sum((d / (k + ".tif")).stat().st_size for d in folders) for k in LAYERS}
    print("sets", len(folders), sizes, flush=True)
    stats, totals = Counter(), Counter()
    seen, areas, densities = set(), set(), []
    mismatches = Counter()
    for d, r in candidates(base):
        if r["file"] in seen:
            continue
        path = d / "tiles" / (r["tile"] + "_bem_chm.tif")
        tile = gdal.Open(str(path))
        if tile.RasterCount != 2 or tile.GetRasterBand(1).DataType != gdal.GDT_Float32:
            raise ValueError("Missing paired bands")
        product = Products(d)
        gt = tile.GetGeoTransform()
        x = round(gt[0] - product.gt[0] + tile.RasterXSize / 2) - 256
        y = round(product.gt[3] - gt[3] + tile.RasterYSize / 2) - 256
        win = (x, y, 512, 512)
        if min(x, y) < 1 or x + 513 > product.shape[0] or y + 513 > product.shape[1]:
            continue
        if np.isfinite(product.bem.ReadAsArray(*win)).sum() < 512 * 512 // 4:
            continue
        expected = digest(path)
        n = len(seen) + int(reverse)
        seen.add(r["file"])
        areas.add(d)
        densities.append(int(r["returns"]))
        totals["bytes"] += path.stat().st_size
        # Alternate order for paired hot-file comparisons. Never write to a linked file.
        for link in (bool(n % 2), not bool(n % 2)):
            target = scratch / "replay.tif"
            result = time_call(
                stats, "link" if link else "copy", materialize, path, target, link
            )
            if result != expected or target.samefile(path) != link:
                raise ValueError("Tile readback failed")
            target.unlink()
        if digest(path) != expected:
            raise ValueError("Source changed")
        results = {}
        for shared in (bool(n % 2), not bool(n % 2)):
            results[shared] = time_call(
                stats,
                "shared" if shared else "separate",
                product.window,
                *win,
                shared=shared,
                classify=classes if shared and fast else search,
            )
        for key, got in results[True].items():
            ref = gdal.Open(str(d / (key + ".tif")))
            if (
                ref.GetGeoTransform() != product.gt
                or (ref.RasterXSize, ref.RasterYSize) != product.shape
            ):
                raise ValueError("Reference grid mismatch")
            stored = ref.ReadAsArray(*win)
            if key == "slope_pct":
                stored = np.round(stored, 1)
            valid = np.isfinite(stored) if key == "slope_pct" else stored != 0
            totals[key] += int(valid.sum())
            for tag, other in (("paired", results[False][key]), ("stored", stored)):
                diff = (got != other) & ~(np.isnan(got) & np.isnan(other))
                mismatches[tag + "_" + key] += int(diff.sum())
        if len(seen) % 16 == 0:
            print("checked", len(seen), sum(mismatches.values()), flush=True)
        if len(seen) == count:
            break
    if len(seen) != count:
        raise ValueError("Insufficient qualifying tiles")
    print(
        json.dumps(
            dict(
                tiles=count,
                areas=len(areas),
                points=sum(densities),
                low=min(densities),
                high=max(densities),
                gdal=gdal.__version__,
                totals=totals,
                errors=mismatches,
                seconds={k: round(v, 4) for k, v in stats.items()},
            ),
            indent=1,
        )
    )
    if sum(mismatches.values()):
        raise ValueError("Derivative mismatch")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("products", type=Path)
    parser.add_argument("--count", type=int, default=128)
    parser.add_argument(
        "--read-only-trial",
        action="store_true",
        help="Isolate sharing the terrain read",
    )
    parser.add_argument("--reverse", action="store_true")
    args = parser.parse_args()
    gdal.UseExceptions()
    gdal.SetCacheMax(128 * 1024**2)
    with tempfile.TemporaryDirectory(dir=Path.cwd()) as tmp:
        compare(
            args.products,
            Path(tmp),
            args.count,
            fast=not args.read_only_trial,
            reverse=args.reverse,
        )
