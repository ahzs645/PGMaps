"""Build a local, minimized replay of public parcels, zoning, exhibits and application classes."""

import argparse
import json
from collections import defaultdict
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path

import shapely
from audit_zoning_exhibits import compare, load, projected
from refresh_parcel_audits import (
    CADASTRE,
    ROOT,
    SERVER,
    SPATIAL,
    ZONING,
    query_layer,
    read,
)

LAYERS = {
    "zones": (ZONING, "ZONECODE"),
    "lots": (CADASTRE, "ParcelID,Zoning,LegalPlanID,LotID,DistrictLotID,CivicAddress"),
    "servicing": (SERVER + "/Administrative_Boundaries/FeatureServer/5", "Class"),
    "ocp-land-use": (
        SERVER + "/Official_Community_Plan_2025/FeatureServer/53",
        "Land_Use",
    ),
}
for key, number in (
    ("flood", 51),
    ("wildfire", 48),
    ("slopes", 47),
    ("groundwater", 50),
    ("riparian", 52),
):
    LAYERS[key] = (
        SERVER + "/Official_Community_Plan_2025/FeatureServer/" + str(number),
        "OBJECTID",
    )
APPS = "https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/"


def digest(rows):
    return sha256(
        json.dumps(rows, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def applications(service):
    url = APPS + service + "/query"
    count = json.loads(read(url, where="1=1", f="json", returnCountOnly="true"))[
        "count"
    ]
    rows = []
    for offset in range(0, count, 1000):
        data = json.loads(
            read(
                url,
                f="geojson",
                where="1=1",
                outSR=4326,
                orderByFields="ESRI_OID",
                outFields="ESRI_OID,Type,Status,DateCompleted,Address,StreetName",
                resultOffset=offset,
                resultRecordCount=1000,
            )
        )
        rows.extend(data["features"])
    if len(rows) != count or len({r["properties"]["ESRI_OID"] for r in rows}) != count:
        raise ValueError("Application pagination changed")
    return rows, {"url": url, "records": count, "ordered_feature_sha256": digest(rows)}


def source(folder, key, fetch, reuse):
    path = folder / (key + ".json")
    if not reuse or not path.exists():
        features, metadata = fetch()
        path.write_text(json.dumps({"features": features, "metadata": metadata}))
    data = load(path)
    if digest(data["features"]) != data["metadata"]["ordered_feature_sha256"]:
        raise ValueError("Cache changed: " + key)
    print(key, len(data["features"]), flush=True)
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument(
        "--reuse",
        action="store_true",
        help="Replay an explicitly saved public snapshot",
    )
    args = parser.parse_args()
    folder = args.folder.resolve()
    if folder == ROOT or ROOT in folder.parents:
        parser.error("Use a separate folder outside the checkout")
    folder.mkdir(parents=True, exist_ok=True)
    data = {
        k: source(folder, k, lambda params=params: query_layer(*params), args.reuse)
        for k, params in LAYERS.items()
    }
    for key, endpoint in (
        ("permit", "Building_Permit_Applications/FeatureServer/3"),
        ("subdivision", "Subdivision_Permits/FeatureServer/2"),
        ("planning", "Current_Planning_Applications/FeatureServer/1"),
    ):
        data[key] = source(
            folder,
            key + "-address",
            lambda endpoint=endpoint: applications(endpoint),
            args.reuse,
        )
    lots, zones = data["lots"]["features"], data["zones"]["features"]
    parcels = projected(lots)
    rows = []
    for lot, polygon in zip(lots, parcels, strict=True):
        v = lot["properties"]
        pid = v["ParcelID"] or ""
        rows.append(
            {
                "pid": pid if pid.isdecimal() and len(pid) == 9 else None,
                "area": round(polygon.area, 2),
                "field": sorted(
                    {s.strip() for s in (v["Zoning"] or "").split(";") if s.strip()}
                ),
                "layers": {},
            }
        )
    for key, (_, field) in LAYERS.items():
        if key == "lots":
            continue
        features = data[key]["features"]
        pieces, parents = shapely.get_parts(projected(features), return_index=True)
        tree = shapely.STRtree(pieces)
        for index, lot in enumerate(parcels):
            parts = defaultdict(list)
            for i in tree.query(lot, predicate="intersects"):
                label = (
                    features[parents[i]]["properties"].get(field)
                    if field != "OBJECTID"
                    else key
                )
                parts[label or "unclassified"].append(
                    lot.intersection(tree.geometries[i])
                )
            areas = {
                label: round(shapely.union_all(pieces).area, 2)
                for label, pieces in sorted(parts.items())
            }
            rows[index]["layers"][key] = {
                label: a for label, a in areas.items() if a > 0.01
            }
        print("intersected", key, flush=True)
    addresses = defaultdict(list)
    for i, lot in enumerate(lots):
        address = " ".join((lot["properties"]["CivicAddress"] or "").upper().split())
        if address:
            addresses[address].append(i)
    apps = []
    for key in ("permit", "subdivision", "planning"):
        for item in data[key]["features"]:
            props = item["properties"]
            address = " ".join(
                (str(props["Address"] or "") + " " + (props["StreetName"] or ""))
                .upper()
                .split()
            )
            indices = (
                addresses.get(address, [])
                if props["Address"] and props["StreetName"]
                else []
            )
            apps.append(
                {
                    "source": key,
                    "kind": props["Type"],
                    "status": props["Status"],
                    "completed": props["DateCompleted"],
                    "parcel": int(indices[0]) if len(indices) == 1 else None,
                }
            )
    audit = compare(load(SPATIAL / "prince-george-zoning-exhibits.json"), lots, zones)
    for entry in audit:
        del entry["currentCityParcels"]
    results = {
        "built": datetime.now(UTC).isoformat(),
        "sources": {k: v["metadata"] for k, v in data.items()},
        "parcels": rows,
        "applications": apps,
        "exhibits": audit,
    }
    (folder / "replay.json").write_text(json.dumps(results))
    print(
        "replay",
        len(rows),
        "parcels",
        len(apps),
        "applications",
        len(audit),
        "exhibits",
    )


if __name__ == "__main__":
    main()
