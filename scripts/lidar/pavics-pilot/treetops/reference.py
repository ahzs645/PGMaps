"""Fetch only public park-tree and infrastructure fields for the PG trial."""

import json
import time
from pathlib import Path

import requests

ROOT = "https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/"
TRANSPORT = "Transportation_Infrastructure/MapServer/"
LAYERS = {
    "trees": (
        "Parks/MapServer/0",
        "TreePlantDate,YearPlanted,TreeRemoveDate,GenusName,SpeciesName,CommonName",
    ),
    "lights": (TRANSPORT + "19", ""),
    "signals": (TRANSPORT + "3", ""),
    "bridges": (TRANSPORT + "7", ""),
}


def get(url, **params):
    for attempt in range(4):
        try:
            res = requests.get(url, params={"where": "1=1", **params}, timeout=90)
            res.raise_for_status()
            parsed = res.json()
            if "error" in parsed:
                raise ValueError(str(parsed["error"])[:240])
            return parsed
        except (requests.RequestException, ValueError):
            if attempt == 3:
                raise
            time.sleep(2**attempt)


def cache(name, layer, fields):
    target = Path(name + ".geojson")
    if target.exists():
        return
    url = ROOT + layer + "/query"
    response = get(url, f="json", returnIdsOnly="true")
    key = response["objectIdFieldName"]
    ids = sorted(response["objectIds"])
    # The light layer assigns ESRI_OID anew on each page. Several lamps
    # can reference one pole. Order by pole and compare the entire multiset
    # of pole locations with a second, differently paginated read.
    if name == "lights":
        key = "PoleAssID"

    def pages(size):
        for offset in range(0, len(ids), size):
            batch = get(
                url,
                f="geojson",
                outSR=4326,
                returnGeometry="true",
                returnZ="false",
                orderByFields=key,
                resultOffset=offset,
                resultRecordCount=size,
                outFields=key + ("," + fields if fields else ""),
            )
            yield from batch["features"]

    rows = list(pages(1000))
    if name == "lights":

        def locations(features):
            return sorted(
                (str(r["properties"][key]), tuple(r["geometry"]["coordinates"]))
                for r in features
            )

        ok = locations(rows) == locations(pages(750))
    else:
        ok = [r["properties"][key] for r in rows] == ids
    if (
        not ids
        or len(rows) != len(ids)
        or not ok
        or any(not f.get("geometry") for f in rows)
    ):
        raise ValueError(f"{name}: incomplete or inconsistent response")
    tmp = target.with_suffix(".tmp")
    tmp.write_text(json.dumps(dict(type="FeatureCollection", features=rows)))
    tmp.replace(target)
    print(name, len(rows), flush=True)


if __name__ == "__main__":
    for key_name, (source, columns) in LAYERS.items():
        cache(key_name, source, columns)
