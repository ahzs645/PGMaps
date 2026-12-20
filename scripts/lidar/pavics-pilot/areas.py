"""Prepare a local cache of public reference attributes for the pilot sites."""

import csv
import json
import time
import concurrent.futures as cf
from urllib import parse as url, request as http
from rasterio.warp import transform_bounds
from terrain import lab, archive, source, read

with (archive / "areas.csv").open(encoding="utf-8-sig") as f:
    names = {int(row["oa_id"]): row["name"] for row in csv.DictReader(f)}
with (source / "pairs.csv").open() as f:
    study = [
        dict(i=int(i), name=names[int(i)], sheets=[a, b])
        for i, a, b in list(csv.reader(f))[1:]
    ]


def area(i):
    return archive / "products" / f"OA-{i:04d}"


def inputs(q):
    tiles = [
        t
        for t in read(archive / "plans" / f"{q['i']}.json")["tiles"]
        if t["sheet"] in q["sheets"]
    ]
    if len(tiles) != 2:
        raise ValueError(f"Missing pair {q['i']}")
    return tiles


def bounds(q):
    grids = [t["grid"] for t in inputs(q)]
    x = min(g[0] for g in grids)
    y = max(g[1] for g in grids)
    return x, min(d - b for c, d, a, b in grids), max(c + a for c, d, a, b in grids), y


out = lab / "ref"
out.mkdir(exist_ok=True)


def fetch(arg):
    q, kind = arg
    i = q["i"]
    file = out / f"{i}-{kind}.json"
    start = time.time()
    if file.exists():
        return
    box = ",".join(f"{c:.7f}" for c in transform_bounds(3153, 4326, *bounds(q)))
    if kind == "streams":
        uri = "https://features.hillcrestgeo.ca/fwa/collections/whse_basemapping.fwa_streams_vw/items.json"
        params = dict(
            bbox=box,
            limit=2000,
            properties="linear_feature_id,blue_line_key,edge_type,stream_order,gradient,upstream_area_ha,map_upstream,channel_width,channel_width_source",
        )
    else:
        uri = "https://openmaps.gov.bc.ca/geo/pub/wfs"
        layer = {
            "ften": "WHSE_FOREST_TENURE.FTEN_ROAD_SECTION_LINES_SVW",
            "dra": "WHSE_BASEMAPPING.DRA_DGTL_ROAD_ATLAS_MPAR_SP",
        }[kind]
        cols = {
            "ften": "GEOMETRY,LIFE_CYCLE_STATUS_CODE",
            "dra": "GEOMETRY,ROAD_CLASS,ROAD_SURFACE",
        }[kind]
        params = dict(
            service="WFS",
            version="2.0.0",
            request="GetFeature",
            typeName=layer,
            outputFormat="application/json",
            srsName="EPSG:4326",
            CQL_FILTER=f"BBOX(GEOMETRY,{box},'EPSG:4326')",
            propertyName=cols,
            count=20000,
        )
    with http.urlopen(uri + "?" + url.urlencode(params), timeout=35) as f:
        raw = f.read()
    data = json.loads(raw)
    n = len(data["features"])
    if n >= params.get("count", 2000):
        raise ValueError("Reference response reached its feature limit")
    file.write_bytes(raw)
    print(i, kind, n, round(time.time() - start, 2), flush=True)


if __name__ == "__main__":
    jobs = [(q, k) for q in study for k in ["streams", "dra", "ften"]]
    with cf.ThreadPoolExecutor(3) as pool:
        list(pool.map(fetch, jobs))
