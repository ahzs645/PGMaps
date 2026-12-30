"""Rebuild Corridor's run-of-river and Call for Power topics.

    /usr/bin/python3 -B scripts/corridor/energy_projects.py /tmp/pgmaps-energy

Needs GDAL/OGR, lxml and pdftotext. Build resources.py energy and solar first.
Use a fresh cache for new editions and verify the dated joins and limits again.
Sources.tsx links the publications. Only selected facts, our classifications and
generalised geography are retained. The BC Hydro documents stay outside the app.
The coordinates and streams contain information licensed under the Open
Government Licence – Canada and Open Government Licence – British Columbia.
"""
import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlencode

from lxml import html
from osgeo import ogr, osr

import resources as source

DOCS = "https://www.bchydro.com/content/dam/BCHydro/customer-portal/documents/corporate/"
SUPPLY = (DOCS + "independent-power-producers-calls-for-power/independent-power-producers/"
          "ipp-supply-list-in-")
APPLICATION = (DOCS + "regulatory-planning-documents/regulatory-filings/epa/"
               "2026-08-07-2025-call-for-power-epa-application.pdf")
PARTICIPANTS = "https://www.bchydro.com/work-with-us/selling-clean-energy/{}-call-for-power/participants.html"
WEST = "https://geocoder.api.gov.bc.ca/addresses.json?addressString=West%20Kelowna%2C%20BC&maxResults=1"

# Manually checked name crosswalk to the 2017 NACEI plant points. Avoid assigning
# one of a group of plants an entire agreement. East Toba and Montrose stay a pair.
PLANTS = {
    "Big Silver - Shovel Creek": ["Big Silver Creek"],
    "Kwoiek Creek Hydroelectric": ["Kwoiek Creek"],
    "Kwalsa Energy": [],
    "Upper Stave Energy": [],
    "Upper Lillooet River": ["Upper Lillooet River"],
    "Miller Creek Power": ["Miller Creek"],
    "Rutherford Creek": ["Rutherford Creek"],
    "Kokish River": ["Kokish River"],
    "East Toba and Montrose": ["East Toba", "Montrose"],
    "Jimmie Creek": ["Jimmie Creek (Upper Toba Valley)"],
    "Pingston Creek": ["Pingston Creek"],
    "Narrows Inlet": [],
    "Mamquam Hydro": ["Mamquam"],
    "Ashlu Creek Water Power": ["Ashlu Creek"],
    "Forrest Kerr Hydroelectric": ["Forrest Kerr"],
    "McLymont Creek": ["McLymont Creek"],
    "Waneta Expansion": ["Waneta Expansion"],
}
# Named watercourses provide local geographic context only. Never connect an
# intake to a station, bridge a gap between reaches or infer an engineering route.
WATERS = {
    "Upper Lillooet River": "Lillooet River",
    "East Toba": "East Toba River",
    "Montrose": "Montrose Creek",
    "Jimmie Creek (Upper Toba Valley)": "Jimmie Creek",
    "Mamquam": "Mamquam River",
    "Forrest Kerr": "Iskut River",
    "Waneta Expansion": "Pend-d'Oreille River",
}


def pdf(key, url):
    return subprocess.check_output(
        ["pdftotext", "-layout", str(source.download(key, url)), "-"], text=True
    )


def supply(key, edition):
    text = pdf(key, SUPPLY + edition + ".pdf")
    assert "As of April 1, 2026" in text, "Review new IPP edition"
    for line in text.splitlines():
        fields = re.split(r"  +", line.replace("Non-Storage Hydro", "  Non-Storage Hydro").strip())
        if len(fields) == 7 and fields[-2].isdigit():
            name, _, town, kind, program, mw, gwh = fields
            yield dict(name=name, town=town, kind=kind, program=program, mw=int(mw), gwh=float(gwh))


def communities():
    points = {t["name"]: t["at"] for t in json.loads((source.OUT / "solar.json").read_text())}
    # One community is absent from the NRCan municipality list.
    result = json.loads(source.download("address.json", WEST).read_bytes())
    west, = result["features"]
    assert west["properties"]["matchPrecision"] == "LOCALITY"
    assert west["properties"]["localityName"] == "West Kelowna"
    assert "A519A56BC2BF44E4A008B33FCF527F61" in result["copyrightLicense"]
    points["West Kelowna"] = west["geometry"]["coordinates"]
    return {k: [round(n, 3) for n in at] for k, at in points.items()}


def awards(year):
    path = source.download(f"p{year % 100}.html", PARTICIPANTS.format(year))
    for row in html.parse(str(path)).xpath('//tr[td[last()]/img[@alt="green checkmark"]]'):
        fields = [" ".join(td.text_content().split()) for td in row]
        if year == 2024:
            _, name, town, kind, mw, _ = fields
        else:
            _, _, _, name, town, mw, kind, _ = fields
        yield name, town.removeprefix("City of "), kind, int(mw)


def future(towns):
    # The 2024 names changed in several cases. Match on a unique combination
    # of published award town, source and MW and retain both names for search.
    records = [r for r in supply("dev.pdf", "development") if r["program"] == "2024 Call for Power"]
    assert len(records) == 10
    rows = []
    for awarded, town, kind, mw in awards(2024):
        entry, = [r for r in records if (r["town"], r["kind"], r["mw"]) == (town, kind, mw)]
        name = entry["name"]
        project = dict(name=name, town=town, at=towns[town], kind=kind, call=2024, mw=mw, gwh=entry["gwh"])
        if name.casefold() != awarded.casefold():
            project["awardedAs"] = awarded
        rows.append(project)
    # Public filing, Table 5 on p.36. Keep its fiscal years intact.
    text = pdf("epa25.pdf", APPLICATION)
    table = text.split("Details of Successful Projects")[-1].split("The remainder of this section")[0]
    for name, town, kind, mw in awards(2025):
        line, = [s for s in table.splitlines() if name.split()[0] in s and re.search(r"\bF3[34]\b", s)]
        numbers = re.search(r"(\d+) +(\d[\d,]*) +F(3[34])\b", line)
        assert numbers and int(numbers[1]) == mw
        rows.append(dict(name=name, town=town, at=towns[town], kind=kind, call=2025, mw=mw,
                         gwh=int(numbers[2].replace(",", "")), fiscal=2000 + int(numbers[3])))
    assert len(rows) == len({r["name"] for r in rows}) == 14
    assert sum(p["mw"] for p in rows) == 2793 and sum(p["gwh"] for p in rows) == 8325
    source.save("future", rows)


def waterways(points):
    # Only named Freshwater Atlas arcs in small windows around matched stations.
    def window(pt):
        x, y = pt
        return f"BBOX(GEOMETRY,{x-.11:.4f},{y-.07:.4f},{x+.11:.4f},{y+.07:.4f},'EPSG:4326')"

    url = (source.WFS + "WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP&count=3000"
           "&propertyName=GNIS_NAME,BLUE_LINE_KEY,LINEAR_FEATURE_ID,DOWNSTREAM_ROUTE_MEASURE,LENGTH_METRE,GEOMETRY&")
    project = osr.CoordinateTransformation(source.projected(4326), source.projected(3005))
    to_geo = osr.CoordinateTransformation(source.projected(3005), source.projected(4326))
    reaches = {}
    for i in range(0, len(points), 3):
        block = list(points.items())[i:i+3]
        boxes = " OR ".join(window(at) for _, at in block)
        params = urlencode(dict(cql_filter=f"GNIS_NAME IS NOT NULL AND ({boxes})"))
        features = source.features(f"water-{i}.json", url + params)
        for plant, at in block:
            centre = ogr.Geometry(ogr.wkbPoint)
            centre.AddPoint_2D(*at)
            centre.Transform(project)
            area = centre.Buffer(5500)
            parts = []
            for f in features:
                props = f["properties"]
                if props["GNIS_NAME"] != WATERS.get(plant, plant):
                    continue
                geom = ogr.CreateGeometryFromJson(json.dumps(f["geometry"]))
                geom.FlattenTo2D()
                geom.Transform(project)
                distance = centre.Distance(geom)
                if distance < 5500:
                    parts.append((distance, props["BLUE_LINE_KEY"], props["DOWNSTREAM_ROUTE_MEASURE"], geom))
            assert parts, "Review missing atlas watercourse near " + plant
            distance, key, _, _ = min(parts, key=lambda p: p[0])
            paths = []
            for _, blue, _, arc in sorted(parts, key=lambda p: p[2]):
                if blue != key:
                    continue
                clipped = arc.Intersection(area)
                for piece in list(clipped) if clipped.GetGeometryName() == "MULTILINESTRING" else [clipped]:
                    if piece.GetGeometryName() != "LINESTRING" or piece.IsEmpty():
                        continue
                    line = piece.Simplify(15)
                    line.Transform(to_geo)
                    points_on_line = [[round(x, 5), round(y, 5)] for x, y in line.GetPoints()]
                    if paths and paths[-1][-1] == points_on_line[0]:
                        paths[-1].extend(points_on_line[1:])
                    else:
                        paths.append(points_on_line)
            print(plant, WATERS.get(plant, plant), key, round(distance), "m", len(paths), "pieces")
            assert paths and all(len(line) >= 2 for line in paths)
            reaches[plant] = dict(name=WATERS.get(plant, plant), key=key, lines=paths)
    return reaches


def rivers(towns):
    rows = [r for r in supply("op.pdf", "operation") if r["kind"] == "Non-Storage Hydro" and r["mw"] >= 30]
    assert len(rows) == 17 and {r["name"] for r in rows} == set(PLANTS)
    assert sum(r["mw"] for r in rows) == 1490
    stations = json.loads((source.OUT / "energy.json").read_text())["stations"]
    locations = {s["name"]: s["at"] for s in stations if s["kind"] == "Hydroelectric"}
    points = {name: locations[name] for names in PLANTS.values() for name in names}
    waters = waterways(points)
    for row in rows:
        names = PLANTS[row["name"]]
        row.pop("kind")
        row["plants"] = [dict(name=n, at=points[n]) for n in names]
        row["at"] = points[names[0]] if names else towns[row["town"]]
        row["streams"] = [waters[n] for n in names]
    source.save("rivers", rows)


if __name__ == "__main__":
    source.CACHE = Path(sys.argv[1]).resolve()
    source.CACHE.mkdir(parents=True, exist_ok=True)
    towns = communities()
    future(towns)
    rivers(towns)
