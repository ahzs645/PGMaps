"""Inspect a complete area run and publish its four files per sheet to an existing folder.

Use a mounted filesystem or provider-supplied hashes. Keep manifests in private scratch.
The CSV defines the only tile IDs this command is allowed to touch.
"""

import argparse
import csv
import hashlib
import json
import math
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import edges

SUFFIXES = ("_bem_1m.tif", "_chm_1m.tif", "_slope_pct_1m.tif", ".json")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def inventory(path):
    with path.open(newline="", encoding="utf-8-sig") as f:
        records = list(csv.DictReader(f))
    rows = {r["maptile"]: r for r in records}
    require(rows and len(rows) == len(records), "Empty inventory or duplicate tile")
    for name in rows:
        require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", name), "Unsafe tile name")
    return rows


def regular(path):
    require(path.is_file() and not path.is_symlink(), f"Missing or linked file {path.name}")
    return path


def fingerprint(data):
    return {"size": len(data), "sha": hashlib.sha256(data).hexdigest()}


def read(path):
    return regular(path).read_bytes()


def validate_raster(data, receipt, kind):
    import numpy as np
    import rasterio
    from pyproj import CRS
    from rasterio.io import MemoryFile

    name = receipt["tile"]
    left, bottom, right, top = receipt["box"]
    with MemoryFile(data) as mem, mem.open() as src:
        require(src.shape == (top - bottom, right - left) and
                src.transform == rasterio.transform.from_origin(left, top, 1, 1), f"Grid mismatch for {name}")
        require(src.count == 1 and src.dtypes == ("float32",) and src.nodata is not None and
                math.isnan(src.nodata), f"Band or no-data mismatch for {name}")
        require(CRS(src.crs) == CRS(receipt["crs"]), f"CRS mismatch for {name}")
        a = src.read(1)
        finite = np.isfinite(a)
        count = int(finite.sum())
        require(count and not np.isinf(a).any(), f"Invalid raster for {name}")
        require(np.array_equal(finite, src.read_masks(1) != 0), f"Mask mismatch for {name}")
        low, high = float(np.nanmin(a)), float(np.nanmax(a))
        if kind == "chm":
            require(count == receipt["chm_cells_with_data"] and low >= 0 and high <= 80,
                    f"Canopy range or coverage mismatch for {name}")
        elif kind == "slope_pct":
            require(low >= 0, f"Negative slope for {name}")
        return {"valid": count, "min": round(low, 2), "max": round(high, 2)}


def inspect(source, rows, workers):
    from pyproj import CRS

    def one(name):
        record = read(source / (name + ".json"))
        j = json.loads(record)
        require(j["tile"] == name and j["returns"] == int(rows[name]["points"]),
                f"Unexpected identity or point count for {name}")
        require(j["neighbours_missing"] == [] and j["borders_used"] == len(j["neighbours"]),
                f"Incomplete neighbour support for {name}")
        files = {name + ".json": fingerprint(record)}
        for suffix in SUFFIXES[:-1]:
            filename = name + suffix
            data = read(source / filename)
            kind = suffix.removeprefix("_").removesuffix("_1m.tif")
            files[filename] = dict(fingerprint(data), **validate_raster(data, j, kind))
        return name, j, files

    records, files = {}, {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for name, j, group in pool.map(one, rows):
            records[name] = j
            files.update(group)
            if len(records) % 10 == 0:
                print("Validated", len(records), flush=True)
    near = edges.neighbours({n: j["box"] for n, j in records.items()})
    crs = CRS(next(iter(records.values()))["crs"])
    require(crs.is_projected and all(axis.unit_conversion_factor == 1 for axis in crs.axis_info[:2]),
            "Expected projected metre coordinates")
    cross_year = []
    for name, j in records.items():
        require(CRS(j["crs"]) == crs, f"Mixed coordinate systems at {name}")
        require(sorted(j["neighbours"]) == near[name], f"Neighbour list differs at {name}")
        for other in near[name]:
            if other > name and rows[name]["year"] != rows[other]["year"]:
                cross_year.append([name, other])
    return {"tiles": len(records), "files": files, "crs": crs.name,
            "neighbours": sum(map(len, near.values())), "different_year_pairs": cross_year,
            "returns": sum(j["returns"] for j in records.values()),
            "bytes": sum(v["size"] for v in files.values())}


def dump(path, value):
    with path.open("x") as f:
        json.dump(value, f, indent=2, allow_nan=False)
        f.write("\n")


def filenames(rows):
    return [name + suffix for name in rows for suffix in SUFFIXES]


def check(data, expected, name):
    actual = fingerprint(data)
    require(all(expected.get(k) == v for k, v in actual.items()), f"Changed file {name}")


def snapshot(rows, live, archive):
    """Make exclusive archive copies. Existing copies must still match the live originals."""
    require(live.resolve() != archive.resolve(), "Archive must be separate")
    archive.mkdir(exist_ok=True)
    result = {}
    for name in filenames(rows):
        data = read(live / name)
        stamp = fingerprint(data)
        target = archive / name
        if not target.exists():
            with target.open("xb") as f:
                f.write(data)
        check(read(target), stamp, name)
        result[name] = stamp
    return {"files": result}


def load_manifest(path, rows):
    doc = json.loads(path.read_text())
    require(set(doc["files"]) == set(filenames(rows)), f"Different tile inventory in {path.name}")
    for name, entry in doc["files"].items():
        require(entry["size"] > 0 and re.fullmatch("[0-9a-f]{64}", entry["sha"]),
                f"Incomplete checksum for {name}")
    return doc


def provider_manifest(rows, files):
    """Normalize a complete, non-recursive Drive listing without storing owners or URLs."""
    wanted = set(filenames(rows))
    result = {}
    for f in files:
        name = f.get("name") or f.get("title")
        if name not in wanted:
            continue
        require(name not in result, f"Duplicate file {name}")
        sha = f.get("sha256Checksum") or f.get("sha256_checksum")
        require(f.get("id") and isinstance(f.get("shared"), bool) and int(f.get("size", 0)) > 0
                and re.fullmatch("[0-9a-f]{64}", sha or ""), f"Incomplete provider metadata for {name}")
        result[name] = {"id": f["id"], "size": int(f["size"]), "sha": sha, "shared": f["shared"]}
    require(set(result) == wanted, f"Missing {len(wanted - set(result))} provider files")
    return {"files": result}


def write_existing(target, data, expected):
    # Provider-backed mounts can assign a new file ID on rename. Keep the existing handle.
    # Recheck the bytes on that handle immediately before writing.
    regular(target)
    with target.open("r+b") as f:
        old = f.read()
        check(old, expected, target.name)
        try:
            f.seek(0)
            require(f.write(data) == len(data), f"Short write for {target.name}")
            f.truncate()
            f.flush()
            f.seek(0)
            check(f.read(), fingerprint(data), target.name)
        except Exception:
            f.seek(0)
            f.write(old)
            f.truncate()
            raise
    check(read(target), fingerprint(data), target.name)


def publish(rows, source, live, original, corrected, apply=False, limit=None, min_free=0, workers=1):
    require(source.resolve() != live.resolve(), "Source and destination must differ")
    old, new = original["files"], corrected["files"]
    require(set(old) == set(new) == set(filenames(rows)), "File list mismatch")
    require(workers > 0 and (limit is None or limit > 0), "Expected a positive worker and tile count")

    def process(tile):
        pending = []
        for suffix in SUFFIXES:
            name = tile + suffix
            data = read(source / name)
            check(data, new[name], name)
            current = read(live / name)
            if current == data:
                continue
            check(current, old[name], name)
            pending.append((name, data))
        if apply:
            require(shutil.disk_usage(live).free >= min_free, "Free space below requested minimum")
            # All three rasters must pass before the receipt is replaced.
            for name, data in pending:
                write_existing(live / name, data, old[name])
        return len(pending)

    # Bound outstanding work so that a failure stops the next batch.
    tiles = list(rows)[:limit]
    changed = 0
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for i in range(0, len(tiles), workers):
            batch = tiles[i:i + workers]
            for j, (tile, count) in enumerate(zip(batch, pool.map(process, batch))):
                changed += count
                print("Published" if apply else "Checked", i + j + 1, tile, count, flush=True)
    return {"updated" if apply else "pending": changed, "already_matching": len(tiles) * 4 - changed}


def verify(rows, live, expected):
    for name in filenames(rows):
        check(read(live / name), expected["files"][name], name)
    return len(expected["files"])


def audit(rows, original, archived, corrected, published):
    """Check a provider's post-sync inventory independently of the local mount."""
    before, backup, expected, after = [x["files"] for x in (original, archived, corrected, published)]
    names = filenames(rows)
    for group in (before, backup, after):
        ids = {group[n].get("id") for n in names}
        require(len(ids) == len(names) and all(ids), "Missing or duplicate provider file ID")
    require({v["id"] for v in before.values()}.isdisjoint(v["id"] for v in backup.values()),
            "Archive must contain independent copies")
    for name in names:
        for source, dest in [(before, backup), (expected, after)]:
            require(all(source[name][k] == dest[name][k] for k in ("size", "sha")),
                    f"Provider checksum mismatch for {name}")
        require(before[name]["id"] == after[name]["id"], f"File ID changed for {name}")
        require(isinstance(before[name].get("shared"), bool)
                and before[name]["shared"] is after[name].get("shared"), f"Sharing changed for {name}")
    return {"tiles": len(rows), "files": len(names), "bytes": sum(after[n]["size"] for n in names)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    scan = sub.add_parser("inspect")
    scan.add_argument("csv", type=Path)
    scan.add_argument("source", type=Path)
    scan.add_argument("manifest", type=Path)
    scan.add_argument("--workers", type=int, default=3)
    archive = sub.add_parser("archive", help="Create or verify a snapshot before the first change")
    archive.add_argument("csv", type=Path)
    archive.add_argument("live", type=Path)
    archive.add_argument("archive", type=Path)
    archive.add_argument("manifest", type=Path)
    listing = sub.add_parser("inventory", help="Normalize Drive metadata from all pages of one folder")
    listing.add_argument("csv", type=Path)
    listing.add_argument("listing", type=Path, help="JSON array of provider metadata objects")
    listing.add_argument("manifest", type=Path)
    update = sub.add_parser("publish", help="Preview changes unless --apply is given")
    update.add_argument("csv", type=Path)
    update.add_argument("source", type=Path)
    update.add_argument("live", type=Path)
    update.add_argument("original", type=Path, help="Manifest of verified archived originals")
    update.add_argument("corrected", type=Path, help="Output of inspect")
    update.add_argument("--apply", action="store_true")
    update.add_argument("--workers", type=int, default=1)
    update.add_argument("--limit", type=int, help="Process just the first N sheets")
    update.add_argument("--min-free-gb", type=float, default=0)
    verify_cmd = sub.add_parser("verify")
    verify_cmd.add_argument("csv", type=Path)
    verify_cmd.add_argument("live", type=Path)
    verify_cmd.add_argument("manifest", type=Path)
    audit_cmd = sub.add_parser("audit", help="Compare provider IDs, sharing flags, sizes and SHA-256 after sync")
    audit_cmd.add_argument("csv", type=Path)
    for name in ("original", "archived", "corrected", "published"):
        audit_cmd.add_argument(name, type=Path)
    args = parser.parse_args()
    rows = inventory(args.csv)
    if args.action == "inspect":
        result = inspect(args.source, rows, args.workers)
        dump(args.manifest, result)
        print({k: v for k, v in result.items() if k != "files"})
    elif args.action == "archive":
        dump(args.manifest, snapshot(rows, args.live, args.archive))
    elif args.action == "inventory":
        dump(args.manifest, provider_manifest(rows, json.loads(args.listing.read_text())))
    elif args.action == "publish":
        print(publish(rows, args.source, args.live, load_manifest(args.original, rows),
                      load_manifest(args.corrected, rows), args.apply, args.limit, args.min_free_gb * 1e9, args.workers))
    elif args.action == "verify":
        print("Verified files", verify(rows, args.live, load_manifest(args.manifest, rows)))
    elif args.action == "audit":
        manifests = (args.original, args.archived, args.corrected, args.published)
        print(audit(rows, *(load_manifest(path, rows) for path in manifests)))


if __name__ == "__main__":
    main()
