#!/usr/bin/env python3
"""Validate the saved analysis using only Python's standard library (also on cache hits)."""

import argparse, hashlib, json, math
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("--analysis", type=Path, required=True)
p.add_argument("--roof-inspection", type=Path)
args = p.parse_args()
root = args.analysis
summary = json.loads((root / "summary.json").read_text())
hashes = json.loads((root / "checksums.json").read_text())
assert summary["source_points"] == 84608005
assert (
    summary["source_sha256"]
    == "f5246f351e8d5923bf8a5dfddc0753032dbe8cb6e687ae58818cc701cb398ecf"
)
assert sum(summary["classification_counts"].values()) == summary["source_points"]
assert 0 < summary["supported_area_ha"] <= summary["observed_area_ha"]
assert 0 <= summary["elevated_first_return_cover_percent"] <= 100
assert summary["observed_cells"] == sum(
    summary[k]
    for k in (
        "ground_observed_cells",
        "ground_interpolated_cells",
        "ground_missing_cells",
    )
)
assert summary["rasters"]["confidence"]["file"] == "confidence.png"
assert {"confidence.png", "ground-confidence.tif"} <= hashes.keys()
assert any(d["file"] == "ground-confidence.tif" for d in summary["downloads"])
for name, item in hashes.items():
    path = root / name
    assert path.stat().st_size == item["bytes"], name
    assert (
        hashlib.file_digest(path.open("rb"), "sha256").hexdigest() == item["sha256"]
    ), name
for kind, name in [
    ("tree", "tree-candidates.geojson"),
    ("building", "building-candidates.geojson"),
]:
    features = json.loads((root / name).read_text())["features"]
    assert len(features) == summary[kind + "_candidate_count"]
    assert len({f["properties"]["id"] for f in features}) == len(features)
    assert all(f["properties"]["height_m"] >= 0 for f in features)
for download in summary["downloads"]:
    assert (root / download["file"]).is_file()
grid = summary["sample_grid"]
assert (root / grid["file"]).stat().st_size == grid["width"] * grid["height"] * 4
runs = json.loads((root / "geolibre-runs.json").read_text())
for tool in [
    "slope",
    "hillshade",
    "individual_tree_detection",
    "regularize_building_footprints",
]:
    assert any(r["tool"] == tool and r["exit_code"] == 0 for r in runs), tool
if args.roof_inspection:
    snapshot = json.loads(args.roof_inspection.read_text())
    assert snapshot["source_sha256"] == summary["source_sha256"]
    for name, digest in snapshot["input_sha256"].items():
        actual = hashlib.file_digest((root / name).open("rb"), "sha256").hexdigest()
        assert actual == digest, f"Regenerate roof inspection snapshot: {name} differs (snapshot {digest}, built {actual})"
    roofs = json.loads((root / "building-candidates.geojson").read_text())["features"]
    assert {row["id"] for row in snapshot["records"]} == {row["properties"]["id"] for row in roofs}
    for row in snapshot["records"]:
        assert row["cells"] > 0 and row["sampled_area_m2"] > 0
        assert row["height_p95_m"] >= row["height_median_m"]
        assert row["plane"] is None or row["plane"]["plane_rmse_m"] >= 0
        assert len(row["profile"]) <= 65
        for point in row["profile"]:
            assert all(point[key] is None or math.isfinite(point[key]) for key in ["terrain_m", "surface_m"])
print(
    f"Validated {len(hashes)} products, {summary['tree_candidate_count']:,} crown candidates and {summary['building_candidate_count']:,} roof-like patches."
)
