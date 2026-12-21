#!/usr/bin/env python3
"""Replay published exhibit and transit screens against the public sources."""
import argparse
from datetime import datetime, timezone
import gzip
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode
from urllib.request import urlopen
from zoneinfo import ZoneInfo

import shapely
from shapely.geometry import Point, shape

from audit_six_unit_transit import audit
from audit_zoning_exhibits import ALBERS, compare, load, projected
from cadastre import cadastral_pid
from parcel_archive import append_observation


ROOT = Path(__file__).resolve().parents[2]
SPATIAL = ROOT / "packages/legal-rules/spatial"
RESEARCH = ROOT / "docs/research/prince-george-bylaws"
SERVER = "https://gishub.princegeorge.ca/server/rest/services/GroupMapServices"
CADASTRE = SERVER + "/Cadastre/FeatureServer/6"
ZONING = SERVER + "/Land_Use_Planning/FeatureServer/1"
GTFS = "https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=22"


def read(url, **params):
    with urlopen(url + ("?" + urlencode(params) if params else ""), timeout=60) as response:
        return response.read()


def query_layer(url, fields, moment=None):
    historical = {"historicMoment": int(moment.timestamp() * 1000)} if moment is not None else {}
    count = json.loads(read(url + "/query", f="json", where="1=1", returnCountOnly="true", **historical))["count"]
    features = []
    for offset in range(0, count, 1000):
        page = json.loads(read(
            url + "/query", f="geojson", where="1=1", outSR=4326, resultOffset=offset, resultRecordCount=1000,
            outFields="OBJECTID" if fields == "OBJECTID" else "OBJECTID," + fields, orderByFields="OBJECTID", **historical,
        ))
        features.extend(page["features"])
    ids = {feature["properties"]["OBJECTID"] for feature in features}
    if len(ids) != count or len(features) != count:
        raise ValueError(f"Source changed during pagination: {url}")
    version = sha256(json.dumps(features, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    return features, {"url": url, "ordered_feature_sha256": version, "records": count, **historical}


def candidate_overlaps(candidates, parcels, eligible):
    """Map provisional transit results; the frequency screen alone cannot establish eligibility."""
    if not candidates:
        return {"candidate_parcels": [], "candidate_schedule_k_overlaps": 0}
    index = shapely.STRtree(projected(parcels))
    result = {}
    for stop in candidates:
        point = Point(ALBERS.transform(*stop["coordinates"]))
        for i in index.query(point, predicate="dwithin", distance=400):
            parcel = index.geometries[i]
            pid = cadastral_pid(parcels[i]["properties"]["ParcelID"])
            if not pid or not 281 <= parcel.area <= 4050:
                continue
            row = result.setdefault(pid, {"stop_ids": set(), "schedule_k_m2": 0})
            row["stop_ids"].add(stop["stop_id"])
            overlap = parcel.intersection(eligible).area
            row["schedule_k_m2"] = round(max(row["schedule_k_m2"], overlap), 2)
    return {
        "candidate_parcels": [{"pid": pid, **row, "stop_ids": sorted(row["stop_ids"])}
                              for pid, row in sorted(result.items())],
        "candidate_schedule_k_overlaps": sum(row["schedule_k_m2"] > 0 for row in result.values()),
    }


def material_by_zoning(rows):
    return {(row["number"], row["expected"], code) for row in rows for code in row["differentCodesBeyondEdgeMargin"]}


def run(output, archive=None):
    parcels, cadastre_version = query_layer(CADASTRE, "ParcelID,Zoning,LegalPlanID,LotID,DistrictLotID,CivicAddress")
    cadastre_version["observedAt"] = datetime.now(timezone.utc).isoformat()
    zones, zoning_version = query_layer(ZONING, "ZONECODE")
    zoning_version["observedAt"] = datetime.now(timezone.utc).isoformat()
    if archive is not None:
        observation = append_observation(
            archive, parcels, zones, cadastre_version, zoning_version, zoning_version["observedAt"],
        )
        print(f"Parcel archive observation {observation['observedAt']}" if observation else "Parcel archive layers unchanged")
    exhibit_path = SPATIAL / "prince-george-zoning-exhibits.json"
    results = compare(load(exhibit_path), parcels, zones)
    before = material_by_zoning(load(RESEARCH / "zoning-exhibits-audit.json")["exhibits"])
    after = material_by_zoning(results)
    with TemporaryDirectory() as work:
        path = Path(work) / "prince-george.zip"
        path.write_bytes(read(GTFS))
        transit = audit(path)
    local_date = datetime.now(ZoneInfo("America/Vancouver")).date().isoformat()
    transit["covers_check_date"] = transit["start"] <= local_date <= transit["end"]
    schedule_path = SPATIAL / "prince-george-schedule-k.geojson.gz"
    with gzip.open(schedule_path, "rt", encoding="utf-8") as source:
        schedule = json.load(source)
    eligible = shapely.union_all([
        shapely.make_valid(shapely.transform(shape(feature["geometry"]), ALBERS.transform, interleaved=False))
        for feature in schedule["features"] if feature["properties"]["kind"] == "eligible"
    ])
    candidates = candidate_overlaps(transit["possible_boardable_candidates"], parcels, eligible)
    report = {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "sources": {"city_cadastre": cadastre_version, "city_zoning": zoning_version, "bc_transit": GTFS,
                    "exhibits_sha256": sha256(exhibit_path.read_bytes()).hexdigest(),
                    "schedule_k": {"url": schedule["source"]["url"], "sha256": sha256(schedule_path.read_bytes()).hexdigest()}},
        "zoning": {"new_material_differences": sorted(after - before),
                   "material_differences_no_longer_seen": sorted(before - after), "exhibits": results},
        "transit": {**transit, **candidates},
    }
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(f"Prince George parcel source checks at {report['checked_at']}")
    print(f"\n- Compared {len(results)} exhibit footprints using {cadastre_version['records']} City parcels.")
    print(f"- Cadastre fingerprint `{cadastre_version['ordered_feature_sha256']}`")
    print(f"- Zoning fingerprint `{zoning_version['ordered_feature_sha256']}`")
    print(f"- Material zoning differences added: {len(after - before)}. No longer seen: {len(before - after)}.")
    for number, expected, actual in sorted(after):
        print(f"  - Bylaw {number} specifies {expected}. City GIS shows {actual} in the reviewed interior.")
    print(f"- BC Transit feed `{transit['feed_version']}` · {len(transit['possible_boardable_candidates'])} provisional route-stop pairs.")
    if not transit["covers_check_date"]:
        print(f"- Review feed coverage. The downloaded service calendar runs {transit['start']} through {transit['end']}.")
    print(f"- {len(candidates['candidate_parcels'])} provisional catchment parcels · {candidates['candidate_schedule_k_overlaps']} Schedule K overlaps.")
    print(f"- Schedule K fingerprint `{report['sources']['schedule_k']['sha256']}`")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--archive", type=Path)
    args = parser.parse_args()
    run(args.output, args.archive)
