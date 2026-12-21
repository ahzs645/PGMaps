#!/usr/bin/env python3
"""Compare public ParcelMap BC feature areas with the PGMaps assessment polygons."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from itertools import islice
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from audit_parcels import normalize_pid, polygons

SERVICE = "https://maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_cadastre/MapServer/0/query"
CUTOFFS = (280, 281, 4000, 4050)
NEARBY_METRES = 2
VERIFIED_IDS = {"A0000MQVHB", "D0000GLEQ0", "A0000MQV0F"}


def fetch(pids):
    where = "PARCEL_STATUS='Active' AND PID IN (" + ",".join(f"'{pid}'" for pid in pids) + ")"
    query = urlencode({
        "f": "json",
        "where": where,
        "outFields": "OBJECTID,PID,PLAN_NUMBER,FEATURE_AREA_SQM",
        "returnGeometry": "false",
    })
    with urlopen(f"{SERVICE}?{query}", timeout=15) as response:
        data = json.load(response)
    if "error" in data or data.get("exceededTransferLimit"):
        raise ValueError(data.get("error", "ParcelMap BC returned incomplete attribute rows"))
    return [feature["attributes"] for feature in data["features"]]


def thresholds(area):
    return (area <= 280, area >= 281, area < 4000, area < 4050, area <= 4050)


def audit(assessment, date):
    properties, _, footprints = polygons(assessment)
    assessment_rows = []
    for attrs, footprint in zip(properties, footprints, strict=True):
        area = footprint.area
        if attrs["oid_evbc"] in VERIFIED_IDS or min(abs(area - cutoff) for cutoff in CUTOFFS) <= NEARBY_METRES:
            assessment_rows.append((attrs, area, normalize_pid(attrs.get("pid"))))

    pids = sorted({pid for _, _, pid in assessment_rows if pid})
    if not pids:
        raise ValueError("No usable PIDs in the sample. Use the enriched PGMaps assessment export.")
    batches = [pids[index:index + 25] for index in range(0, len(pids), 25)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        rows = sorted((row for batch in pool.map(fetch, batches) for row in batch), key=lambda row: row["OBJECTID"])
    by_pid = defaultdict(list)
    for row in rows:
        by_pid[row["PID"]].append(row)

    counts = Counter({f"near_{cutoff}_m2": 0 for cutoff in CUTOFFS}, any_cutoff_differs=0)
    examples = {key: [] for key in ("any_cutoff_differs", "verified_examples")}
    for attrs, area, pid in assessment_rows:
        if not pid:
            counts["no_usable_pid"] += 1
            continue
        matching = by_pid.get(pid, [])
        if len(matching) != 1:
            counts["ambiguous_pid" if matching else "no_active_pid_match"] += 1
            continue
        record = matching[0]
        fabric_area = record["FEATURE_AREA_SQM"]
        if not fabric_area or fabric_area <= 0:
            counts["area_missing"] += 1
            continue
        counts["compared"] += 1
        for cutoff in CUTOFFS:
            if min(abs(area - cutoff), abs(fabric_area - cutoff)) <= 1:
                counts[f"near_{cutoff}_m2"] += 1
        row = {
            "assessment_id": attrs["oid_evbc"],
            "address": attrs.get("address"),
            "pid": pid,
            "assessment_m2": round(area, 5),
            "parcelmap_m2": fabric_area,
            "plan_number": record["PLAN_NUMBER"],
        }
        if thresholds(area) != thresholds(fabric_area):
            counts["any_cutoff_differs"] += 1
            examples["any_cutoff_differs"].append(row)
        if attrs["oid_evbc"] in VERIFIED_IDS:
            examples["verified_examples"].append(row)
    examples["any_cutoff_differs"] = list(islice(examples["any_cutoff_differs"], 12))
    return {
        "audit_date": date,
        "parcelmap_source": SERVICE,
        "sample_approach": f"Assessment area within {NEARBY_METRES} m² of a cutoff, plus three verified examples",
        "selected_assessment_records": len(assessment_rows),
        "parcelmap_attribute_rows": len(rows),
        "parcelmap_attribute_sha256": sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest(),
        "assessment_records": len(properties),
        "assessment_geojson_sha256": sha256(assessment.read_bytes()).hexdigest(),
        "comparison_counts": dict(counts),
        "examples": examples,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("assessment", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--date", required=True)
    options = parser.parse_args()
    result = audit(options.assessment, options.date)
    options.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result["comparison_counts"], indent=2))
