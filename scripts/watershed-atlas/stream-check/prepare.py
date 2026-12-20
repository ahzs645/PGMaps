"""Fetch public observations, LiDARBC tiles and matching FWA reaches in an external scratch folder."""

import json, urllib.request, urllib.parse, sys, os, math, collections, concurrent.futures
from pathlib import Path


def query(url, params):
    with urllib.request.urlopen(url + "?" + urllib.parse.urlencode(params), timeout=300) as r:
        return json.load(r)


url = "https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/5/query"
fwa = "https://features.hillcrestgeo.ca/fwa/collections/whse_basemapping.fwa_streams_vw/items.json"
os.chdir(sys.argv[1])
Path("data").mkdir(exist_ok=True)
file = Path("data/fiss_sites.json")
if not file.exists():
    records = []
    while True:
        batch = query(
            "https://openmaps.gov.bc.ca/geo/pub/wfs",
            dict(
                service="WFS",
                version="2.0.0",
                request="GetFeature",
                typeName="WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP",
                outputFormat="application/json",
                srsName="EPSG:4326",
                count=5000,
                startIndex=len(records),
                sortBy="OBJECTID",
                propertyName="GEOMETRY,STREAM_SAMPLE_SITE_ID,SURVEY_DATE,CHANNEL_WIDTH,OBJECTID",
                CQL_FILTER="BBOX(GEOMETRY,-124.0,53.3,-121.5,54.6,'EPSG:4326')",
            ),
        )
        records.extend(batch["features"])
        if len(batch["features"]) < 5000:
            break
    file.write_text(json.dumps(dict(features=records)))
d = json.load(open("data/fiss_sites.json"))["features"]
sites = [f for f in d if (f["properties"]["CHANNEL_WIDTH"] or 0) > 0]


def cell(f):
    x, y = f["geometry"]["coordinates"][:2]
    return (math.floor(x * 40) / 40, math.floor(y * 80) / 80)


groups = collections.Counter(cell(f) for f in sites)


def collect(k):
    (x, y), count = k
    loc = f"{x}_{y}"
    p = dict(
        geometry=f"{x + 0.0125},{y + 0.00625}",
        geometryType="esriGeometryPoint",
        inSR=4326,
        outSR=4326,
        spatialRel="esriSpatialRelIntersects",
        where="1=1",
        outFields="maptile,year,s3Url",
        returnGeometry="false",
        f="json",
    )
    try:
        file = Path("index") / f"{loc}.json"
        if not file.exists():
            file.write_text(json.dumps(query(url, p)))
        data = json.loads(file.read_text())
        if "error" in data:
            raise ValueError(data["error"])
        if not data["features"]:
            return
        tile = max((a["attributes"] for a in data["features"]), key=lambda a: a["year"])
        tileID = tile["maptile"]
        lines = Path(tileID + ".json")
        if not lines.exists():
            lines.write_text(
                json.dumps(
                    query(
                        fwa,
                        dict(
                            bbox=f"{x - 0.002},{y - 0.002},{x + 0.027},{y + 0.0145}",
                            limit=1000,
                            properties="linear_feature_id,blue_line_key,stream_order,upstream_area_ha,map_upstream,gradient,channel_width_source,channel_width",
                        ),
                    )
                )
            )
        tif = Path(tileID + ".tif")
        if not tif.exists():
            with urllib.request.urlopen(tile["s3Url"], timeout=50) as r:
                raw = r.read()
            assert raw[:2] in [b"II", b"MM"]
            tif.write_bytes(raw)
        print(tileID, count, tif.stat().st_size, flush=True)
        return dict(x=x, y=y, count=count, **tile)
    except Exception as e:
        print(loc, e, flush=True)


Path("index").mkdir(exist_ok=True)
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    tiles = list(filter(None, pool.map(collect, groups.most_common(26))))
Path("tiles.json").write_text(json.dumps(tiles))
print("total", len(tiles), sum(k["count"] for k in tiles))
import numpy as np
import rasterio
from pyproj import Transformer

project = Transformer.from_crs(4326, 3157, always_xy=True)
for tile in tiles:
    name = tile["maptile"]
    with rasterio.open(name + ".tif") as src:
        assert src.transform.a == 1 and src.transform.e == -1 and src.crs.to_epsg() in (3157, 6653)
        src.read(1, masked=True).astype("<f4").filled(np.nan).tofile(name + ".f32")
        subset = []
        for f in sites:
            if cell(f) != (tile["x"], tile["y"]):
                continue
            point = f["geometry"]["coordinates"][:2]
            p = f["properties"]
            subset.append(
                dict(
                    id=p["STREAM_SAMPLE_SITE_ID"],
                    survey=p["SURVEY_DATE"],
                    point=point,
                    xy=project.transform(*point),
                    width=p["CHANNEL_WIDTH"],
                )
            )
        Path(name + ".grid.json").write_text(
            json.dumps(
                dict(
                    origin=src.transform * (0.5, 0.5),
                    width=src.width,
                    height=src.height,
                    cellM=1,
                    sites=subset,
                )
            )
        )
