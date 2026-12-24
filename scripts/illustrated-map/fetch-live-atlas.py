#!/usr/bin/env python3
"""Download the open sources `build-live-atlas.py` reads, into a folder of their own.

Every source here is under an open licence, by its catalogue record. The province also serves its own
gazetteer (`GNS_GEOGRAPHICAL_NAMES_SP`), boundary (`ABMS_PROVINCE_SP`) and generalized 1:2M forest
zones, but as *Access Only*: nothing made from those may be published, so they are not used.

Only the standard library is needed. What is already in the folder is kept, so a run that was cut
off goes on from there; delete a file to fetch it again. Nearly all of the wait is for the
stream network: the province's service answers slowly by stream order, so it is asked for by cells
of 100 km, six at a time.

  python -I scripts/illustrated-map/fetch-live-atlas.py /path/to/sources
"""
import concurrent.futures as cf
import gzip
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

WFS = "https://openmaps.gov.bc.ca/geo/pub/wfs?"
GSHHG = "https://www.soest.hawaii.edu/pwessel/gshhg/gshhg-shp-2.3.7.zip"
TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/8/{x}/{y}.png"
NAMES = "https://ftp.maps.canada.ca/pub/nrcan_rncan/vector/geobase_cgn_toponyme/prov_csv_eng/cgn_bc_csv_eng.zip"
PROVINCES = "https://geo.statcan.gc.ca/geo_wa/rest/services/2021/Digital_boundary_files/MapServer/0/query?"
# Name, layer, filter, properties, features a page, metres its points are kept to: the forest zones are
# 1.7 GB as served, and only their outline at a few hundred metres is drawn.
LAYERS = [
    ("lakes", "WHSE_BASEMAPPING.FWA_LAKES_POLY", "AREA_HA>=40", "WATERBODY_POLY_ID,GNIS_NAME_1,AREA_HA,GEOMETRY", 400, 1),
    ("bec", "WHSE_FOREST_VEGETATION.BEC_BIOGEOCLIMATIC_POLY", None, "ZONE,GEOMETRY", 250, 200),
]
CELL = 100_000
CELLS = [(x, y) for x in range(200_000, 1_900_000, CELL) for y in range(350_000, 1_750_000, CELL)]


def get(url, timeout=240):
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers={"Accept-Encoding": "gzip", "User-Agent": "geodata-build/1.0"})
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = response.read()
                return gzip.decompress(body) if response.headers.get("Content-Encoding") == "gzip" else body
        except OSError as error:
            failure = error
            time.sleep(3 * (attempt + 1))
    raise failure


def features(layer, **query):
    query = dict(service="WFS", version="2.0.0", request="GetFeature", typeNames=f"pub:{layer}", srsName="EPSG:3005",
                 **{key: value for key, value in query.items() if value is not None})
    return get(WFS + urllib.parse.urlencode({"outputFormat": "json", **query}))


def thin(value, grid):
    """Lines on a grid of whole metres in BC Albers, without the points that fall together on it."""
    if isinstance(value[0][0], (int, float)):
        points = [[round(x / grid) * grid, round(y / grid) * grid] for x, y, *_ in value]
        return [point for i, point in enumerate(points) if i == 0 or point != points[i - 1]]
    return [thin(item, grid) for item in value]


def row(feature, grid=1):
    """One feature; None where the grid leaves nothing of it. Rings and lines too short are dropped."""
    geometry, least = feature["geometry"], 4 if "Polygon" in feature["geometry"]["type"] else 2
    if geometry["type"] == "Point":
        return {"g": geometry, "p": feature["properties"]}
    lines = thin(geometry["coordinates"], grid)
    if geometry["type"] == "Polygon":
        lines = [ring for ring in lines if len(ring) >= least] if len(lines[0]) >= least else []
    elif geometry["type"] == "MultiPolygon":
        lines = [[ring for ring in part if len(ring) >= least] for part in lines if len(part[0]) >= least]
    return {"g": {"type": geometry["type"], "coordinates": lines}, "p": feature["properties"]} if lines else None


def layer(out, name, table, where, properties, page, grid):
    path = out / f"{name}.json.gz"
    if path.exists():
        return
    count = int(re.search(rb'numberMatched="(\d+)"', features(table, resultType="hits", outputFormat=None, CQL_FILTER=where))[1])

    def one(start):
        body = features(table, count=page, startIndex=start, sortBy="OBJECTID", propertyName=properties, CQL_FILTER=where)
        found = json.loads(body)["features"]
        rows = [item for item in (row(feature, grid) for feature in found) if item]
        return len(found), json.dumps(rows, separators=(",", ":"))[1:-1]

    # A page at a time to disk: held as objects, the forest zones fill the memory.
    partial, held = path.with_suffix(".part"), 0
    with cf.ThreadPoolExecutor(4) as pool, gzip.open(partial, "wt", compresslevel=4) as handle:
        handle.write("[")
        first = True
        for found, text in pool.map(one, range(0, count, page)):
            held += found
            if text:
                handle.write(text if first else "," + text)
                first = False
        handle.write("]")
    if held != count:
        raise SystemExit(f"{name}: {held} of {count} features came back")
    partial.rename(path)
    print(path.name, count, flush=True)


def streams(out):
    path = out / "streams.json.gz"
    if path.exists():
        return
    (out / "st").mkdir(exist_ok=True)

    def one(cell):
        x, y = cell
        piece = out / "st" / f"{x}_{y}.json"
        if not piece.exists():
            where = f"STREAM_ORDER>=6 AND EDGE_TYPE<2000 AND BBOX(GEOMETRY,{x},{y},{x + CELL},{y + CELL})"
            body = features("WHSE_BASEMAPPING.FWA_STREAM_NETWORKS_SP", count=10000, CQL_FILTER=where,
                            propertyName="LINEAR_FEATURE_ID,BLUE_LINE_KEY,GNIS_NAME,STREAM_ORDER,EDGE_TYPE,GEOMETRY")
            rows = [row(feature) for feature in json.loads(body)["features"]]
            if len(rows) >= 10000:
                raise SystemExit(f"streams: cell {cell} holds more than one answer carries; make CELL smaller")
            piece.write_text(json.dumps(rows))
        return json.loads(piece.read_text())

    with cf.ThreadPoolExecutor(6) as pool:
        found = {item["p"]["LINEAR_FEATURE_ID"]: item for rows in pool.map(one, CELLS) for item in rows}
    with gzip.open(path, "wt", compresslevel=4) as handle:
        json.dump(list(found.values()), handle)
    print(path.name, len(found), flush=True)


def terrain(out):
    (out / "dem").mkdir(exist_ok=True)

    def tile_x(lng):
        return int((lng + 180) / 360 * 256)

    def tile_y(lat):
        s = math.sin(math.radians(lat))
        return int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * 256)

    def one(tile):
        path = out / "dem" / f"8_{tile[0]}_{tile[1]}.png"
        if not path.exists():
            path.write_bytes(get(TERRAIN.format(x=tile[0], y=tile[1]), 40))

    tiles = [(x, y) for x in range(tile_x(-139.6), tile_x(-113.4) + 1) for y in range(tile_y(60.4), tile_y(47.9) + 1)]
    with cf.ThreadPoolExecutor(12) as pool:
        list(pool.map(one, tiles))
    print("dem", len(tiles), flush=True)


def shores(out):
    folder = out / "gshhg"
    if folder.exists():
        return
    archive = out / "gshhg.zip"
    if not archive.exists():
        archive.write_bytes(get(GSHHG, 900))
    with zipfile.ZipFile(archive) as source:
        source.extractall(folder)
    print("gshhg", flush=True)


def province(out):
    path = out / "province.json"
    if not path.exists():
        query = dict(where="PRUID='59'", outFields="PRUID,PRENAME", outSR=3005, f="geojson")
        body = get(PROVINCES + urllib.parse.urlencode(query))
        if len(json.loads(body)["features"]) != 1:
            raise SystemExit("province: not one feature")
        path.write_bytes(body)
        print("province", flush=True)


def names(out):
    path = out / "cgn_bc.zip"
    if not path.exists():
        path.write_bytes(get(NAMES))
        print("names", flush=True)


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    with cf.ThreadPoolExecutor(7) as pool:
        jobs = [pool.submit(layer, out, *item) for item in LAYERS]
        jobs += [pool.submit(job, out) for job in (streams, terrain, shores, province, names)]
        for job in cf.as_completed(jobs):
            job.result()


if __name__ == "__main__":
    main()
