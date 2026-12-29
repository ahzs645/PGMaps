"""Extract consecutive mapped supports from one OSM XML power way."""

import argparse
import json
import xml.etree.ElementTree as ET
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("xml", type=Path)
parser.add_argument("way", type=int)
parser.add_argument("first", type=int)
parser.add_argument("last", type=int)
parser.add_argument("output", type=Path)
args = parser.parse_args()

root = ET.parse(args.xml)
way = root.find(f"way[@id='{args.way}']")
if way is None or way.find("tag[@k='power'][@v='line']") is None:
    parser.error("Expected a power=line way in a small OSM XML extract")
refs = [int(nd.attrib["ref"]) for nd in way.iter("nd")]
if any(refs.count(node) != 1 for node in (args.first, args.last)):
    parser.error("Select unambiguous endpoints on the same way")
start, end = refs.index(args.first), refs.index(args.last)
if start >= end:
    parser.error("Use two different endpoints in way order")
refs = refs[start : end + 1]
if len(set(refs)) != len(refs):
    parser.error("Split the route at repeated nodes")
nodes = {int(node.attrib["id"]): node for node in root.iter("node")}
features = []
for position, node_id in enumerate(refs, 1):
    node = nodes.get(node_id)
    if node is None or node.find("tag[@k='power'][@v='tower']") is None:
        parser.error(f"Review node {node_id}. Missing or untagged support")
    features.append(
        {
            "type": "Feature",
            "properties": {
                "osm_id": node_id,
                "position": position,
                "source_way": args.way,
                "power": "tower",
            },
            "geometry": {
                "type": "Point",
                "coordinates": [float(node.attrib["lon"]), float(node.attrib["lat"])],
            },
        }
    )
collection = {
    "type": "FeatureCollection",
    "attribution": "© OpenStreetMap contributors / ODbL 1.0 https://www.openstreetmap.org/copyright",
    "source": f"https://www.openstreetmap.org/way/{args.way}",
    "features": features,
}
args.output.write_text(json.dumps(collection, indent=2) + "\n")
