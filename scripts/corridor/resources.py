"""Rebuild the small BC resource views from their public source registers.

Run with Python 3.11+, Node 22.21+ and GDAL (osgeo with SHP & XLSX support):
    python3 scripts/corridor/resources.py /tmp/pgmaps-resources

The cache is outside the app. Use an empty one to refresh and check the source
edition, dates, join counts and tests before publishing a new edition. Only
selected fields and generalised geometry belong in the generated assets.

Contains information licensed under the Open Government Licence – Canada
(Natural Resources Canada, North American Cooperation on Energy Information,
NTS BC Coastline Polygons), and the Open Government Licence – British
Columbia (BC Geological Survey, BC Wildfire Service, RESULTS openings,
BC Transmission Lines and BC Dams). Catalogue IDs and limits in Sources.tsx.
"""

import csv
import io
import json
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from osgeo import ogr, osr

ogr.UseExceptions()
osr.UseExceptions()
CACHE: Path
OUT = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/corridor/output/resources"
FTP = "https://ftp.maps.canada.ca/pub/"
NRCAN = "https://maps-cartes.services.geo.ca/server_serveur/rest/services/NRCan/"
WFS = ("https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0"
       "&request=GetFeature&outputFormat=json&srsName=EPSG:4326&typeNames=pub:")
BC = "British Columbia"
quote = urllib.parse.quote


def response(url):
    return urllib.request.urlopen(url, timeout=180)


def download(key, url, limit=None):
    file = CACHE / key
    if not file.exists():
        print("Reading", key, flush=True)
        with response(url) as stream:
            payload = stream.read(limit + 1) if limit is not None else stream.read()
            if limit is not None and len(payload) > limit:
                raise ValueError(f"Oversized response for {key}")
            file.write_bytes(payload)
    if limit is not None and file.stat().st_size > limit:
        raise ValueError(f"Oversized cache for {key}")
    return file


def features(key, url, limit=None):
    data = json.loads(download(key, url, limit).read_bytes())
    rows = data["features"]
    if "numberMatched" in data:
        assert len(rows) == int(data["numberMatched"]), "Unexpected WFS pagination"
    assert not data.get("exceededTransferLimit")
    return rows


def arcgis(key, layer, where="1=1", fmt="json"):
    # The shared ArcGIS reader handles error bodies, pagination and count validation.
    file = CACHE / ("arc-" + key + ".json")
    if not file.exists():
        print("Reading", key, flush=True)
        script = """
          import { readArcgisLayer, replaceSnapshot } from './vendor/bcdatamapper/datascrapers/lib/arcgis-layer.mjs'
          const [url, where, f, path] = process.argv.slice(1)
          const data = await readArcgisLayer(url, { params: { where, f, outFields: '*', outSR: '4326' } })
          await replaceSnapshot(path, data)
        """
        subprocess.run(["node", "--use-env-proxy", "--use-system-ca", "--input-type=module",
                        "-e", script, NRCAN + layer + "/MapServer/0", where, fmt, str(file)],
                       cwd=Path(__file__).resolve().parents[2], check=True)
    return json.loads(file.read_bytes())["features"]


def save(name, data):
    file = OUT / (name + ".json")
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    if not file.exists() or file.read_text(encoding="utf8") != payload:
        pending = file.with_suffix(".json.partial")
        pending.write_text(payload, encoding="utf8")
        pending.replace(file)
    print(file.name, file.stat().st_size, "bytes", flush=True)


def shape(key, path, layer=None):
    file = download(key, FTP + path)
    entry = next(p for p in zipfile.ZipFile(file).namelist() if p.lower().endswith(".shp")
                 and (layer is None or p.endswith(layer + ".shp")))
    db = ogr.Open(f"/vsizip/{file}/{entry}")
    return [row.items() for row in db.GetLayer(0)]


def boundary():
    # Generalised land silhouette for the province overview only.
    polygons = features("nts.json", WFS.replace("4326", "3005") +
                        "WHSE_BASEMAPPING.NTS_BC_COASTLINE_POLYS_125M&count=10000"
                        "&sortBy=OBJECTID&propertyName=OBJECTID,QCST_TAG,AREA,GEOMETRY")
    reverse = osr.CoordinateTransformation(projected(3005), projected(4326))
    mask = []
    for record in polygons:
        item = record["properties"]
        if item["QCST_TAG"] not in ("MAINLAND", "ISLAND") or item["AREA"] < 100_000_000:
            continue
        coast = ogr.CreateGeometryFromJson(json.dumps(record["geometry"])).Simplify(1200)
        coast.Transform(reverse)
        pieces = [coast] if coast.GetGeometryName() == "POLYGON" else list(coast)
        for piece in pieces:
            if not piece.IsEmpty():
                ring = [[round(x, 4), round(y, 4)] for x, y in piece.GetGeometryRef(0).GetPoints()]
                mask.append(ring)
    save("province", sorted(mask, key=len, reverse=True))


def mining():
    path = ("nrcan_rncan/Mining-industry_Industrie-miniere/900A_and_top_100/SHP/"
            "900A_75th_2025_shape.zip")
    table = []
    for layer in ("ProducingMines", "MetalWorks"):
        for row in shape("mines.zip", path, layer):
            if row["PROVINCE_E"] != BC or row["OPERATIO_E"] == "Metal Shredder":
                continue
            name = row["NAME_E"]
            x, y = row["LONGITUDE"], row["LATITUDE"]
            site = dict(name=name, at=[x, y], owner=row["OWNER_E"])
            if layer == "ProducingMines":
                # Bedrock intersecting this published point only, not a mine footprint.
                query = quote(f"INTERSECTS(GEOMETRY,SRID=4326;POINT({x} {y}))")
                units = features(f"rock-{name}.json", WFS +
                                 "WHSE_MINERAL_TENURE.GEOL_BEDROCK_UNIT_POLY_SVW"
                                 "&propertyName=UNIT,ROCK_TYPE_DESCRIPTION,ROCK_CLASS,"
                                 "TECTONIC_ASSEMBLAGE_NAME,MINIMUM_AGE_NAME,MAXIMUM_AGE_NAME"
                                 "&cql_filter=" + query)
                product = row["PRD_DESC_E"]
                category = {"Coal": "coal", "Industrial minerals": "industrial",
                            "Precious metals": "precious"}.get(row["PRODUCT_E"])
                if not category:
                    assert "copper" in product.lower()
                    category = "copper"
                site.update(kind=category, product=product, facility=row["FACILITY_E"],
                            town=row["CITY_E"], geology=units[0]["properties"]["ROCK_CLASS"] if len(units) == 1 else None,
                            rock=" / ".join(u["properties"]["UNIT"] for u in units))
            else:
                site.update(kind="smelter", product=row["PRODUCT_E"], facility=row["FAC_TYPE_E"])
            table.append(site)
    projects = arcgis("projects", "900A_and_top_100_en", fmt="geojson")
    assert len(projects) == 100
    for feature in projects:
        row = feature["properties"]
        if row["province_en"] == BC:
            table.append(dict(name=row["project_name"], at=[row["longitude"], row["latitude"]],
                              kind="exploration", product=row["commodity_group_en"]))
    assert len({row["name"] for row in table}) == len(table)
    save("mines", sorted(table, key=lambda row: row["name"]))


def projected(srid):
    ref = osr.SpatialReference()
    ref.ImportFromEPSG(srid)
    ref.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return ref


def transmission():
    return features("gridall", WFS + "WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP"
                     "&startIndex=0&count=4000&sortBy=OBJECTID"
                     "&propertyName=OBJECTID,TRANSMISSION_LINE_ID,SOURCE_DATE,FEATURE_LENGTH_M,SHAPE")


def grid():
    lines = transmission()
    forward = osr.CoordinateTransformation(projected(4326), projected(3005))
    reverse = osr.CoordinateTransformation(projected(3005), projected(4326))
    paths = []
    for row in lines:
        shape = ogr.CreateGeometryFromJson(json.dumps(row["geometry"]))
        shape.Transform(forward)
        simple = shape.Simplify(220)  # metres in BC Albers
        simple.Transform(reverse)
        pieces = [simple] if simple.GetGeometryName() == "LINESTRING" else list(simple)
        for piece in pieces:
            path = [[round(x, 5), round(y, 5)] for x, y in piece.GetPoints()]
            if path and len(set(map(tuple, path))) > 1:
                paths.append(path)
    # Length comes from the source features, never from the simplified rendering.
    save("grid", dict(km=round(sum(r["properties"]["FEATURE_LENGTH_M"] for r in lines) / 1000),
                      count=len(lines), paths=paths))


def energy():
    path = "nacei_cnaie/energy_infrastructure/PowerPlants"
    plants = {}
    # The two catalogues overlap. The British Columbia duplicate names have identical records.
    for file, suffix in (("power.zip", "AllGE100MW"), ("green.zip", "RenewGE1MW")):
        for row in shape(file, path + suffix + "_NorthAmerica_201708_SHP.zip"):
            if row["StateProv"] == BC:
                assert plants.setdefault(row["Facility"], row) == row
    stations = [
        dict(name=r["Facility"], at=[round(r["Longitude"], 5), round(r["Latitude"], 5)],
             town=r["City"], kind=r["PrimSource"], mw=r["Total_MW"], operator=r["Operator"], period=r["Period"])
        for r in plants.values()
    ]
    db = ogr.Open(str(download("wind.xlsx", FTP +
                              "nrcan_rncan/Wind-energy_Energie-eolienne/wind_turbines_database/"
                              "Wind_Turbine_Database_en.xlsx")))
    turbines = []
    for row in db.GetLayerByName("WTD"):
        if row["Province_Territory"] == BC:
            turbines.append(dict(name=row["Turbine Identifier"], project=row["Project Name"],
                                 at=[round(row["Longitude"], 6), round(row["Latitude"], 6)],
                                 kw=int(row["Turbine Rated Capacity (kW)"]), rotor=row["Rotor Diameter (m)"],
                                 hub=int(row["Hub Height (m)"]), model=row["Manufacturer"] + " " + row["Model"],
                                 year=int(row["Commissioning"])))
    features_ = features("damsall", WFS + "WHSE_WATER_MANAGEMENT.WRIS_DAMS_PUBLIC_SVW"
                         "&count=1000&sortBy=OBJECTID&propertyName=OBJECTID,WRIS_DP_SYSID,DAM_NAME,DAM_TYPE,"
                         "DAM_HEIGHT,CREST_LENGTH,COMMISSIONED_YEAR,GEOMETRY&cql_filter=" +
                         quote("DAM_HEIGHT>=15 AND DAM_OPERATION_CODE='Active'"))
    dams = []
    for f in features_:
        r = f["properties"]
        line = ogr.CreateGeometryFromJson(json.dumps(f["geometry"]))
        middle = line.Value(line.Length() / 2)
        dams.append(dict(id=r["WRIS_DP_SYSID"], name=r["DAM_NAME"].title(),
                         at=[round(x, 5) for x in middle.GetPoint()[:2]], height=r["DAM_HEIGHT"],
                         crest=r["CREST_LENGTH"] or None, kind=r["DAM_TYPE"], year=r["COMMISSIONED_YEAR"]))
    save("energy", dict(stations=sorted(stations, key=lambda v: -v["mw"]), turbines=turbines,
                        dams=sorted(dams, key=lambda v: -v["height"])))


def solar():
    # Distance is to any mapped line in BC Albers. Never infer a connection,
    # voltage, buildable area or generation at a municipality marker.
    lines = transmission()
    project = osr.CoordinateTransformation(projected(4326), projected(3005))
    routes = []
    for row in lines:
        route = ogr.CreateGeometryFromJson(json.dumps(row["geometry"]))
        route.Transform(project)
        routes.append((route.GetEnvelope(), route))

    def distance(x, y):
        point = ogr.Geometry(ogr.wkbPoint)
        point.AddPoint_2D(x, y)
        point.Transform(project)
        x, y = point.GetX(), point.GetY()
        best = float('inf')
        for (x0, x1, y0, y1), route in routes:
            if x0 - best <= x <= x1 + best and y0 - best <= y <= y1 + best:
                best = min(best, point.Distance(route))
        return round(best)

    values = {}
    for period in range(1, 14):
        query = ("Province='British Columbia' AND Variable='Photovoltaic potential (kWh/kWp)'"
                 " AND Orientation='South-facing with latitude tilt' AND time=" + str(period))
        data = arcgis("sun-period-" + str(period), "PPSRMC_CEPESPC_EN", query)
        assert len(data) == 365
        for f in data:
            row = f["attributes"]
            x, y = f["geometry"]["x"], f["geometry"]["y"]
            periods = values.setdefault((row["Municipality"], x, y), [])
            assert len(periods) == period - 1 and row["time"] == period
            periods.append(int(row["Value"]))
    assert all(len(s) == 13 for s in values.values())
    save("solar", [dict(name=name, at=[round(x, 5), round(y, 5)], metres=distance(x, y),
                        monthly=s[:12], annual=s[12]) for (name, x, y), s in sorted(values.items())])


def fires():
    # The two bands together exceed the WFS page size. Validate disjoint
    # fire identities before publishing either immutable register.
    url = (WFS + "WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_INCIDENTS_SP"
           "&startIndex=0&count=10000&sortBy=OBJECTID&propertyName=OBJECTID,FIRE_ID,FIRE_NUMBER,"
           "FIRE_YEAR,FIRE_CAUSE,IGNITION_DATE,FIRE_OUT_DATE,INCIDENT_NAME,GEOGRAPHIC_DESCRIPTION,"
           "LATITUDE,LONGITUDE,CURRENT_SIZE&cql_filter=")
    seen = set()
    outputs = {}
    for small, name in ((False, "fires"), (True, "fire/small-incidents")):
        band = "CURRENT_SIZE>=10 AND CURRENT_SIZE<100" if small else "CURRENT_SIZE>=100"
        query = quote("FIRE_TYPE='Fire' AND FIRE_YEAR BETWEEN 1950 AND 2025 AND " + band)
        rows = features("incidents-1950-2025-" + ("small" if small else "large"), url + query, 5 * 1024**2)
        if not rows or len(rows) >= 10000:
            raise ValueError("Empty or capped BCWS incident band")
        data = []
        for f in rows:
            r = f["properties"]
            key = (r["FIRE_YEAR"], r["FIRE_NUMBER"])
            if key in seen or not key[1] or not 1950 <= key[0] <= 2025:
                raise ValueError("Invalid BCWS incident key")
            seen.add(key)
            area = r["CURRENT_SIZE"]
            if area is None or area < 10 or (area < 100) != small:
                raise ValueError("Unexpected incident size")
            if not (-141 <= r["LONGITUDE"] <= -110 and 47 <= r["LATITUDE"] <= 61):
                raise ValueError("Check BCWS incident location")
            data.append([*key, r["LONGITUDE"], r["LATITUDE"],
                         r["INCIDENT_NAME"] or r["GEOGRAPHIC_DESCRIPTION"], r["FIRE_CAUSE"],
                         area, (r["IGNITION_DATE"] or "")[:10], (r["FIRE_OUT_DATE"] or "")[:10]])
        outputs[name] = sorted(data, key=lambda r: (r[0], -r[6], r[1]))
    for name, data in outputs.items():
        save(name, data)


def logged():
    fields = ("OPENING_ID,MAPSHEET,DENUDATION_1_COMPLETION_DATE,PLANTING_1_COMPLETION_DATE,"
              "PLANTING_1_TREATMENT_AREA,OPENING_GROSS_AREA,PREV_AGE_CLASS_CODE,GENERALIZED_BGC_ZONE_CODE")
    query = quote("DENUDATION_1_DISTURBANCE_CODE='L' AND DENUDATION_1_COMPLETION_DATE IS NOT NULL")
    url = WFS + "WHSE_FOREST_VEGETATION.RSLT_OPENING_SVW&count=10000&sortBy=OPENING_ID&propertyName=" + fields
    url += "&cql_filter=" + query
    probe = json.loads(download("logging-count", url.replace("count=10000", "count=1")).read_bytes())
    total = int(probe["numberMatched"])
    seen = set()
    for offset in range(0, total, 10000):
        path = CACHE / f"rows{offset}.json"
        if not path.exists():
            print("Reading openings", offset, flush=True)
            with response(url.replace("outputFormat=json", "outputFormat=csv") + "&startIndex=" + str(offset)) as raw:
                reader = csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8"))
                rows = [{k: item[k] for k in fields.split(",")} for item in reader]
                assert len(rows) == min(10000, total - offset)
                path.write_text(json.dumps(rows))
        for row in json.loads(path.read_bytes()):
            assert row["OPENING_ID"] not in seen
            seen.add(row["OPENING_ID"])
            yield row
    assert len(seen) == total


def harvest():
    # Each opening contributes once to the completion year of the first L
    # record, and at most once to a separate first-planting year series.
    by_sheet = defaultdict(lambda: defaultdict(lambda: [0.0] * 6))
    zones = defaultdict(Counter)
    missing = Counter()
    for row in logged():
        sheet = row["MAPSHEET"].strip().upper().zfill(7)
        year = int(row["DENUDATION_1_COMPLETION_DATE"][:4])
        if not re.fullmatch(r"(?:08|09|10|11)[234][A-P](?:0(?:0[1-9]|[1-9]\d)|100)", sheet):
            missing["sheet"] += 1
            continue
        if not row["OPENING_GROSS_AREA"]:
            missing["area"] += 1
            continue
        area = float(row["OPENING_GROSS_AREA"])
        rec = by_sheet[sheet][year]
        rec[0] += 1
        rec[1] += area
        age = row["PREV_AGE_CLASS_CODE"]
        if age in set("123456789"):
            rec[4] += area
            if age in ("8", "9"):
                rec[5] += area
        if zone := row["GENERALIZED_BGC_ZONE_CODE"]:
            zones[sheet][zone] += 1
        if date := row["PLANTING_1_COMPLETION_DATE"]:
            planted = int(date[:4])
            if planted < year or not row["PLANTING_1_TREATMENT_AREA"]:
                missing["planting"] += 1
                continue
            plant = by_sheet[sheet][planted]
            plant[2] += 1
            plant[3] += float(row["PLANTING_1_TREATMENT_AREA"])
    data = []
    for sheet, years in sorted(by_sheet.items()):
        zone = zones[sheet].most_common(1)[0][0] if zones[sheet] else None
        records = []
        for year, counts in sorted(years.items()):
            assert 1900 <= year <= 2026 and all(v >= 0 for v in counts)
            # Hectares in tenths, with rounding only after grouping.
            records.append([year, *[int(v) if i in (0, 2) else round(v * 10) for i, v in enumerate(counts)]])
        data.append([sheet, zone, records])
    print(len(data), "mapsheets. Exclusions:", missing)
    save("harvest", dict(cells=data, missing=missing))


if __name__ == "__main__":
    steps = (boundary, mining, energy, grid, solar, fires, harvest)
    names = {step.__name__ for step in steps}
    if len(sys.argv) < 2 or not set(sys.argv[2:]).issubset(names):
        sys.exit("Usage: resources.py CACHE_DIR [" + "|".join(sorted(names)) + " …]")
    CACHE = Path(sys.argv[1]).resolve()
    CACHE.mkdir(parents=True, exist_ok=True)
    for step in steps:
        if len(sys.argv) == 2 or step.__name__ in sys.argv[2:]:
            step()
