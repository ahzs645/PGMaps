"""Prepare the Nevada street and track underlay for the two interactive maps.

    python3 scripts/michael-simulator/roads.py /path/to/nevada-latest.osm.pbf

Needs GDAL's Python bindings with OSM and GEOS plus the normal PGMaps npm
install. The Nevada extract from https://download.geofabrik.de/north-america/us/nevada.html
stays outside the checkout. See public/licenses/michael-roads/Field-references.md.
"""

import argparse
from collections import defaultdict
from hashlib import file_digest
import json
from pathlib import Path
import subprocess

from osgeo import gdal, ogr, osr

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "src/pages/dev-michael-simulator/matching/roads.geojson"
LEVELS = {
    "highway": ("motorway", "trunk", "primary", "secondary"),
    "connector": ("tertiary", "unclassified"),
    "street": ("residential", "living_street", "road"),
    "track": ("track",),
}
GROUP = {tag: key for key, tags in LEVELS.items() for tag in tags}


def projection(code):
    system = osr.SpatialReference()
    system.ImportFromEPSG(code)
    system.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return system


def windows(project):
    # Read only the public trip geometry. No camera or film input.
    points = json.loads(subprocess.check_output([
        "node", "--import", "tsx", "--input-type=module", "-e",
        "import {legs} from './src/pages/dev-michael-simulator/core/route.ts';"
        "process.stdout.write(JSON.stringify(legs.map(leg=> leg.points)))",
    ], cwd=ROOT))
    corridor = ogr.CreateGeometryFromJson(json.dumps({
        "type": "LineString", "coordinates": [points[0][0]] + [p for leg in points[1:] for p in leg[1:]]
    }))
    towns = ogr.CreateGeometryFromJson(json.dumps({
        "type": "MultiPoint", "coordinates": [leg[-1] for leg in points]
    }))
    corridor.Transform(project)
    towns.Transform(project)
    return {
        "highway": corridor.Buffer(10000, 8),
        "connector": corridor.Buffer(5000, 8),
        "track": corridor.Buffer(2500, 8),
        "street": towns.Buffer(1250, 8),
    }


def lines(geometry):
    if geometry.GetGeometryName() == "LINESTRING":
        if geometry.GetPointCount() >= 2:
            yield geometry
    else:
        for part in geometry:
            yield from lines(part)


def build(source):
    gdal.UseExceptions()
    ogr.UseExceptions()
    wgs, utm = projection(4326), projection(32611)
    project = osr.CoordinateTransformation(wgs, utm)
    back = osr.CoordinateTransformation(utm, wgs)
    masks = windows(project)
    prepared = {key: mask.CreatePreparedGeometry() for key, mask in masks.items()}
    paths = defaultdict(list)
    dataset = gdal.OpenEx(str(source), gdal.OF_VECTOR, allowed_drivers=["OSM"])
    dataset.ExecuteSQL("SET interest_layers = lines")
    ways = dataset.GetLayerByName("lines")
    ways.SetAttributeFilter("highway IS NOT NULL")
    for way in ways:
        kind = GROUP.get(way["highway"].removesuffix("_link"))
        if not kind:
            continue
        tags = way["other_tags"] or ""
        if '"access"=>"private"' in tags or '"access"=>"no"' in tags:
            continue
        road = way.GetGeometryRef().Clone()
        road.Transform(project)
        if not prepared[kind].Intersects(road):
            continue
        if not prepared[kind].Contains(road):
            road = road.Intersection(masks[kind])
        for part in lines(road):
            simple = part.Simplify(3)
            simple.Transform(back)
            coords = [(round(x, 5), round(y, 5)) for x, y in simple.GetPoints(2)]
            # The clipping operation can leave a centimetre-long fragment.
            if len(set(coords)) >= 2:
                paths[kind].append(coords)

    result = {
        "type": "FeatureCollection",
        "attribution": "© OpenStreetMap contributors",
        "copyright": "https://www.openstreetmap.org/copyright",
        "license": "https://opendatacommons.org/licenses/odbl/1-0/",
        "source": "https://download.geofabrik.de/north-america/us/nevada.html",
        "features": [],
    }
    with source.open("rb") as file:
        result["inputSHA256"] = file_digest(file, "sha256").hexdigest()
    # Connectors need a wider window through the desert, but use the same
    # symbol as town streets. Avoid a second layer and a second style rule.
    paths["street"].extend(paths.pop("connector"))
    for kind in ("highway", "street", "track"):
        group = paths[kind]
        if not group:
            raise ValueError(f"No {kind} lines found. Check the input and GDAL OSM driver.")
        result["features"].append({
            "type": "Feature", "properties": {"kind": kind},
            "geometry": {"type": "MultiLineString", "coordinates": group},
        })
        print(kind, len(group), "lines", sum(map(len, group)), "vertices")
    OUT.write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf8")
    print(OUT, OUT.stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    build(parser.parse_args().source)
