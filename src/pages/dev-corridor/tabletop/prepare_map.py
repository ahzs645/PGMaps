"""Generate the small, separate ODbL overlays from public OpenStreetMap ways.
Run python3 prepare_map.py PRIVATE_CACHE after prepare.py. Requires pyproj and GDAL.
Cached map responses retain their acquisition day. A fresh request may have changed.
"""

from collections import Counter
from datetime import datetime, timezone
import json
from pathlib import Path
import sys
import urllib.request
import xml.etree.ElementTree as ET

from osgeo import ogr
from pyproj import Transformer

GRIDS = Path(__file__).resolve().parents[4] / "vendor/bcdatamapper/datascrapers/corridor/output/tabletop/grids"
KINDS = ("gibraltar", "milligan", "willow", "highland", "fording")


def kind(tags):
    if tags.get("building") not in (None, "no", "construction"):
        return "building"
    if tags.get("man_made") in ("conveyor", "goods_conveyor"):
        return "belt"
    if tags.get("power") in ("line", "minor_line"):
        return "line"
    if tags.get("railway") == "rail":
        return "rail"
    if tags.get("waterway") in ("stream", "river", "canal"):
        return "water"
    road = tags.get("highway")
    if road in ("service", "track"):
        return "service"
    if road in ("primary", "primary_link", "secondary", "tertiary", "unclassified"):
        return "road"
    return None


def parts(shape):
    if shape.GetGeometryName() == "LINESTRING" and shape.Length() > 0.1:
        yield [[round(x, 3), round(y, 3)] for x, y, *_ in shape.GetPoints()]
    for child in shape:
        yield from parts(child)


def build(cache, site):
    g = json.loads((GRIDS / (site + ".json")).read_text())
    west, north, step = g["west"], g["north"], g["step"]
    width, depth = g["columns"] - 1, g["rows"] - 1
    gps = Transformer.from_crs(g["epsg"], 4326, always_xy=True)
    corners = gps.transform_bounds(west-step/2, north-step*(depth+.5), west+step*(width+.5), north+step/2)
    source = "https://api.openstreetmap.org/api/0.6/map?bbox=" + ",".join(f"{v:.5f}" for v in corners)
    file = cache / (site + ".xml")
    if not file.exists():
        request = urllib.request.Request(source, headers={"User-Agent": "PGMaps terrain study"})
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = response.read()
            if ET.fromstring(payload).tag != "osm":
                raise ValueError("Expected an OpenStreetMap response")
            file.write_bytes(payload)
    root = ET.parse(file).getroot()
    # A member of a relation might be an outer or inner ring of a larger building.
    # Keep that line for display, but never turn it into a standalone footprint.
    members = {nd.get("ref") for nd in root.findall("relation/member") if nd.get("type") == "way"}
    # Keep the open map extract independent of the height model. All coordinates
    # are in the model's local grid. No way is extended to reach an edge.
    mask = ogr.CreateGeometryFromWkt(f"POLYGON ((0 0,{width} 0,{width} {depth},0 {depth},0 0))")
    nodes, records = {}, []
    for node in root.findall("node"):
        x, y = gps.transform(float(node.get("lon")), float(node.get("lat")), direction="INVERSE")
        nodes[node.get("id")] = ((x-west)/step, (north-y)/step)
    for way in root.findall("way"):
        tags = {tag.get("k"): tag.get("v") for tag in way.findall("tag")}
        layer = kind(tags)
        if not layer:
            continue
        shape = ogr.Geometry(ogr.wkbLineString)
        for nd in way.findall("nd"):
            shape.AddPoint_2D(*nodes[nd.get("ref")])
        paths = list(parts(shape.Intersection(mask)))
        if not paths:
            continue
        record = dict(id=int(way.get("id")), layer=layer, name=tags.get("name", ""), paths=paths)
        refs = [nd.get("ref") for nd in way.findall("nd")]
        if (layer == "building" and tags.get("area") != "no" and way.get("id") not in members
                and len(refs) >= 4 and refs[0] == refs[-1] and len(paths) == 1
                and len(paths[0]) == len(refs) and mask.Contains(shape)):
            # Validate the rounded coordinates that the browser will measure.
            ring = ogr.Geometry(ogr.wkbLinearRing)
            for x, y in paths[0]:
                ring.AddPoint_2D(x, y)
            polygon = ogr.Geometry(ogr.wkbPolygon)
            polygon.AddGeometry(ring)
            if polygon.IsValid() and polygon.GetArea() > 0:
                record["completeRing"] = True
        records.append(record)
    if not records:
        raise ValueError(f"No ways at {site}")
    data = dict(site=site, source=source, licence="© OpenStreetMap contributors, ODbL 1.0",
                licenceUrl="https://opendatacommons.org/licenses/odbl/1-0/",
                retrieved=datetime.fromtimestamp(file.stat().st_mtime, timezone.utc).date().isoformat(),
                epsg=g["epsg"], west=west, north=north, step=step, features=records)
    path = GRIDS / ("map-" + site + ".json")
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(site, len(records), Counter(item["layer"] for item in records))


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    cache.mkdir(exist_ok=True, parents=True)
    for name in KINDS:
        build(cache, name)
