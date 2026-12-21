"""Turn benchmark JSON into grades for comparable, lossless workflows."""

import argparse
import csv
import json
import math
from pathlib import Path

# Storage, full read, encode, window, compatibility. Percent of ten points.
STANDARD = (45, 25, 10, 0, 20)
WEIGHTS = {
    "points": (55, 15, 10, 0, 20),
    "spatial": (20, 10, 0, 60, 10),
    "viewer": (45, 35, 0, 0, 20),
    "cache": (40, 20, 25, 0, 15),
    "stage": (30, 25, 30, 0, 15),
    "register": STANDARD,
    "clouds": STANDARD,
    "surfaces": (40, 15, 10, 15, 20),
    "metrics": (40, 15, 10, 15, 20),
    "crowns": (40, 15, 10, 15, 20),
}
BASE = {
    "points": "LAS",
    "spatial": "LAZ",
    "viewer": "Current base64",
    "cache": "NPZ DEFLATE",
    "stage": "Uncompressed",
    "register": "CSV Uncompressed",
    "clouds": "ZIP stored",
    "surfaces": "Current DEFLATE",
    "metrics": "Current DEFLATE",
    "crowns": "Current DEFLATE",
}


def compatibility(group, name):
    """Workflow judgement. Each grade can be recalculated without this factor."""
    if group == "points":
        return 1 if name == "LAS" or name.startswith("LAZ ") else 0.25
    if group == "spatial":
        return 1 if name == "LAZ" else 0.75
    if group == "viewer":
        return {
            "Current base64": 1,
            "Base64 HTTP gzip": 1,
            "Gzip JSON": 0.75,
            "HTTP Brotli JSON": 0.75,
            "Gzip columns": 0.5,
            "Brotli columns": 0.25,
        }[name]
    if group == "cache":
        if name in ("NPZ DEFLATE", "NPZ Uncompressed"):
            return 1
        if name.startswith("Delta NPZ") and name != "Delta NPZ DEFLATE":
            return 0.5
        return 0.75
    if group == "stage":
        return (
            1
            if name == "Uncompressed"
            else 0.5 if name.startswith("Shuffled") else 0.75
        )
    if group == "register":
        if name in ("CSV Uncompressed", "CSV Gzip 6"):
            return 1
        return 0.75 if name.startswith("Parquet") else 0.5
    if group == "clouds":
        return 0.25 if "inside" in name else 1
    if group in ("surfaces", "metrics", "crowns"):
        if "DEFLATE" in name:
            return 1
        if group != "crowns":
            return 0
        return 0.5 if "LERC" in name else 0.75
    raise ValueError(group)


def score(group, cases, mbps=250):
    """Use the same input set for each alternative. Stage times model one transfer."""
    if not cases or mbps <= 0:
        raise ValueError("Missing samples or invalid MB/s")
    fields = ["bytes", "read_ms", "write_ms", "window_ms"]
    weights = WEIGHTS[group]
    rows = []
    if any(set(c["stats"]) != set(cases[0]["stats"]) for c in cases):
        raise ValueError("Mismatched method lists")
    for name in cases[0]["stats"]:
        obs = [c["stats"][name] for c in cases]
        if any("error" in o or o.get("exact") is False for o in obs):
            continue
        row = dict(group=group, method=name, fit=compatibility(group, name))
        for field, weight in zip(fields, weights):
            if weight:
                row[field] = sum(o[field] for o in obs)
                if row[field] <= 0:
                    raise ValueError("Invalid measurement")
        rows.append(row)
    base = next(r for r in rows if r["method"] == BASE[group])

    def cost(r, k):
        if group == "stage" and k in ("read_ms", "write_ms"):
            return r[k] + r["bytes"] / (mbps * 1000)
        return r[k]

    for row in rows:
        row["saved"] = 1 - row["bytes"] / base["bytes"]
        factors = []
        for field, w in zip(fields, weights):
            if not w:
                factors.append(0)
                continue
            relative = min(cost(r, field) for r in rows) / cost(row, field)
            factors.append(relative if field == "bytes" else math.sqrt(relative))
        factors.append(row["fit"])
        row["factors"] = factors
        row["score"] = sum(a * b for a, b in zip(factors, weights)) / 10
    return sorted(rows, key=lambda r: -r["score"])


def groups(directory):
    def load(file):
        return json.loads((directory / (file + ".json")).read_text())

    for group in WEIGHTS:
        if group in ("surfaces", "metrics", "crowns"):
            cases = [
                r
                for r in load("rasters")
                if r["kind"] == group
                and r["name"] in ("bem_chm.tif", "csm.tif", "faib-watershed.tif")
            ]
        elif group == "spatial":
            cases = [load(group)]
        else:
            cases = load(group)
        yield group, cases


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("measurements", type=Path)
    parser.add_argument("--stage-mb-s", type=float, default=250)
    args = parser.parse_args()
    grades = {
        group: score(group, cases, args.stage_mb_s)
        for group, cases in groups(args.measurements)
    }
    (args.measurements / "grades.json").write_text(
        json.dumps(
            dict(weights=WEIGHTS, base=BASE, stage_MB_s=args.stage_mb_s, grades=grades),
            indent=2,
        )
        + "\n"
    )
    with (args.measurements / "grades.csv").open("w", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "group",
                "method",
                "score",
                "bytes",
                "saved",
                "read_ms",
                "write_ms",
                "window_ms",
                "fit",
            ],
            extrasaction="ignore",
            lineterminator="\n",
        )
        writer.writeheader()
        for items in grades.values():
            writer.writerows(items)
