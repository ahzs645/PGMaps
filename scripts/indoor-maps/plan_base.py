#!/usr/bin/env python3
"""Write `campus-region.json`: the roads and rivers under the campus plan's maps of the city.

    python3 scripts/indoor-maps/plan_base.py ROADS.geojson RIVERS.geojson

ROADS is the City of Prince George's open road centrelines, RIVERS the province's Freshwater Atlas rivers
(WHSE_BASEMAPPING.FWA_RIVERS_POLY), both in longitude and latitude. See docs/indoor-maps.md.
"""

import json
import sys
from pathlib import Path

from shapely.geometry import MultiLineString, box, shape
from shapely.ops import linemerge, unary_union

OUT = Path(__file__).parents[2] / "src/pages/dev-indoor-maps/campus-region.json"
#: West, south, east, north of both city maps.
FRAME = box(-122.885, 53.855, -122.72, 53.93)
#: About 6 m.
NEAR = 0.00007
#: Highways and arterials in the city's road classes.
MAIN = {2, 3}
#: Lanes and roads without a name, and forest roads.
LEFT_OUT = {7, 8}


def parts(geometry, kind):
    if geometry.is_empty:
        return []
    return [g for g in getattr(geometry, "geoms", [geometry]) if g.geom_type == kind]


def places(line):
    return [[round(x, 5), round(y, 5)] for x, y in line.coords]


def lines(features):
    whole = [g for f in features for g in parts(shape(f["geometry"]).intersection(FRAME), "LineString")]
    merged = linemerge(MultiLineString(whole))
    return [places(g.simplify(NEAR)) for g in parts(merged, "LineString") if g.length > 5 * NEAR]


def main(roads, rivers):
    roads = [f for f in json.loads(Path(roads).read_text())["features"]]
    roads = [f for f in roads if f["geometry"] and f["properties"]["RoadClass"] not in LEFT_OUT]
    water = unary_union([shape(f["geometry"]).buffer(0) for f in json.loads(Path(rivers).read_text())["features"]])
    base = {
        "main": lines([f for f in roads if f["properties"]["RoadClass"] in MAIN]),
        "streets": lines([f for f in roads if f["properties"]["RoadClass"] not in MAIN]),
        "water": [
            [places(ring) for ring in (area.exterior, *(r for r in area.interiors if r.length > 0.002))]
            for area in parts(water.intersection(FRAME).simplify(NEAR), "Polygon")
            if area.area > 1e-6
        ],
    }
    rows = ",\n".join(json.dumps(k) + ":" + json.dumps(v, separators=(",", ":")) for k, v in base.items())
    OUT.write_text("{\n" + rows + "\n}\n")
    print({k: len(v) for k, v in base.items()}, OUT.stat().st_size)


if __name__ == "__main__":
    main(*sys.argv[1:])
