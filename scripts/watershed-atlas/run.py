"""Run the December BC atlas benchmarks in a PGMaps checkout, or verify an existing output folder."""

import argparse
import csv
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

from pypdf import PdfReader

HERE = Path(__file__).resolve().parent


def build(folder, output, download):
    output.mkdir(parents=True, exist_ok=True)
    for script in ["catalogue", "reports", "annie", "examples", "graham"]:
        flags = ["--download"] if download and script in {"catalogue", "examples", "graham"} else []
        subprocess.run(
            [sys.executable, "-B", HERE / f"{script}.py", folder, output, *flags], check=True, cwd=HERE
        )
    subprocess.run(["node", "--import", "tsx", "--test", "sarita.test.ts"], cwd=HERE, check=True)
    with (output / "experiment.json").open("wb") as f:
        subprocess.run(["node", "--import", "tsx", "demo.ts"], stdout=f, cwd=HERE, check=True)
    verify(output)
    subprocess.run([sys.executable, "-B", HERE / "print_maps.py", output], cwd=HERE, check=True)


def verify(output):
    """Check the assumptions behind the fixed case descriptions in the PDF."""

    def data(name):
        return json.loads((output / name).read_text(encoding="utf-8"))

    def rows(name):
        with (output / name).open(encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))

    def require(condition, detail):
        if not condition:
            raise ValueError(f"Review the benchmark before using the case descriptions — {detail}")

    inv = data("inventory.json")
    require(
        (
            inv["archived_pages"],
            inv["sources"]["Hash matched"],
            inv["pdf_entries"],
            inv["georeferenced_entries"],
        )
        == (9367, 79, 1238, 187),
        "PDF inventory",
    )
    require(len(rows("maps.csv")) == 1240 and len(rows("sources.csv")) == 94, "catalogue")
    for layer, n in [
        ("sheet-frames", 332),
        ("graham", 4),
        ("annie", 56),
        ("bittner", 466),
        ("bulkley", 4254),
        ("road-proximity", 2),
    ]:
        features = data(f"{layer}.geojson")["features"]
        require(len(features) == n, layer)
        if layer == "annie":
            require(sum(bool(f["properties"].get("repaired")) for f in features) == 1, "Annie Creek topology")
    checks = rows("calculations.csv")
    require(Counter(row["status"] for row in checks) == {"match": 166, "review": 7}, "calculation totals")
    require(
        {row["case"] for row in checks if row["status"] == "review"}
        == {"57696", "125000", "125098", "125180", "125186", "125231", "125403"},
        "Parsnip sites",
    )
    require(len(rows("parsnip.csv")) == 17, "field sites")
    require(len(rows("kettle-index.csv")) == 6 and len(rows("cowichan.csv")) == 8, "flood reports")
    trials = rows("graham-sensitivity.csv")
    require([int(t["radius_m"]) for t in trials] == [1, 5, 10, 20, 30, 50], "snap distances")
    complete = [
        t for t in trials if t["touches_edge_or_gap"] == "False" and t["lake_inside_m2"] == t["lake_total_m2"]
    ]
    require([t["radius_m"] for t in complete] == ["30", "50"], "full lake selection")
    chosen = complete[0]
    require(
        chosen["lake_inside_m2"] == "138519"
        and float(chosen["land_km2"]) == 2.375655
        and round(100 * float(chosen["map_iou"]), 1) == 97.9,
        "Graham Lake area or printed outline",
    )
    ex = data("examples.json")
    require(
        ex["bittner"]["status"] == {"BARRIER": 4, "POTENTIAL": 3, "PASSABLE": 2, "UNKNOWN": 1},
        "Bittner crossings",
    )
    b = ex["bulkley"]
    require(
        (b["streams"], b["pieces"], b["habitat_streams"], round(sum(b["km"].values()), 1))
        == (2167, 3262, 499, 199.7),
        "Upper Bulkley habitat",
    )
    roads = b["roads_close_to_water"]
    require(roads["table_10_score"] == 1 and round(roads["within_50m_km"], 2) == 6.77, "roads close to water")
    experiment = data("experiment.json")
    require(
        experiment["synthetic"]
        and experiment["raw"]["areaHa"] == 0.511
        and experiment["corrected"]["areaHa"] == 7.6583,
        "road experiment",
    )


def verify_document(output):
    doc = PdfReader(output / "watershed-review.pdf")
    if len(doc.pages) != 9 or [len(page.annotations or []) for page in doc.pages] != [
        1,
        1,
        1,
        1,
        1,
        1,
        7,
        1,
        1,
    ]:
        raise ValueError("Check the review PDF and source links")
    print("Verified the nine-page review, 15 links and case results.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--inputs", type=Path, help="Folder with the two manifests and cached source files")
    group.add_argument(
        "--verify-only",
        action="store_true",
        help="Check existing results without fetching data or recalculating",
    )
    parser.add_argument("--download", action="store_true", help="Try missing public inputs (over 2 GB)")
    args = parser.parse_args()
    if args.verify_only:
        verify(args.output)
    else:
        build(args.inputs.resolve(), args.output.resolve(), args.download)
    verify_document(args.output)
