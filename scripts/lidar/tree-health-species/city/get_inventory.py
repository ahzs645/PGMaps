"""Download the City's tree inventory and 750 m tile index, and list the tiles with the most labelled trees."""

import json
from collections import Counter, defaultdict

from common import SERVICES, WORK, bounds, get_json
from labels import group, old_enough

LAYER = f"{SERVICES}/OpenData_ParkData/FeatureServer/0"
INDEX = f"{SERVICES}/CPG_Tile_Index_750m/FeatureServer/6"
QUERY = "/query?where=1%3D1&outFields=*&outSR=26910&resultRecordCount=2000&f=json"

if __name__ == "__main__":
    trees = []
    while rows := get_json(f"{LAYER}{QUERY}&resultOffset={len(trees)}")["features"]:
        trees += rows
    json.dump(trees, open(WORK / "trees.json", "w"))
    index = get_json(INDEX + QUERY)["features"]
    json.dump(index, open(WORK / "index.json", "w"))
    print(len(trees), "trees,", len(index), "tiles")

    boxes = {n: bounds(n) for n in (str(f["attributes"]["IndexNumber"]) for f in index)}
    per_tile = defaultdict(Counter)
    for t in trees:
        label = group(t["attributes"])
        if not label or not old_enough(t["attributes"]):
            continue
        x, y = t["geometry"]["x"], t["geometry"]["y"]
        for n, (x0, y0, x1, y1) in boxes.items():
            if x0 <= x < x1 and y0 <= y < y1:
                per_tile[n][label] += 1
                break
    for n, c in sorted(per_tile.items(), key=lambda q: -sum(q[1].values()))[:20]:
        print(n, sum(c.values()), dict(c))
