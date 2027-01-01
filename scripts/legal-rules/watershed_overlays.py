"""Anonymous area hits for the watershed replay. Requires Python 3 and Shapely 2.
Pass an optional local cache directory. No harvested geometry, place or block identifier
is written to the report. Only public layers are requested. Keep caches outside git.
"""
import json
import sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from shapely import STRtree
from shapely.geometry import shape

AREAS = {
    "Anzac": (1247866, 1103978, 1259128, 1115095),
    "Seebach": (1243956, 1040847, 1266477, 1061298),
    "BivouacAll": (1013124, 1113525, 1027473, 1119854),
    "Moffat": (1323000, 798000, 1347000, 816000),
    "Quesnel": (1254000, 916000, 1278000, 940000),
}
FDU = "WHSE_FOREST_TENURE.FSP_FDU_POLY_SPG"
CLOSURE = "FSP_ID IN (24,828) AND LIFE_CYCLE_STATUS_CODE IN ('APPROVED','PREVIOUS')"
FIELDS = "FSP_ID,FDU_ID,FSP_AMENDMENT_NUMBER,LIFE_CYCLE_STATUS_CODE,AMENDMENT_APPROVAL_DATE,PLAN_START_DATE,PLAN_END_DATE"
# Additional, intentionally date-selected observations check the two published editions.
WINDOWS = {
    "PG26": ((1130000, 950000, 1340000, 1130000), "2025-03-14", "2025-04-27"),
    "QU4": ((1100000, 850000, 1270000, 926000), "2025-06-01", "2025-12-31"),
}
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else None


def fetch(key, layer, where, fields, cap):
    path = CACHE / (key + ".json") if CACHE else None
    if path and path.exists():
        raw = path.read_bytes()
    else:
        params = dict(service="WFS", version="2.0.0", request="GetFeature", typeNames="pub:" + layer,
                      outputFormat="application/json", count=cap, srsName="EPSG:3005",
                      CQL_FILTER=where, propertyName=fields)
        with urlopen("https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params), timeout=120) as response:
            raw = response.read()
    data = json.loads(raw)
    if len(data["features"]) != data["numberMatched"] or (data["features"] and key != "terms" and "3005" not in data["crs"]["properties"]["name"]):
        raise ValueError("Incomplete or misprojected layer " + key)
    if path and not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
    return data["features"]


def index(rows, fields):
    polygons = [shape(row["geometry"]).buffer(0) for row in rows]
    tree = STRtree(polygons)

    def hits(block):
        for i in sorted(tree.query(block)):
            ha = block.intersection(polygons[i]).area / 10000
            if ha > 0:
                yield dict(properties={k: rows[i]["properties"][k] for k in fields.split(",")}, ha=ha)
    return hits


def main():
    fsw_fields = "FSW_TAG,UNIT_NUMBER,LOCAL_NAME,GAZETTED_NAME,LEGISLATION_ACT_NAME,NOTICE_DATE"
    # Include the surrounding districts so exclusions use more than the four example watersheds.
    extent = "950000,720000,1450000,1180000"
    waters = fetch("watersFull", "WHSE_WILDLIFE_MANAGEMENT.WCP_FISH_SENSITIVE_WS_POLY",
                   f"BBOX(GEOMETRY,{extent},'EPSG:3005')", fsw_fields + ",GEOMETRY", 2000)
    waters = [f for f in waters if "FRPA" in (f["properties"]["LEGISLATION_ACT_NAME"] or "").split(";")
              or (f["properties"]["LEGISLATION_ACT_NAME"] or "").strip() == "FRPA"]
    community_fields = "CW_CODE,CW_NAME,CW_DATE_CREATED,CW_STATUS"
    communities = fetch("community", "WHSE_WATER_MANAGEMENT.WLS_COMMUNITY_WS_PUB_SVW",
                        f"BBOX(SHAPE,{extent},'EPSG:3005')", community_fields + ",SHAPE", 1000)
    community_hits = index(communities, community_fields)
    water_hits = index(waters, fsw_fields)
    fish_fields = "STRGC_LAND_RSRCE_PLAN_NAME,LEGAL_FEAT_OBJECTIVE,LEGALIZATION_DATE,LEGAL_FEAT_PROVID"
    fish = fetch("fish", "WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW",
                 "STRGC_LAND_RSRCE_PLAN_NAME='Cariboo Chilcotin Land Use Plan' AND LEGAL_FEAT_OBJECTIVE='Critical Habitat for Fish'",
                 fish_fields + ",GEOMETRY", 5000)
    fish_hits = index(fish, fish_fields)
    all_plans = fetch("terms", FDU, CLOSURE, FIELDS, 100)
    probes = []

    def sample(poly, date, area, plan_hits):
        return dict(area=area, date=date, ha=poly.area / 10000, watershed=list(water_hits(poly)),
                    fish=list(fish_hits(poly)), community=list(community_hits(poly)), plans=list(plan_hits(poly)))

    seen = set()
    for area, bounds in {**AREAS, **{k: v[0] for k, v in WINDOWS.items()}}.items():
        extent = ",".join(map(str, bounds))
        years = "= 2025" if area in WINDOWS else "BETWEEN 2010 AND 2025"
        if area == "BivouacAll":
            years = "BETWEEN 1900 AND 2026"
        rows = fetch(area, "WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP",
                     f"BBOX(SHAPE,{extent},'EPSG:3005') AND HARVEST_START_YEAR_CALENDAR {years}",
                     "VCCB_SYSID,HARVEST_START_DATE,HARVEST_START_YEAR_CALENDAR,SHAPE", 3000)
        plans = fetch("plan" + area, FDU, f"BBOX(GEOMETRY,{extent},'EPSG:3005') AND " + CLOSURE,
                      FIELDS + ",GEOMETRY", 100)
        plan_hits = index(plans, FIELDS)
        for record in rows:
            props = record["properties"]
            if area in WINDOWS:
                _, start, end = WINDOWS[area]
                if not start <= (props["HARVEST_START_DATE"] or "")[:10] <= end:
                    continue
            if props["VCCB_SYSID"] in seen:
                continue
            seen.add(props["VCCB_SYSID"])
            poly = shape(record["geometry"]).buffer(0)
            date = (props["HARVEST_START_DATE"] or "")[:10]
            print(json.dumps(sample(poly, date, area, plan_hits)))

        # Positive controls where the harvest sample contains no confirmed match.
        # Intersect public polygons. Keep hypothetical review dates separate from observations.
        if area in WINDOWS:
            for name, tag, unit, fdu, amendment, date in [
                ("Anzac", "f-7-023", "7", 25016, 26, "2025-04-01"),
                ("Seebach", "f-7-001", "2", 25017, 26, "2025-04-01"),
                ("Troll", None, None, 22051, 4, "2026-12-20"),
            ]:
                if (area == "PG26") != (amendment == 26):
                    continue
                if tag:
                    source = next(f for f in waters if f["properties"]["FSW_TAG"] == tag
                                  and f["properties"]["UNIT_NUMBER"] == unit)
                else:
                    source = next(f for f in communities if f["properties"]["CW_CODE"] == "100.087")
                plan = next(f for f in plans if f["properties"]["FDU_ID"] == fdu
                            and f["properties"]["FSP_AMENDMENT_NUMBER"] == amendment)
                poly = shape(plan["geometry"]).buffer(0).intersection(shape(source["geometry"]).buffer(0))
                if poly.area < 100:
                    raise ValueError("Control no longer overlaps: " + name)
                probes.append(sample(poly, date, name, plan_hits))
    print(json.dumps(dict(probes=probes, horsefly=[{k: f["properties"][k] for k in ["LOCAL_NAME", "UNIT_NUMBER"]}
                                     for f in waters if f["properties"]["FSW_TAG"] == "f-5-001"],
                          terms=[{k: row["properties"][k] for k in FIELDS.split(",")} for row in all_plans])))


if __name__ == "__main__":
    main()
