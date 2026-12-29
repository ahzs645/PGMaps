"""Build the corridor twin's replays from public records. See docs/corridor-twin.md.

    pip install -r scripts/corridor/requirements-twin.txt
    python scripts/corridor/twin.py fetch CACHE   # about 250 MB, mostly the CWFIS hotspot archive
    python scripts/corridor/twin.py build CACHE   # writes src/pages/dev-corridor/twin/data
    python scripts/corridor/twin.py images CACHE  # cuts the Sentinel-2 chips

Nothing here is estimated: every number written is a published reading, or a
distance measured between two published shapes.
"""

import argparse
import csv
import io
import json
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import pyproj
import shapely
from shapely.geometry import LineString, MultiPoint, Point, box, shape
from shapely.ops import linemerge, substring, unary_union

OUT = Path(__file__).resolve().parents[2] / "src/pages/dev-corridor/twin/data"
ALBERS = pyproj.Transformer.from_crs(4326, 3005, always_xy=True)

GEOMET = "https://api.weather.gc.ca/collections/"
WFS = (
    "https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetFeature"
    "&outputFormat=json&srsName=EPSG:4326&typeNames=pub:"
)
OSM = "https://api.openstreetmap.org/api/0.6/map?bbox="
STATIONS = {
    "salmon-arm": ("116FRMN", "2023-08-14", "2023-08-22"),
    "kamloops": ("1163842", "2023-08-14", "2023-08-22"),
    "hope": ("1113543", "2021-11-11", "2021-11-20"),
    "merritt": ("1125073", "2021-11-11", "2021-11-20"),
    "prince-george": ("1096453", "2018-10-07", "2018-10-12"),
    "prince-george-2024": ("1096453", "2024-08-13", "2024-08-21"),
    # The nearest station to McBride with every hour of all three periods, 140 km south in the same trench.
    "blue-river-2021": ("1160H99", "2021-07-26", "2021-08-04"),
    "blue-river-2023": ("1160H99", "2023-05-03", "2023-05-12"),
    "blue-river-2025": ("1160H99", "2025-08-12", "2025-08-21"),
}
# OpenStreetMap ways whose nodes are the towers of each line in the replays.
TOWERS = {
    "5L071": [168317315],
    "5L072": [142323302],
    "1L209": [1425927393, 144825768],
    "5L82": [40711809],
    "5L81": [25172915],
    "5L1": [104560138],
    "5L2": [104556617],
    "5L7": [104560018],
}
SOURCES = {
    "hotspots.zip": "https://cwfis.cfs.nrcan.gc.ca/downloads/hotspots/archive/2023_hotspots.zip",
    "perimeter.json": WFS
    + "WHSE_LAND_AND_NATURAL_RESOURCE.PROT_HISTORICAL_FIRE_POLYS_SP&cql_filter=FIRE_NUMBER%3D%27K21633%27+AND+FIRE_YEAR%3D2023",
    "transmission.json": "https://delivery.maps.gov.bc.ca/arcgis/rest/services/mpcm/bcgwpub/MapServer/130/query"
    "?where=1%3D1&geometry=-119.95%2C50.8%2C-119.2%2C51.2&geometryType=esriGeometryEnvelope&inSR=4326"
    "&outSR=4326&outFields=*&f=geojson",
    "river.json": WFS
    + "WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP&count=3000&cql_filter=GNIS_NAME%3D%27Coldwater+River%27",
    "flow.json": GEOMET
    + "hydrometric-daily-mean/items?f=json&limit=100&STATION_NUMBER=08LG048&datetime=2021-10-25/2021-12-10",
    "peaks.json": GEOMET + "hydrometric-annual-peaks/items?f=json&limit=200&STATION_NUMBER=08LG048",
    "incidents.csv": "https://www.cer-rec.gc.ca/open/incident/pipeline-incidents-data.csv",
    "contraventions.csv": "https://www.cer-rec.gc.ca/open/operations/damage-prevention-regulation-contravention-reports.csv",
    "coldwater-0.xml": OSM + "-121.06,49.66,-120.96,49.76",
    "coldwater-1.xml": OSM + "-121.06,49.76,-120.9,49.86",
    "coldwater-2.xml": OSM + "-120.98,49.86,-120.86,49.96",
    "shelley-0.xml": OSM + "-122.72,53.97,-122.6,54.07",
    "shelley-1.xml": OSM + "-122.62,53.9,-122.5,53.98",
}
# Digging reports with the replay whose pipe they are beside.
DIGS = {"DPR2021-243": "coldwater", "DPR2023-146": "coldwater", "DPR2024-233": "shelley"}
# Parcels within reach of each report's rounded position.
for number, (west, south) in {
    "DPR2021-243": (-121.045, 49.655),
    "DPR2023-146": (-121.005, 49.765),
    "DPR2024-233": (-122.65, 53.955),
}.items():
    SOURCES[f"parcels-{number}.json"] = (
        WFS + "WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW&count=2000"
        f"&cql_filter=BBOX(SHAPE,{west},{south},{west + 0.055:.3f},{south + 0.03:.3f},%27EPSG:4326%27)"
    )
for way in (way for ways in TOWERS.values() for way in ways):
    SOURCES[f"towers-{way}.xml"] = f"https://api.openstreetmap.org/api/0.6/way/{way}/full"
for name, (station, start, end) in STATIONS.items():
    SOURCES[f"weather-{name}.json"] = (
        f"{GEOMET}climate-hourly/items?f=json&limit=1000&CLIMATE_IDENTIFIER={station}"
        f"&datetime={start}%2000:00:00/{end}%2023:00:00&sortby=LOCAL_DATE"
    )


def fetch(cache: Path) -> None:
    cache.mkdir(parents=True, exist_ok=True)
    for name, url in SOURCES.items():
        target = cache / name
        if target.exists():
            continue
        print("fetching", name, flush=True)
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=600) as response:
            target.write_bytes(response.read())


def metric(geometry):
    return shapely.transform(geometry, lambda c: list(zip(*ALBERS.transform(c[:, 0], c[:, 1]))))


def degrees(geometry):
    return shapely.transform(geometry, lambda c: list(zip(*ALBERS.transform(c[:, 0], c[:, 1], direction="INVERSE"))))


def coords(geometry, digits=5):
    """Rounded coordinates of a metric line or ring, back in degrees."""
    line = degrees(geometry)
    ring = line.exterior if line.geom_type == "Polygon" else line
    return [[round(x, digits), round(y, digits)] for x, y, *_ in ring.coords]


def minutes(text: str) -> int:
    """Whole minutes since 1970 from a UTC timestamp."""
    parsed = datetime.fromisoformat(text.replace("Z", "").replace(" ", "T")[:19]).replace(tzinfo=timezone.utc)
    return int(parsed.timestamp() // 60)


def features(cache: Path, name: str):
    return json.loads((cache / name).read_text())["features"]


def table(cache: Path, name: str):
    raw = (cache / name).read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252")
    return list(csv.DictReader(io.StringIO(text)))


def weather(cache: Path, name: str):
    rows = features(cache, f"weather-{name}.json")
    first = rows[0]
    keys = ("TEMP", "RELATIVE_HUMIDITY", "WIND_SPEED", "WIND_DIRECTION", "PRECIP_AMOUNT")
    hours = []
    for row in rows:
        p = row["properties"]
        values = [p.get(key) for key in keys]
        if values[3] is not None:
            values[3] *= 10  # published in tens of degrees
        hours.append([minutes(p["UTC_DATE"]), *values])
    hours.sort()
    return {
        "station": first["properties"]["STATION_NAME"].title().replace(" Cs", " CS").replace(" Aut", " AUT").replace("AUTo", "Auto"),
        "id": first["properties"]["CLIMATE_IDENTIFIER"],
        "point": [round(v, 4) for v in first["geometry"]["coordinates"]],
        "columns": ["time", "temp", "humidity", "wind", "windFrom", "rain"],
        "hours": hours,
    }


def osm_ways(cache: Path, prefix: str):
    ways = {}
    for path in sorted(cache.glob(prefix + "-*.xml")):
        root = ET.parse(path).getroot()
        nodes = {n.get("id"): (float(n.get("lon")), float(n.get("lat"))) for n in root.iter("node")}
        for way in root.iter("way"):
            tags = {t.get("k"): t.get("v") for t in way.findall("tag")}
            if tags.get("man_made") != "pipeline" and tags.get("power") != "line":
                continue
            line = [nodes[n.get("ref")] for n in way.findall("nd") if n.get("ref") in nodes]
            if len(line) > 1:
                ways[int(way.get("id"))] = LineString(line)
    return ways


def stitched(ways, ids, area):
    line = linemerge([metric(ways[i]) for i in ids]).intersection(area)
    parts = list(line.geoms) if hasattr(line, "geoms") else [line]
    return max(parts, key=lambda part: part.length)


def northward(line):
    """Kilometre 0 at the south end, so distances read the same on every line."""
    return line if line.coords[0][1] <= line.coords[-1][1] else line.reverse()


def aoi(geometry, margin):
    return coords(geometry.buffer(margin).simplify(margin / 14), 4)


def write(name, value):
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.json"
    path.write_text(json.dumps(value, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(path.name, round(path.stat().st_size / 1024), "KB")


def shuswap(cache: Path) -> None:
    perimeter = unary_union([metric(shape(f["geometry"])) for f in features(cache, "perimeter.json")])
    window = perimeter.buffer(6000).envelope
    parts = {}
    for f in features(cache, "transmission.json"):
        p = f["properties"]
        parts.setdefault(p["CIRCUIT_NAME"], []).append(metric(shape(f["geometry"])))
    lines = {}
    for name in ("5L071", "5L072", "1L209"):
        whole = unary_union(parts[name])
        merged = linemerge(whole) if whole.geom_type != "LineString" else whole
        clipped = merged.intersection(window)
        pieces = list(clipped.geoms) if hasattr(clipped, "geoms") else [clipped]
        lines[name] = max(pieces, key=lambda part: part.length)

    # 375 m VIIRS only: a MODIS pixel is a kilometre wide, wider than the
    # distances read from it here.
    passes = {}
    archive = zipfile.ZipFile(cache / "hotspots.zip")
    reach = perimeter.buffer(1500)
    with archive.open(archive.namelist()[0]) as raw:
        for row in csv.DictReader(io.TextIOWrapper(raw, "utf-8", errors="replace")):
            if not row["sensor"].startswith("VIIRS") or not "2023-08-12" <= row["rep_date"] < "2023-08-23":
                continue
            lat, lon = float(row["lat"]), float(row["lon"])
            if not (50.7 < lat < 51.3 and -120 < lon < -119):
                continue
            point = Point(*ALBERS.transform(lon, lat))
            if reach.contains(point):
                passes.setdefault(minutes(row["rep_date"]), []).append((point, lon, lat, row))

    nearest = {name: math.inf for name in lines}
    approach = {name: [] for name in lines}
    out = []
    for time, found in sorted(passes.items()):
        for name, line in lines.items():
            distance, point = min(((line.distance(p), (lon, lat)) for p, lon, lat, _ in found), key=lambda d: d[0])
            if distance < nearest[name] - 1:
                nearest[name] = distance
                approach[name].append([time, round(distance), *point])
        # Fire weather the archive attaches to each detection, for the ones
        # closest to the 500 kV line: what the leading edge was burning in.
        lead = sorted(found, key=lambda f: lines["5L071"].distance(f[0]))[:15]
        def middle(key):
            values = sorted(float(f[3][key]) for f in lead if f[3][key])
            return round(values[len(values) // 2], 1) if values else None
        out.append(
            {
                "t": time,
                "fire": {k: middle(k) for k in ("temp", "rh", "ws", "wd", "ffmc", "isi", "bui", "fwi", "ros")},
                "points": [
                    [round(lon, 4), round(lat, 4), round(float(r["frp"] or 0), 1)] for _, lon, lat, r in found
                ],
            }
        )
    fires = [Point(*ALBERS.transform(lon, lat)) for p in out for lon, lat, _ in p["points"]]
    write(
        "shuswap",
        {
            "aoi": aoi(MultiPoint(fires).convex_hull.union(perimeter.convex_hull), 5000),
            "perimeter": [
                coords(part.simplify(60))
                for part in getattr(perimeter, "geoms", [perimeter])
                if part.area > 2e5
            ],
            "lines": [{"id": k, "path": coords(northward(v).simplify(3))} for k, v in lines.items()],
            "crossed": {k: round(v.intersection(perimeter).length) for k, v in lines.items()},
            "approach": approach,
            "passes": out,
            "weather": [weather(cache, "kamloops"), weather(cache, "salmon-arm")],
        },
    )


def day(value: str):
    month, date, year = value.split(" ")[0].split("/")
    return f"{year}-{int(month):02}-{int(date):02}"


def incidents(cache: Path, area, keep):
    rows = []
    for row in table(cache, "incidents.csv"):
        try:
            point = Point(*ALBERS.transform(float(row["Longitude"]), float(row["Latitude"])))
        except ValueError:
            continue
        if area.contains(point) and keep(row):
            rows.append(
                {
                    "id": row["Incident Number"],
                    "types": row["Incident Types"],
                    "reported": day(row["Reported Date"]),
                    "company": re.split(r",| GP ", row["Company"])[0],
                    "point": [float(row["Longitude"]), float(row["Latitude"])],
                    "what": row["What Happened"],
                    "why": row["Why It Happened"],
                    "released": row["Approximate Volume Released (m3)"],
                }
            )
    return rows


def contraventions(cache: Path, numbers):
    wanted = {
        "type": "Event Type",
        "company": "Company Name",
        "found": "Method Of Discovery",
        "submitted": "Final Submission Date",
        "pipeline": "Pipeline Name",
        "diameterMm": "Pipeline Outside Diameter (mm)",
        "work": "Ground Disturbance Type",
        "distanceM": "Distance From Centreline Of Pipeline To Ground Disturbance",
        "depthM": "Depth Of Activity",
        "coverM": "Depth Of Cover Prior To Activity",
        "consent": "Did A Person Obtain Company Written Consent For The Ground Disturbance",
        "locate": "Did A Person Make A Locate Request In Accordance With Section 3 Of The DPR",
        "cause": "Immediate Causes",
    }
    rows = []
    for row in table(cache, "contraventions.csv"):
        if row["Event Number"] in numbers:
            entry = {key: row[column] for key, column in wanted.items()}
            entry["submitted"] = day(entry["submitted"])
            for key in ("diameterMm", "distanceM", "depthM", "coverM"):
                entry[key] = float(entry[key])
            rows.append(
                {"id": row["Event Number"], "point": [float(row["Longitude"]), float(row["Latitude"])], **entry}
            )
    return rows


def coldwater(cache: Path) -> None:
    window = metric(box(-121.2, 49.645, -120.7, 49.99))
    ways = osm_ways(cache, "coldwater")
    oil = northward(
        stitched(ways, [201040277, 201040052, 608705959, 194879040, 194879726, 194882249], window)
    )
    gas = northward(stitched(ways, [136260623, 1383699395, 97509747], window))
    river_parts = [
        metric(shape(f["geometry"])) for f in features(cache, "river.json") if f["properties"]["EDGE_TYPE"] in (1000, 1050, 1200, 1250)
    ]
    river = linemerge([shapely.force_2d(p) for p in river_parts]).intersection(window)
    river_lines = [p for p in getattr(river, "geoms", [river]) if p.length > 200]
    area = unary_union([oil, gas]).buffer(3000)
    flood = incidents(
        cache,
        area,
        lambda r: "2021-11-14" <= day(r["Reported Date"]) <= "2021-12-31" and "Natural" in r["Why It Happened"],
    )
    pipes = {"Trans Mountain Pipeline ULC": oil, "Westcoast Energy Inc.": gas}
    for row in flood:
        point = Point(*ALBERS.transform(*row["point"]))
        pipe = pipes[row["company"]]
        row["pipeM"] = round(pipe.distance(point))
        row["riverM"] = round(river.distance(point))
        row["km"] = round(pipe.project(point) / 1000, 2)

    def clearance(pipe):
        return [
            [round(d / 1000, 2), round(river.distance(pipe.interpolate(d)))] for d in range(0, int(pipe.length), 250)
        ]

    flows = [
        [f["properties"]["DATE"], round(f["properties"]["DISCHARGE"], 2)]
        for f in features(cache, "flow.json")
        if f["properties"]["DISCHARGE"] is not None
    ]
    peaks = [
        [str(p["DATE"])[:10], round(p["PEAK"], 1)]
        for p in (f["properties"] for f in features(cache, "peaks.json"))
        if p.get("DATA_TYPE_EN", "").lower().startswith("discharge")
        and p.get("PEAK_CODE_EN", "").lower().startswith("max")
        and p.get("PEAK") is not None
    ]
    power = [ways[i] for i in (40711809, 25172915) if i in ways]
    write(
        "coldwater",
        {
            "aoi": aoi(unary_union([oil, gas]), 2600),
            "lines": [
                {"id": "trans-mountain", "path": coords(oil.simplify(2))},
                {"id": "westcoast", "path": coords(gas.simplify(2))},
            ],
            "power": [
                coords(max(getattr(c := metric(w).intersection(window), "geoms", [c]), key=lambda g: g.length).simplify(3))
                for w in power
            ],
            "river": [coords(p.simplify(6)) for p in river_lines],
            "clearance": {"trans-mountain": clearance(oil), "westcoast": clearance(gas)},
            "slopes": {"trans-mountain": slopes(cache, oil), "westcoast": slopes(cache, gas)},
            "incidents": sorted(flood, key=lambda r: (r["reported"], r["id"])),
            "contraventions": contraventions(cache, {"DPR2021-243", "DPR2023-146"}),
            "gauge": {"id": "08LG048", "name": "Coldwater River near Brookmere", "point": [-120.90945, 49.85645]},
            "flow": sorted(flows),
            "peaks": sorted(peaks),
            "weather": [weather(cache, "hope"), weather(cache, "merritt")],
        },
    )


def slopes(cache: Path, pipe):
    """Kilometre, slope (degrees) and the ground 200 m either side, every 250 m of a pipe.

    Terrarium tiles at zoom 12 are about 25 m a pixel here; slope is taken over 60 m."""
    import numpy as np
    from PIL import Image

    size, zoom = 256, 12
    tiles = {}

    def height(x, y):
        lng, lat = ALBERS.transform(x, y, direction="INVERSE")
        px = (lng + 180) / 360 * 2**zoom * size
        py = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**zoom * size
        key = (int(px // size), int(py // size))
        if key not in tiles:
            path = cache / f"terrarium-{zoom}-{key[0]}-{key[1]}.png"
            if not path.exists():
                url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{key[0]}/{key[1]}.png"
                with urllib.request.urlopen(url, timeout=60) as response:
                    path.write_bytes(response.read())
            tiles[key] = np.asarray(Image.open(path).convert("RGB")).astype(float)
        r, g, b = tiles[key][int(py % size), int(px % size)]
        return r * 256 + g + b / 256 - 32768

    rows = []
    for metres in range(0, int(pipe.length), 250):
        at, ahead = pipe.interpolate(metres), pipe.interpolate(min(pipe.length, metres + 20))
        run = math.hypot(ahead.x - at.x, ahead.y - at.y) or 1
        across = ((ahead.y - at.y) / run, -(ahead.x - at.x) / run)
        east = (height(at.x + 30, at.y) - height(at.x - 30, at.y)) / 60
        north = (height(at.x, at.y + 30) - height(at.x, at.y - 30)) / 60
        # Left to right looking north along the pipe, every 40 m.
        section = [round(height(at.x + across[0] * d, at.y + across[1] * d), 1) for d in range(-200, 201, 40)]
        rows.append([round(metres / 1000, 2), round(math.degrees(math.atan(math.hypot(east, north))), 1), section])
    return rows


def shelley(cache: Path) -> None:
    window = metric(box(-122.75, 53.9, -122.5, 54.1))
    ways = osm_ways(cache, "shelley")
    gas = northward(stitched(ways, [102926938, 103089348, 398076240, 398076241, 104530962], window))
    power = [northward(stitched(ways, [i], window)) for i in (104560138, 104556617, 104560018)]
    rupture = incidents(cache, gas.buffer(6000), lambda r: r["Incident Number"] == "INC2018-142")
    rupture[0]["pipeM"] = round(gas.distance(Point(*ALBERS.transform(*rupture[0]["point"]))))
    write(
        "shelley",
        {
            "aoi": aoi(unary_union([gas, *power]), 2500),
            "lines": [{"id": "westcoast-north", "path": coords(gas.simplify(2))}]
            + [{"id": i, "path": coords(p.simplify(3))} for i, p in zip(("5L1", "5L2", "5L7"), power)],
            "incidents": rupture,
            "contraventions": contraventions(cache, {"DPR2024-233"}),
            "weather": [weather(cache, "prince-george")],
            "weather2024": [weather(cache, "prince-george-2024")],
        },
    )


# Metres, where OpenStreetMap has no height: the drawing says these are assumed.
HEIGHTS = {"tank": 11, "stack": 60, "yard": 0.4, "industrial": 13, "building": 5}


def towers(cache: Path, path, ids):
    """The mapped towers of a line in order along its path."""
    line = metric(LineString(path))
    found = {}
    for way in ids:
        for node in ET.parse(cache / f"towers-{way}.xml").getroot().iter("node"):
            if any(t.get("k") == "power" and t.get("v") in ("tower", "pole", "portal") for t in node.iter("tag")):
                lon, lat = float(node.get("lon")), float(node.get("lat"))
                point = Point(*ALBERS.transform(lon, lat))
                if line.distance(point) < 200:
                    found[node.get("id")] = (line.project(point), [round(lon, 6), round(lat, 6)])
    rows = sorted(found.values())
    # Towers of a line that doubles back or is mapped twice fall within a few metres of each other.
    return [row[1] for i, row in enumerate(rows) if not i or row[0] - rows[i - 1][0] > 25]


def plant(cache: Path, prefix: str, lines):
    """Buildings, tanks, stacks and yards near the lines or inside a mapped works."""
    corridor = unary_union([metric(LineString(line)) for line in lines]).buffer(300)
    shapes, works, places = {}, [], []
    for path in sorted(cache.glob(prefix + "-*.xml")):
        root = ET.parse(path).getroot()
        nodes = {n.get("id"): (float(n.get("lon")), float(n.get("lat"))) for n in root.iter("node")}
        for item in [*root.iter("way"), *root.iter("node")]:
            tags = {t.get("k"): t.get("v") for t in item.findall("tag")}
            if tags.get("man_made") == "storage_tank":
                kind = "tank"
            elif tags.get("man_made") == "chimney":
                kind = "stack"
            elif "substation" in (tags.get("power"), tags.get("pipeline")):
                kind = "yard"
            elif tags.get("building") == "industrial":
                kind = "industrial"
            elif "building" in tags:
                kind = "building"
            else:
                continue
            if item.tag == "node":
                centre = Point(*ALBERS.transform(float(item.get("lon")), float(item.get("lat"))))
                ring = centre.buffer(6, 4)
            else:
                line = [nodes[n.get("ref")] for n in item.findall("nd") if n.get("ref") in nodes]
                if len(line) < 4 or line[0] != line[-1]:
                    continue
                ring = metric(shapely.Polygon(line))
            if not ring.is_valid:
                continue
            shapes[item.get("id")] = (kind, float(tags.get("height") or HEIGHTS[kind]), ring)
            if tags.get("building") == "industrial" or kind == "yard":
                works.append(ring)
            if tags.get("name") and (kind == "yard" or "Mill" in tags["name"]):
                places.append((tags["name"], ring))
    near = unary_union([corridor, *(ring.buffer(250) for ring in works)])
    return {
        "shapes": [
            {"kind": kind, "height": height, "ring": coords(ring.simplify(0.4), 6)}
            for kind, height, ring in shapes.values()
            if near.intersects(ring)
        ],
        "places": [
            {"name": name, "point": coords(LineString([ring.centroid, ring.centroid]))[0]}
            for name, ring in places
            if near.intersects(ring)
        ],
    }


def land(cache: Path) -> None:
    """The digging reports in full, and the registered parcels each one could be on."""
    rows = {row["Event Number"]: row for row in table(cache, "contraventions.csv") if row["Event Number"] in DIGS}
    digs = []
    for entry in contraventions(cache, DIGS):
        row = rows[entry["id"]]
        built = json.loads((OUT / f"{DIGS[entry['id']]}.json").read_text())
        name = "westcoast" if DIGS[entry["id"]] == "coldwater" else "westcoast-north"
        pipe = metric(LineString(next(line["path"] for line in built["lines"] if line["id"] == name)))
        at = pipe.project(Point(*ALBERS.transform(*entry["point"])))
        # The report's position is given to 0.01 degree, about 1 km: any parcel along that much pipe could be the one.
        stretch = substring(pipe, max(0, at - 1000), min(pipe.length, at + 1000))
        near, window = stretch.buffer(30), stretch.buffer(420)
        parcels, plans, lots = [], {}, []
        for feature in features(cache, f"parcels-{entry['id']}.json"):
            tags, area = feature["properties"], shapely.make_valid(metric(shape(feature["geometry"])))
            seen = area.intersection(window)
            if seen.is_empty or tags["PARCEL_STATUS"] != "Active":
                continue
            meets = area.intersection(near).area > 50
            inside = area.intersection(stretch)
            # Parts of one plan can lie over each other, so lengths are measured on their union below.
            if tags["PARCEL_CLASS"] == "Interest":
                if tags["PLAN_NUMBER"] != "NO_PLAN" and inside.length:
                    plans.setdefault(tags["PLAN_NUMBER"], []).append(area)
            else:
                lots.append(area)
            parts = [p for p in getattr(seen, "geoms", [seen]) if p.geom_type == "Polygon" and p.area > 60]
            if not parts:
                continue
            parcels.append(
                {
                    "id": tags["PARCEL_FABRIC_POLY_ID"],
                    "name": tags["PARCEL_NAME"],
                    "pid": tags["PID_FORMATTED"],
                    "plan": None if tags["PLAN_NUMBER"] == "NO_PLAN" else tags["PLAN_NUMBER"],
                    "class": tags["PARCEL_CLASS"],
                    "owner": tags["OWNER_TYPE"],
                    "ha": round(tags["FEATURE_AREA_SQM"] / 10_000, 2),
                    "near": meets,
                    "pipeM": round(inside.length),
                    "rings": [coords(p.simplify(1.5)) for p in parts],
                }
            )
        after = [
            part.split(" - ")[-1].strip()
            for part in row["Preventive Corrective Actions"].split("; ")
            if part.startswith("Corrective Actions")
        ]
        digs.append(
            {
                **entry,
                "site": DIGS[entry["id"]],
                "line": name,
                "km": round(at / 1000, 2),
                "product": row["Commodity Carried"],
                "located": row["Was The Pipe Located Prior To The Ground Disturbance"],
                "coverRemoved": row["Did The Activity Result In Removal Of Earth Cover Over The Pipeline Right Of Way"],
                "concern": row["Is There Immediate Concern For Safety Of Pipeline Employee Or General Public"],
                "signs": row["Distance From Activity To The Nearest Pipe Signage"].replace("metr", "metres").replace("metreses", "metres").lower(),
                "foundBy": row["Who Discovered The Event"],
                "after": after,
                "stretchM": round(stretch.length),
                "plans": sorted(
                    (
                        {"plan": plan, "metres": round(shapely.union_all(areas).intersection(stretch).length)}
                        for plan, areas in plans.items()
                    ),
                    key=lambda item: -item["metres"],
                ),
                # Pipe with no lot, road or Crown parcel drawn under it.
                "bareM": round(stretch.difference(shapely.union_all(lots)).length),
                "parcels": sorted(parcels, key=lambda p: (not p["near"], -p["pipeM"])),
            }
        )
        print(entry["id"], len(parcels), "parcels,", sum(p["near"] for p in parcels), "within 30 m;", after)
    write("land", {"digs": sorted(digs, key=lambda dig: dig["submitted"])})


def structures(cache: Path) -> None:
    built = {name: json.loads((OUT / f"{name}.json").read_text()) for name in ("shuswap", "coldwater", "shelley")}
    paths = {line["id"]: line["path"] for data in built.values() for line in data["lines"]}
    paths["5L82"], paths["5L81"] = built["coldwater"]["power"]
    pipes = [line["path"] for line in built["coldwater"]["lines"]]
    write(
        "structures",
        {
            "towers": {name: towers(cache, paths[name], ids) for name, ids in TOWERS.items()},
            "plant": {
                "coldwater": plant(cache, "coldwater", pipes),
                "shelley": plant(cache, "shelley", [built["shelley"]["lines"][0]["path"]]),
            },
        },
    )


def robson(cache: Path) -> None:
    write("robson", {year: weather(cache, f"blue-river-{year}") for year in ("2021", "2023", "2025")})


# Scene, centre, half width in metres. Same season on both sides where a
# cloud-free scene allows it.
CHIPS = {
    "fire-before": ("S2B_11ULS_20230716_0_L2A", (-119.55, 50.955), 13000),
    "fire-after": ("S2A_11ULS_20230909_0_L2A", (-119.55, 50.955), 13000),
    "river-before": ("S2B_10UFA_20210629_0_L2A", (-120.91015, 49.8636), 1100),
    "river-after": ("S2A_10UFA_20220626_0_L2A", (-120.91015, 49.8636), 1100),
    "kingsvale-before": ("S2B_10UFA_20210629_0_L2A", (-120.9075, 49.8955), 1100),
    "kingsvale-after": ("S2A_10UFA_20220626_0_L2A", (-120.9075, 49.8955), 1100),
    "digging-before": ("S2B_10UFA_20210629_0_L2A", (-121.02, 49.67), 1100),
    "digging-after": ("S2A_10UFA_20211019_0_L2A", (-121.02, 49.67), 1100),
    "rupture-before": ("S2A_10UEE_20180918_0_L2A", (-122.65524, 54.02808), 900),
    "rupture-after": ("S2B_10UEE_20181023_0_L2A", (-122.65524, 54.02808), 900),
}


def images(cache: Path) -> None:
    import numpy as np
    import rasterio
    from PIL import Image
    from rasterio.windows import from_bounds

    for name, (scene, centre, half) in CHIPS.items():
        _, tile, date, *_ = scene.split("_")
        zone, band, square = tile[:2], tile[2], tile[3:]
        url = (
            "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/"
            f"{zone}/{band}/{square}/{date[:4]}/{int(date[4:6])}/{scene}/TCI.tif"
        )
        with rasterio.open("/vsicurl/" + url) as src:
            x, y = pyproj.Transformer.from_crs(4326, src.crs, always_xy=True).transform(*centre)
            window = from_bounds(x - half, y - half, x + half, y + half, src.transform)
            size = min(520, max(360, round(window.width)))
            data = src.read(window=window, out_shape=(3, size, size), resampling=rasterio.enums.Resampling.cubic, boundless=True)
        picture = np.clip((np.moveaxis(data, 0, 2) / 255.0) ** 0.8 * 1.12 * 255, 0, 255).astype("uint8")
        Image.fromarray(picture).save(OUT / f"{name}.jpg", quality=80, optimize=True)
        print(name, picture.shape, round(float(picture.mean())), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=("fetch", "build", "land", "images"))
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    if args.step == "fetch":
        fetch(args.cache)
    elif args.step == "land":
        land(args.cache)
    elif args.step == "images":
        images(args.cache)
    else:
        shuswap(args.cache)
        coldwater(args.cache)
        shelley(args.cache)
        structures(args.cache)
        land(args.cache)
        robson(args.cache)
