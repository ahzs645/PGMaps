"""Audit FAIB coordinates and visit dates before using plots for 2024 LiDAR."""

import csv
import json
from collections import Counter
from io import StringIO
from pathlib import Path

import requests
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import transform

URL = "https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/"
PROGRAMS = ["psp", "non_psp/publish_province"]


def load(program, table):
    r = requests.get(f"{URL}{program}/faib_{table}.csv", timeout=150)
    r.raise_for_status()
    return csv.DictReader(StringIO(r.content.decode("utf-8-sig", errors="replace")))


def inspect(root):
    project = Transformer.from_crs(4326, 3153, always_xy=True).transform
    boundary = shape(
        json.loads((root / "boundary.geojson").read_text())["features"][0]["geometry"]
    )
    city = transform(project, boundary)
    summary = {}
    for program in PROGRAMS:
        records = list(load(program, "header"))
        sites = {}
        for row in records:
            if not (row["Longitude"] and row["Latitude"]):
                continue
            p = Point(*project(float(row["Longitude"]), float(row["Latitude"])))
            if city.covers(p):
                sites[row["SITE_IDENTIFIER"]] = row["UTM_SOURCE"]
        visits = (
            [
                r
                for r in load(program, "sample_byvisit")
                if r["SITE_IDENTIFIER"] in sites and r["MEAS_YR"]
            ]
            if sites
            else []
        )
        good = {
            r["SITE_IDENTIFIER"]
            for r in visits
            if sites[r["SITE_IDENTIFIER"]] in ("PPP", "DGPS")
            and abs(int(r["MEAS_YR"]) - 2024) <= 1
        }
        summary[program] = dict(
            rows=len(records),
            inside=len(sites),
            source=dict(Counter(sites.values())),
            years=dict(Counter(r["MEAS_YR"] for r in visits)),
            eligible_sites=len(good),
        )
    return summary


if __name__ == "__main__":
    import sys
    import time

    start = time.perf_counter()
    results = inspect(Path(sys.argv[1]))
    results["seconds"] = time.perf_counter() - start
    print(results)
    Path("plots.json").write_text(json.dumps(results, indent=2))
