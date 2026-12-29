"""Cache public BC soil parent materials, crossings and fish evidence for a fixed pilot."""

import json
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from rasterio.warp import transform_bounds

from prepare import manifest, t

TABLES = {
    "soil": (
        "WHSE_TERRESTRIAL_ECOLOGY.STE_SOIL_SURVEYS_MVW",
        "SHAPE",
        "SIFT_ID,SOILNAME_1,PERCENT_1,DRAIN_1,TEXTURE_1,COFRAG_1,MDEP_1",
    ),
    "forest": (
        "WHSE_FOREST_TENURE.RRI_BRIDGES_MAJOR_CULVERTS_SP",
        "SHAPE",
        "CROSSING_SITE_STATUS_CODE,STRUCTURE_TYPE_CLASS_CODE,CULVERT_TYPE,CROSSING_SITE_TYPE_DESC",
    ),
    "road": (
        "WHSE_IMAGERY_AND_BASE_MAPS.MOT_CULVERTS_SP",
        "GEOMETRY",
        "CULVERT_ID,CULVERT_TYPE",
    ),
    "psc": (
        "WHSE_FISH.PSCIS_ASSESSMENT_SVW",
        "GEOMETRY",
        "STREAM_CROSSING_ID,CURRENT_CROSSING_TYPE_CODE,CURRENT_BARRIER_RESULT_CODE,CROSSING_TYPE_CODE,BARRIER_RESULT_CODE",
    ),
    "fish": (
        "WHSE_FISH.FISS_FISH_OBSRVTN_PNT_SP",
        "GEOMETRY",
        "FISH_OBSERVATION_POINT_ID,POINT_TYPE_CODE,SPECIES_CODE",
    ),
    "obstacle": (
        "WHSE_FISH.FISS_OBSTACLES_PNT_SP",
        "GEOMETRY",
        "FISH_OBSTACLE_POINT_ID,OBSTACLE_CODE",
    ),
}


def jobs():
    grouped = defaultdict(list)
    for r in t.read(Path("features/history.json")):
        if "cells" in r:
            grouped[r["site"], r["sheet"]].append(r)
    for i in manifest:
        box = t.read(t.product(i) / "summary.json")["bounds"]
        yield str(i), i, box, 1500, t.read(Path(f"features/{i}.json"))
    for (i, sheet), rows in sorted(grouped.items()):
        x, y, w, h = rows[0]["grid"]
        yield f"{i}-{sheet}", i, [x, y - h, x + w, y], 1000, rows


def fetch(args):
    kind, n, boxes = args
    table, geom, cols = TABLES[kind]
    filters = []
    for x, y, a, b in boxes:
        bounds = transform_bounds(3153, 4326, x, y, a, b)
        filters.append(
            "BBOX("
            + geom
            + ","
            + ",".join(f"{v:.7f}" for v in bounds)
            + ",'EPSG:4326')"
        )
    cache = Path(f"inputs/{kind}-{n}.json")
    if not cache.exists():
        params = {
            "service": "WFS",
            "request": "GetFeature",
            "version": "2.0.0",
            "typeName": table,
            "propertyName": f"{geom},OBJECTID,{cols}",
            "count": 5000,
            "srsName": "EPSG:4326",
            "outputFormat": "application/json",
            "CQL_FILTER": " OR ".join(filters),
        }
        url = "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params)
        for k in range(3):
            try:
                with urlopen(url, timeout=80) as response:
                    raw = response.read()
                if not raw.lstrip().startswith(b"{"):
                    raise ValueError(raw[:350])
                payload = json.loads(raw)
                count = len(payload["features"])
                assert count < 5000 and str(payload.get("numberMatched", count)) in [
                    str(count),
                    "unknown",
                ]
                cache.write_bytes(raw)
                break
            except (ValueError, OSError, KeyError):
                if k == 2:
                    raise
                time.sleep(2**k)
    return len(t.read(cache)["features"])


def records(kind):
    objs = {}
    for file in sorted(Path("inputs").glob(kind + "-*.json")):
        for f in t.read(file)["features"]:
            if f.get("geometry"):
                objs[f["properties"]["OBJECTID"]] = f
    return list(objs.values())


if __name__ == "__main__":
    Path("inputs").mkdir(exist_ok=True)
    bounds = []
    soils = []
    for key, i, (x, y, a, b), pad, rows in jobs():
        bounds.append((x - pad, y - pad, a + pad, b + pad))
        soils.append(
            (
                min(p["x"] for p in rows) - 10,
                min(p["y"] for p in rows) - 10,
                max(p["x"] for p in rows) + 10,
                max(p["y"] for p in rows) + 10,
            )
        )
    start = time.perf_counter()
    with ThreadPoolExecutor(3) as pool:
        for kind in TABLES:
            boxes = soils if kind == "soil" else bounds
            n = 4 if kind == "soil" else 12
            calls = list(
                pool.map(
                    fetch,
                    [(kind, k, boxes[k : k + n]) for k in range(0, len(boxes), n)],
                )
            )
            data = records(kind)
            print(
                kind,
                len(calls),
                len(data),
                round(time.perf_counter() - start, 2),
                flush=True,
            )
            for col in TABLES[kind][2].split(","):
                if not col.endswith("_ID"):
                    print(
                        col,
                        Counter(f["properties"][col] for f in data).most_common(6),
                        flush=True,
                    )
