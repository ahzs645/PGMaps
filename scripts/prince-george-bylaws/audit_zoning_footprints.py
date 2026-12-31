"""Change only the footprint on flagged records. Output aggregate counts, never PIDs."""

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path

import shapely
from audit_parcels import normalize_pid, overlap_by_zone
from audit_zoning_exhibits import load, projected
from cadastre import cadastral_pid
from sample_municipal import digest


def audit(assessment, replay, queue):
    sample, work = load(replay), load(queue)
    if work["sourceFile"] != sha256(replay.read_bytes()).hexdigest():
        raise ValueError("Wrong replay for this queue")

    def features(key):
        rows = load(replay.with_name(key + ".json"))["features"]
        source = sample["sources"][key]
        if len(rows) != source["records"] or digest(rows) != source["ordered_feature_sha256"]:
            raise ValueError("Input changed: " + key)
        return rows

    lots, zones = features("lots"), features("zones")
    shapes = projected(zones)
    tree = shapely.STRtree(shapes)
    labels = [z["properties"] for z in zones]
    by_pid = defaultdict(list)
    records = load(assessment)["features"]
    for record in records:
        pid = normalize_pid(record["properties"].get("pid"))
        if pid:
            by_pid[pid].append(record)
    if not by_pid:
        raise ValueError("Use the enriched PGMaps assessment export with PIDs")
    city = Counter(cadastral_pid(lot["properties"]["ParcelID"]) for lot in lots)
    differences = work["discrepanciesByFeature"]
    if len({d["feature"] for d in differences}) != len(differences):
        raise ValueError("Duplicate review rows")

    def classify(row):
        i = row["feature"]
        pid = cadastral_pid(lots[i]["properties"]["ParcelID"])
        parcel = sample["parcels"][i]
        if pid != row["pid"] or parcel["pid"] != pid:
            raise ValueError("Check the PID extraction version")
        mapped = sorted(k for k, v in parcel["layers"]["zones"].items()
                        if v > max(5, parcel["area"] * .01))
        if mapped != row["mapped"] or parcel["field"] != row["attribute"] or parcel["field"] == mapped:
            raise ValueError("Queue does not match replay")
        if not pid:
            return "noNumericPid"
        if city[pid] != 1:
            return "multipleCityRecords"
        if not by_pid[pid]:
            return "noAssessmentMatch"
        if len(by_pid[pid]) != 1:
            return "multipleAssessmentRecords"
        parcel_shape = projected(by_pid[pid])[0]
        parts = overlap_by_zone(parcel_shape, tree, shapes, labels)
        codes = sorted(k for k, v in parts.items()
                       if shapely.union_all(v).area > max(5, parcel_shape.area * .01))
        if codes == mapped:
            return "sameAsCityFootprint"
        if codes == parcel["field"]:
            return "sameAsCadastralField"
        return "differentFromBoth"

    return {
        "sourceFile": work["sourceFile"],
        "assessmentSha256": sha256(assessment.read_bytes()).hexdigest(),
        "assessmentRecords": len(records),
        "differencesChecked": len(differences),
        "result": dict(Counter(map(classify, differences))),
        "method": "One record per PID in both sources. Same City zoning polygons, assessment footprint instead of City footprint. No legal determination.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("assessment", "replay", "queue"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    print(json.dumps(audit(args.assessment, args.replay, args.queue), indent=2))
