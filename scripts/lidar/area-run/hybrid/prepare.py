"""Choose dense same-year tiles, validate their support, and cache matching LAZ inputs."""

import argparse
import csv
import hashlib
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import area_job
import edges


def select(table, boxes, year, count, borders):
    with table.open(newline="") as f:
        rows = {r["maptile"]: r for r in csv.DictReader(f)}
    if rows.keys() != boxes.keys():
        raise ValueError("The area inventory and header boxes must cover the same tiles")
    near = edges.neighbours(boxes)
    candidates = [n for n in boxes if all(rows[k]["year"] == year for k in [n, *near[n]])
                  and 6 <= int(rows[n]["point_format"]) <= 10]
    if count < 1 or len(candidates) < count:
        raise ValueError("Insufficient same-year candidates")
    chosen = sorted(candidates, key=lambda n: -int(rows[n]["points"]))[:count]
    support = sorted({n for t in chosen for n in near[t]})
    for n in support:
        receivers = [t for t in chosen if n in near[t]]
        if not edges.border_serves(borders / f"{n}.npz", rows[n]["filename"], receivers):
            raise ValueError(f"Stale or absent ground strip from {n}")
    return {t: dict(rows[t], box=boxes[t], near=near[t]) for t in chosen}


def fetch(rows, cache, workers):
    cache.mkdir(exist_ok=True)

    def one(row):
        path = cache / row["filename"]
        if not path.exists():
            area_job.download(row["s3Url"], path)
        with path.open("rb") as f:
            if path.stat().st_size != int(row["bytes"]) or list(edges.header_box(f.read(375))) != row["box"]:
                raise ValueError(f"File or grid mismatch for {path.name}")
        return path

    def digest(path):
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest()

    start = time.perf_counter()
    with ThreadPoolExecutor(workers) as pool:
        files = list(pool.map(one, rows.values()))
    elapsed = time.perf_counter() - start
    with ThreadPoolExecutor(2) as pool:
        hashes = dict(zip(rows, pool.map(digest, files)))
    Path("sha.json").write_text(json.dumps(hashes, sort_keys=True))
    Path("fetch.json").write_text(json.dumps(dict(download_s=elapsed, bytes=sum(f.stat().st_size for f in files))))


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="action", required=True)
    choose = sub.add_parser("select")
    choose.add_argument("csv", type=Path)
    choose.add_argument("boxes", type=Path)
    choose.add_argument("year")
    choose.add_argument("--count", type=int, default=16)
    get = sub.add_parser("fetch")
    get.add_argument("cache", type=Path)
    get.add_argument("--workers", type=int, default=4)
    args = p.parse_args()
    manifest = Path("manifest.json")
    if args.action == "select":
        rows = select(args.csv, json.loads(args.boxes.read_text()), args.year, args.count, Path("borders"))
        manifest.write_text(json.dumps(rows, indent=1))
    else:
        fetch(json.loads(manifest.read_text()), args.cache, args.workers)


if __name__ == "__main__":
    main()
