"""Refresh only the grouping evidence in a saved PGMaps assessment asset."""

import argparse
import csv
import gzip
import json
from pathlib import Path

import numpy as np
from assess_inventory import APP, group_methods, load_features
from crown_conflicts import grouping_fields, inventory_checks
from review_isolation import UTM, get_points

DATA = APP / "regional/data"


def refresh(asset, output):
    data, extra, features = load_features(DATA / "refined.grid")
    saved = json.loads(gzip.decompress(asset.read_bytes()))
    if (
        any(saved[k] != data[k] for k in ("source_sha256", "run_id"))
        or saved["revision"] != extra["revision"]
    ):
        raise ValueError("Mismatched assessment")
    records = saved["records"]
    checked = set()
    rows = []
    for f in data["support"]["features"]:
        core = f["properties"]["id"]
        p = get_points(core, data)
        if len(p) != f["properties"]["returns"] or len(np.unique(p[:, 4])) != len(p):
            raise ValueError("Unexpected source row inventory")
        origin = np.rint(UTM.transform(*f["geometry"]["coordinates"][0][0]))
        xy = np.column_stack(UTM.transform(*p[:, :2].T)).round(2)
        methods = group_methods(features, core, p)
        checks = inventory_checks(np.column_stack([xy - origin, p[:, 3]]), methods)
        for items in methods.values():
            for el, idx in items:
                v = el["properties"]
                key = v["id"]
                if key in checked or records[key]["returns"] != len(idx):
                    raise ValueError(f"Duplicate or stale assessment for {key}")
                checked.add(key)
                check = checks[key]
                records[key]["grouping"] = check
                rows.append(
                    dict(
                        **{
                            k: v[k]
                            for k in (
                                "id",
                                "local_id",
                                "method",
                                "chunk",
                                "label",
                                "height_m",
                                "boundary",
                            )
                        },
                        returns=len(idx),
                        **grouping_fields(check),
                        peer_votes=json.dumps(check["peers"], separators=(",", ":"))
                        if check and check["peers"]
                        else "",
                    )
                )
    if checked != records.keys() or len(features) != len(checked):
        raise ValueError("Incomplete inventory")
    output.write_bytes(
        gzip.compress(
            json.dumps(saved, allow_nan=False, separators=(",", ":")).encode(), mtime=0
        )
    )
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("output", type=Path)
    p.add_argument("--csv", type=Path)
    args = p.parse_args()
    rows = refresh(DATA / "structure.grid", args.output)
    if args.csv:
        with args.csv.open("w", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
    print(
        len(rows),
        "records,",
        sum(r["dominant_peaks"] is not None for r in rows),
        "tested,",
        sum((r["dominant_peaks"] or 0) >= 2 for r in rows),
        "possible merges,",
        sum(len(json.loads(r["peer_votes"] or "[]")) for r in rows) // 2,
        "possible split pairs",
    )
