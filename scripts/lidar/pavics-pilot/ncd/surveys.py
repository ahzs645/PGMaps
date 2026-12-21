"""Stage public BC surveys and fish observations around the paired sites on PAVICS."""

import csv
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from rasterio.warp import transform_bounds

TABLES = {
    "fiss": (
        "FISS_STREAM_SAMPLE_SITES_SP",
        "STREAM_SAMPLE_SITE_ID,SURVEY_DATE,SURVEYED_LENGTH,CHANNEL_WIDTH,WETTED_WIDTH,DOMINANT_BED_MATERIAL,BED_MORPHOLOGY,FISHERIES_SENSITIVE_ZONE_IND,VISIBLE_CHANNEL_IND,INTERMITTENT_IND,SITE_COMMENTS",
    ),
    "psc": (
        "PSCIS_ASSESSMENT_SVW",
        "STREAM_CROSSING_ID,ASSESSMENT_DATE,LOCATION_CONFIDENCE_IND,DOWNSTREAM_CHANNEL_WIDTH,FISH_OBSERVED_IND,HABITAT_VALUE_CODE,BARRIER_RESULT_CODE,ASSESSMENT_COMMENT",
    ),
    "hab": (
        "PSCIS_HABITAT_CONFIRMATION_SVW",
        "STREAM_CROSSING_ID,ASSMT_DATE,HABCONF_VERIFIED_HABITAT_IND,HABCONF_COMMENTS",
    ),
    "fish": (
        "FISS_FISH_OBSRVTN_PNT_SP",
        "FISH_OBSERVATION_POINT_ID,OBSERVATION_DATE,SPECIES_CODE,POINT_TYPE_CODE",
    ),
    "obstacles": (
        "FISS_OBSTACLES_PNT_SP",
        "FISH_OBSTACLE_POINT_ID,SURVEY_DATE,OBSTACLE_CODE,HEIGHT",
    ),
}


def fetch(job):
    key, ids, queries = job
    target = Path("survey") / f"{key}-{ids[0]}.json"
    if not target.exists():
        table, columns = TABLES[key]
        params = {
            "service": "WFS",
            "version": "2.0.0",
            "request": "GetFeature",
            "typeName": "WHSE_FISH." + table,
            "outputFormat": "application/json",
            "srsName": "EPSG:4326",
            "count": 5000,
            "propertyName": "GEOMETRY,OBJECTID," + columns,
            "CQL_FILTER": " OR ".join(queries),
        }
        for n in range(3):
            try:
                with urlopen(
                    "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urlencode(params),
                    timeout=45,
                ) as f:
                    raw = f.read()
                data = json.loads(raw)
                count = len(data["features"])
                assert count < 5000 and str(data.get("numberMatched", count)) in (
                    "unknown",
                    str(count),
                )
                target.write_bytes(raw)
                break
            except (ValueError, OSError, KeyError) as e:
                if n == 2:
                    print("FAILED", key, ids, str(e)[:95], flush=True)
                    return False
                time.sleep(2 + n)
    items = json.loads(target.read_bytes())["features"]
    matches = sum(
        bool(
            re.search(
                r"\b(?:HC[- ]?)?NCDs?\b|non.?class(?:ified)? drainage",
                str(f["properties"]),
                re.IGNORECASE,
            )
        )
        for f in items
    )
    print(key, ids[0], len(items), matches, flush=True)
    return True


def main():
    start = time.perf_counter()
    Path("survey").mkdir(exist_ok=True)
    with Path("pairs.csv").open() as src:
        ids = [int(r["area"]) for r in csv.DictReader(src)]
    assert len(set(ids)) == len(ids) == 26
    boxes = []
    for i in ids:
        x, y, X, Y = json.loads(Path(f"../products/{i}/summary.json").read_bytes())[
            "bounds"
        ]
        b = transform_bounds(3153, 4326, x - 1100, y - 1100, X + 1100, Y + 1100)
        boxes.append(
            "BBOX(GEOMETRY," + ",".join(f"{a:.7f}" for a in b) + ",'EPSG:4326')"
        )
    jobs = [
        (k, ids[i : i + 6], boxes[i : i + 6])
        for k in TABLES
        for i in range(0, len(ids), 6)
    ]
    with ThreadPoolExecutor(3) as pool:
        done = list(pool.map(fetch, jobs))
    print(time.perf_counter() - start, sum(done), len(done))
    assert all(done)


if __name__ == "__main__":
    main()
