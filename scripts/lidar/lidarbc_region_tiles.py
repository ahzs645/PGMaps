"""How many LidarBC tiles a Natural Resource Region holds, by product and by year flown.

Reads the region's polygon from DataBC (WHSE_ADMIN_BOUNDARIES.ADM_NR_REGIONS_SPG) and asks LidarBC's
public tile index (the feature service `/dev/lidar/coverage` reads, `src/lib/lidar/bcLidarIndex.ts`)
for the tiles that intersect it. The polygon is simplified by `--tolerance` degrees before it is
sent; the counts with the boundary moved 1 km in and out show how much that and the edge matter.
Nothing is downloaded but the index's counts.

    python3 -I scripts/lidar/lidarbc_region_tiles.py "Omineca Natural Resource Region"

Needs shapely.
"""
from __future__ import annotations

import argparse
import json
import urllib.parse
import urllib.request

from shapely.geometry import shape

INDEX = "https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer"
REGIONS = "https://openmaps.gov.bc.ca/geo/pub/wfs"
# Layer numbers as `LIDAR_BC_PRODUCTS` lists them.
PRODUCTS = {4: "Point clouds (1:2,500)", 5: "DEM (1:2,500)", 6: "DEM (1:20,000)", 1: "DSM (1:2,500)",
            2: "DSM (1:10,000)", 3: "DSM (1:20,000)"}
EDGE_DEG = 0.01  # about 1 km of latitude


def region(name: str):
    query = urllib.parse.urlencode({
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeName": "WHSE_ADMIN_BOUNDARIES.ADM_NR_REGIONS_SPG", "outputFormat": "json",
        "srsName": "EPSG:4326", "CQL_FILTER": f"REGION_NAME='{name}'"})
    with urllib.request.urlopen(f"{REGIONS}?{query}", timeout=120) as response:
        features = json.load(response)["features"]
    if len(features) != 1:
        raise SystemExit(f"{len(features)} regions named {name!r}")
    return shape(features[0]["geometry"])


def esri(geom) -> str:
    polygons = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    rings = []
    for p in polygons:
        rings.append([list(c) for c in p.exterior.coords])
        rings.extend([list(c) for c in hole.coords] for hole in p.interiors)
    return json.dumps({"rings": rings, "spatialReference": {"wkid": 4326}})


def query(layer: int, geom, **extra) -> dict:
    data = {"f": "json", "where": "1=1", "geometry": esri(geom), "geometryType": "esriGeometryPolygon",
            "inSR": "4326", "spatialRel": "esriSpatialRelIntersects", **extra}
    if "outStatistics" not in extra:
        data.setdefault("returnCountOnly", "true")
    request = urllib.request.Request(f"{INDEX}/{layer}/query", data=urllib.parse.urlencode(data).encode())
    with urllib.request.urlopen(request, timeout=300) as response:
        answer = json.load(response)
    if "error" in answer:
        raise SystemExit(f"layer {layer}: {answer['error']}")
    return answer


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("region", help="REGION_NAME, e.g. 'Omineca Natural Resource Region'")
    parser.add_argument("--tolerance", type=float, default=0.002, help="simplification, degrees")
    args = parser.parse_args()
    whole = region(args.region)
    shapes = {
        "inside_1km": whole.buffer(-EDGE_DEG).simplify(args.tolerance),
        "region": whole.simplify(args.tolerance),
        "outside_1km": whole.buffer(EDGE_DEG).simplify(args.tolerance),
    }
    out = {"region": args.region, "tolerance_deg": args.tolerance, "products": {}}
    for layer, label in PRODUCTS.items():
        counts = {k: query(layer, g)["count"] for k, g in shapes.items()}
        counts["distinct_sheets"] = query(layer, shapes["region"], returnDistinctValues="true",
                                          outFields="maptile")["count"]
        out["products"][label] = counts
    stats = json.dumps([{"statisticType": "count", "onStatisticField": "OBJECTID", "outStatisticFieldName": "n"}])
    years = query(4, shapes["region"], groupByFieldsForStatistics="year", outStatistics=stats)
    out["point_clouds_by_year"] = dict(sorted((f["attributes"]["year"], f["attributes"]["n"])
                                              for f in years["features"]))
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
