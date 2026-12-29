"""Check saved tree LAZs and compare candidate IDs by shared original returns."""

import argparse
import csv
import hashlib
import io
import json
import math
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

import laspy
import numpy as np
from scipy.sparse import csr_matrix


def read_clouds(archive, rows, source):
    clouds = []
    for row in rows:
        path = f"{row['core']}/{row['method']}/{row['label']}.laz"
        las = laspy.read(
            io.BytesIO(archive.read(path)), laz_backend=laspy.LazBackend.Lazrs
        )
        ids = np.asarray(las.original_row, dtype="<u4")
        canopy = ids[np.asarray(las.hag_cm) >= 200]
        if (
            len(ids) != int(row["returns"])
            or len(canopy) != int(row["canopy_n"])
            or np.unique(ids).size != len(ids)
        ):
            raise ValueError(f"Point identity or height mismatch in {path}")
        row.update(
            cloud=path,
            source_sha256=source,
            rows_sha256=hashlib.sha256(np.sort(ids).tobytes()).hexdigest(),
        )
        clouds.append(canopy)
    return clouds


def compare(rows, clouds):
    """For every candidate and peer method in the same core. No forced match."""
    groups = defaultdict(list)
    for i, r in enumerate(rows):
        groups[r["method"]].append(i)
    sizes = np.array(list(map(len, clouds)))
    unique, ix = np.unique(np.concatenate(clouds), return_inverse=True)
    membership = csr_matrix(
        (
            np.ones(len(ix), dtype=np.int32),
            (np.repeat(np.arange(len(rows)), sizes), ix),
        ),
        shape=(len(rows), len(unique)),
    )
    shared = (membership @ membership.T).toarray()
    union = sizes[:, None] + sizes - shared
    iou = shared / np.maximum(union, 1)
    for method, indexes in groups.items():
        # Break ties like assess_inventory.correspondence (larger label first).
        indexes.sort(key=lambda i: -int(rows[i]["label"]))
    best = {m: np.take(idx, iou[:, idx].argmax(axis=1)) for m, idx in groups.items()}
    for i, r in enumerate(rows):
        for method, indexes in groups.items():
            if method == r["method"]:
                continue
            j = best[method][i]
            t = rows[j]
            n = int(shared[i, j])
            same = next((k for k in indexes if rows[k]["label"] == r["label"]), None)
            if method in ("sat", "forainet"):
                if r[method + "_id"] != (t["label"] if n else "") or round(
                    float(iou[i, j]), 4
                ) != float(r[method + "_iou"] or 0):
                    raise ValueError(
                        f"Neural overlap mismatch for {r['id']} with {method}"
                    )
            yield dict(
                id=r["id"],
                core=r["core"],
                method=r["method"],
                label=r["label"],
                peer_method=method,
                peer_id=t["id"] if n else "",
                peer_label=t["label"] if n else "",
                shared=n,
                canopy_n=sizes[i],
                peer_canopy_n=sizes[j] if n else "",
                coverage=round(n / max(1, int(sizes[i])), 5),
                iou=round(float(iou[i, j]), 5),
                reciprocal=int(n > 0 and best[r["method"]][j] == i),
                groups_20pct=int((shared[i, indexes] * 5 >= max(1, sizes[i])).sum()),
                distance_m=(
                    round(
                        math.dist(
                            [float(r[f]) for f in ("easting", "northing")],
                            [float(t[f]) for f in ("easting", "northing")],
                        ),
                        2,
                    )
                    if n
                    else ""
                ),
                same_number_shared=int(shared[i, same]) if same is not None else "",
            )


def write_csv(path, rows):
    with path.open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def audit(clouds, output, browser_hashes=None):
    output.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(clouds) as archive:
        source = archive.read("README.txt").decode().splitlines()[0].split()[-1]
        if len(bytes.fromhex(source)) != 32:
            raise ValueError("Invalid source SHA-256")
        records = list(
            csv.DictReader(io.TextIOWrapper(archive.open("tree-assessments.csv")))
        )
        local = {(r["core"], r["method"], r["label"]): r["id"] for r in records}
        if len(local) != len(records) or len(set(local.values())) != len(records):
            raise ValueError("Duplicate candidate ID")
        cores = defaultdict(list)
        for r in records:
            cores[r["core"]].append(r)
            r["parent_id"] = (
                local[r["core"], "faib-watershed", r["parent_label"]]
                if r["parent_label"]
                else ""
            )
        links = []
        for rows in cores.values():
            links.extend(compare(rows, read_clouds(archive, rows, source)))
    if browser_hashes:
        expected = {r["id"]: r["rows_sha256"] for r in records}
        if json.loads(browser_hashes.read_bytes()) != expected:
            raise ValueError("Browser selections differ from the LAZ archive")
    pairs = [
        r
        for r in links
        if r["same_number_shared"] != "" and r["method"] < r["peer_method"]
    ]
    write_csv(output / "register.csv", records)
    write_csv(output / "matches.csv", links)
    stats = dict(
        cores=len(cores),
        records=len(records),
        assignments=sum(int(r["returns"]) for r in records),
        comparisons=len(links),
        browser_verified=bool(browser_hashes),
        nonempty=sum(r["shared"] > 0 for r in links),
        mutual_pairs=sum(r["reciprocal"] for r in links) // 2,
        same_number_pairs=len(pairs),
        disjoint_same_number_pairs=sum(r["same_number_shared"] == 0 for r in pairs),
    )
    for fields in [
        ("label",),
        ("core", "label"),
        ("method", "label"),
        ("core", "method", "label"),
    ]:
        counts = Counter(tuple(r[k] for k in fields) for r in records)
        stats["_".join(fields)] = dict(
            distinct=len(counts),
            ambiguous_records=sum(n for n in counts.values() if n > 1),
        )
    (output / "audit.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(stats)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--clouds", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--browser-hashes",
        type=Path,
        help="Optional per-ID digests from benchmark_inventory_ids.mjs",
    )
    args = parser.parse_args()
    audit(args.clouds, args.output, args.browser_hashes)
