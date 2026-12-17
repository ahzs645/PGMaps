"""Build the UNBC dev viewer's small, data-only packet from the two uploads."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

DEST = Path(__file__).resolve().parents[2] / "src/pages/dev-indoor-maps/trails.json"
SOURCE = "979ca7675b1b1b61d01e10757f10b4fd716dc1c94c035f148066547b3c4ba1ab"
WALK = "UNBC Outdoor Paths/UNBC.campus-walk-network/"
REVIEW = "UNBC Outdoor Paths/UNBC.campus-trails-review/"


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def load(archive, folder, name):
    data = archive.read(folder + name)
    checks = archive.read(folder + "SHA256SUMS.txt").decode().splitlines()
    require(any(row.split(None, 1) == [hashlib.sha256(data).hexdigest(), name] for row in checks), name)
    obj = json.loads(data)
    require(obj["sourceSha256"] == SOURCE, name)
    return obj


def select(record, *keys):
    return {k: record[k] for k in keys if k in record}


def build(kml, archive):
    require(hashlib.sha256(kml).hexdigest() == SOURCE, "Check the source KML revision")
    require(archive.read(WALK + "source/UNBC Trail Map.kml") == kml, "Wrong graph input")
    features = load(archive, REVIEW, "paths.geojson")["features"]
    proposals = load(archive, REVIEW, "connection-proposals.json")["proposals"]
    decisions = load(archive, WALK, "assumptions.json")["decisions"]
    graph = load(archive, WALK, "network.json")
    require(graph["routingEnabled"] and not graph["verifiedPublicAccess"]
            and not graph["accessibilityProfileEnabled"] and graph["coordinateSystem"] == "EPSG:4326",
            "Review the walk profile")
    paths = {}
    originals = ElementTree.fromstring(kml).findall(".//{*}Placemark")
    require(len(originals) == len(features) == 20, "Unexpected placemark count")
    for p, f in zip(originals, features):
        props = f["properties"]
        coords = [[float(x) for x in xyz.split(",")] for xyz in p.findtext(".//{*}coordinates").split()]
        geom = f["geometry"]
        require(p.get("id") == props["sourceId"] and p.findtext("{*}name") == props["originalName"]
                and (coords[0] if geom["type"] == "Point" else coords) == geom["coordinates"], props["reviewId"])
        paths[props["reviewId"]] = dict(select(props, "sourceId", "name", "originalName"), coordinates=coords)
    pending = {p["id"]: p for p in proposals}
    require(len(pending) == len(decisions) == 35, "Missing review records")
    review = []
    for decision in decisions:
        p = pending[decision["id"]]
        require(p["coordinate"] == decision["coordinate"] and p.get("targetCoordinate") == decision.get("targetCoordinate"), p["id"])
        review.append(select(decision, "id", "title", "kind", "coordinate", "targetCoordinate",
                             "gapMetres", "status", "floorSensitive", "reason"))
    nodes = {n["id"]: select(n, "coordinate", "assumptionIds") for n in graph["nodes"]}
    edges = []
    for edge in graph["edges"]:
        require(edge["bidirectional"] and edge["routingEnabled"] and edge["lengthMetres"] > 0, edge["id"])
        require(edge["geometry"]["coordinates"] == [nodes[edge[k]]["coordinate"] for k in ("from", "to")], edge["id"])
        edges.append(select(edge, "id", "from", "to", "lengthMetres", "sourceRoute", "assumptionId"))
    anchors = {a["id"]: a["node"] for a in graph["anchors"]}
    require(paths.keys() == anchors.keys() and len(nodes) == 338 and len(edges) == 344, "Unexpected graph revision")
    return {"sourceSha256": SOURCE, "paths": paths, "review": review, "anchors": anchors,
            "nodes": nodes, "edges": edges, "projection": graph["projectionForDistances"]}


if __name__ == "__main__":
    with zipfile.ZipFile(sys.argv[2]) as packet:
        result = build(Path(sys.argv[1]).read_bytes(), packet)
    DEST.write_text(json.dumps(result, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n", encoding="utf8")
