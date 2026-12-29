"""Count who is near the corridor twin's gas pipelines. See docs/corridor-twin.md.

    pip install -r scripts/corridor/requirements-twin.txt
    python scripts/corridor/people.py fetch CACHE   # about 75 MB from OpenStreetMap, the census and DataBC
    python scripts/corridor/people.py build CACHE   # writes src/pages/dev-corridor/twin/data/people.json

Run it after `twin.py build`: it measures along the lines written there. Only counts leave this script. No building's
place, and nobody's address, is written.

The number of people is an estimate. The census counts them by block, and a block here can cover 100 km2, so it is
spread two ways: evenly over the block's ground, and over the block's mapped buildings at no more than the block's own
average household each. The two are kept apart, because how far they differ is how little is known.
"""

import argparse
import csv
import json
import math
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

import shapely
from shapely.geometry import LineString, Point, Polygon, box, shape
from shapely.ops import unary_union

from twin import ALBERS, OSM, OUT, WFS, metric, write

STEP = 100  # metres between the places counted from
FAR = (1000, 2000, 2500, 3000)  # metres, the wider rings counted round the rupture on record

# The most each pipe was approved to run at and what it ran at when it last broke, from the Transportation Safety
# Board: P18H0088 sections 1.3 and 1.7 for the 36-inch loop, P00H0037 for the 30-inch line between stations 8A and 8B.
PIPES = {
    "westcoast-north": {"file": "shelley", "diameterMm": 914.4, "maxKpa": 6453, "ranKpa": 6364},
    "westcoast": {"file": "coldwater", "diameterMm": 762.0, "maxKpa": 6453, "ranKpa": 5599},
}
# Boxes that hold 2 km either side of each line. The service refuses more than 50,000 points at once.
BOXES = {
    "shelley": ("-122.74,54.03,-122.54,54.13", "-122.74,53.95,-122.54,54.03", "-122.70,53.87,-122.54,53.95"),
    "coldwater": ("-121.08,49.61,-120.87,49.74", "-121.07,49.74,-120.86,49.87", "-120.98,49.87,-120.84,50.03"),
}
BLOCKS = {"shelley": "-122.76,53.86,-122.52,54.15", "coldwater": "-121.10,49.60,-120.82,50.04"}
SOURCES = {
    # Statistics Canada's Geographic Attribute File, B.C. rows only, as the province republishes it.
    "census-blocks.csv": "https://catalogue.data.gov.bc.ca/dataset/4ed0c389-43ed-4b00-b1be-7c259f47b6a0"
    "/resource/6c8eeb86-bb56-48e8-b734-0d25d6a51a7b/download/2021_92-151_x_bc.csv",
}
for name, bounds in BLOCKS.items():
    SOURCES[f"blocks-{name}.json"] = (
        WFS + "WHSE_HUMAN_CULTURAL_ECONOMIC.CEN_CENSUS_DISSEM_BLOCKS_SVW&count=3000"
        "&propertyName=CENSUS_YEAR,DISSEMINATION_BLOCK_ID,GEOMETRY"
        f"&cql_filter=BBOX(GEOMETRY,{bounds},%27EPSG:4326%27)"
    )
for name, boxes in BOXES.items():
    for i, bounds in enumerate(boxes):
        SOURCES[f"near-{name}-{i}.xml"] = OSM + bounds

# Mapped as something nobody lives in. A plain `building=yes` is counted as a home, sheds and all.
NOT_HOMES = {
    "industrial", "hangar", "greenhouse", "control_tower", "church", "garage", "garages", "service", "warehouse",
    "commercial", "retail", "office", "shed", "barn", "farm_auxiliary", "roof", "toilets", "roundhouse", "school",
    "hospital", "transformer_tower", "storage_tank", "ruins", "construction",
}  # fmt: skip
# Places that hold many people, or people slow to leave, after the "identified sites" of 49 CFR 192.903.
CROWDS = {
    "school": "school", "kindergarten": "daycare", "childcare": "daycare", "hospital": "hospital", "clinic": "clinic",
    "nursing_home": "care home", "social_facility": "care home", "prison": "prison",
    "place_of_worship": "place of worship", "community_centre": "community hall", "camp_site": "campground",
    "caravan_site": "campground", "playground": "playground", "sports_centre": "sports centre",
}  # fmt: skip


def fetch(cache: Path) -> None:
    cache.mkdir(parents=True, exist_ok=True)
    for name, url in SOURCES.items():
        target = cache / name
        if target.exists():
            continue
        print("fetching", name, flush=True)
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        for wait in (15, 45, 90, 0):
            try:
                with urllib.request.urlopen(request, timeout=300) as response:
                    target.write_bytes(response.read())
                break
            except urllib.error.HTTPError as error:
                # OpenStreetMap asks big readers to wait a little.
                if error.code != 429 or not wait:
                    raise
                time.sleep(wait)


def impact_radius(kpa: float, mm: float) -> float:
    """Metres. r = 0.69 sqrt(p d^2) in feet, psi and inches, natural gas only: 49 CFR 192.903."""
    return 0.69 * math.sqrt(kpa / 6.894757 * (mm / 25.4) ** 2) * 0.3048


def mapped(cache: Path, name: str):
    """Mapped buildings, and the places on `CROWDS`, each once."""
    buildings, crowds = {}, {}
    for path in sorted(cache.glob(f"near-{name}-*.xml")):
        root = ET.parse(path).getroot()
        nodes = {n.get("id"): (float(n.get("lon")), float(n.get("lat"))) for n in root.iter("node")}
        for item in [*root.iter("way"), *root.iter("node")]:
            tags = {t.get("k"): t.get("v") for t in item.findall("tag")}
            crowd = next((CROWDS[tags[k]] for k in ("amenity", "tourism", "leisure") if tags.get(k) in CROWDS), None)
            if "building" not in tags and not crowd:
                continue
            if item.tag == "node":
                place = Point(float(item.get("lon")), float(item.get("lat")))
            else:
                ring = [nodes[n.get("ref")] for n in item.findall("nd") if n.get("ref") in nodes]
                if len(ring) < 4:
                    continue
                place = Polygon(ring)
            key = item.tag + item.get("id")
            if "building" in tags:
                buildings[key] = (tags["building"] not in NOT_HOMES and not crowd, metric(place))
            if crowd:
                crowds[key] = (crowd, metric(place))
    return list(buildings.values()), list(crowds.values())


def census(cache: Path, name: str):
    counts = {}
    with (cache / "census-blocks.csv").open(encoding="latin1") as rows:
        for row in csv.DictReader(rows):
            counts[row["DBUID_IDIDU"]] = tuple(
                int(row[key] or 0) for key in ("DBPOP2021_IDPOP2021", "DBTDWELL2021_IDTLOG2021", "DBURDWELL2021_IDRHLOG2021")
            )
    found = {}
    for feature in json.loads((cache / f"blocks-{name}.json").read_text())["features"]:
        tags = feature["properties"]
        assert tags["CENSUS_YEAR"] == 2021
        found[tags["DISSEMINATION_BLOCK_ID"]] = metric(shapely.make_valid(shape(feature["geometry"])))
    return [(area, *counts[number]) for number, area in found.items()]


class Ground:
    """Everything counted round one line."""

    def __init__(self, cache: Path, name: str):
        self.buildings, self.crowds = mapped(cache, name)
        self.blocks = census(cache, name)
        self.seen = unary_union([metric(box(*map(float, b.split(",")))) for b in BOXES[name]])
        areas = shapely.STRtree([area for area, *_ in self.blocks])
        self.block = []
        for _, place in self.buildings:
            hits = areas.query(place.centroid, predicate="within")
            self.block.append(int(hits[0]) if len(hits) else None)
        homes = Counter(at for at, (home, _) in zip(self.block, self.buildings) if home and at is not None)
        self.each = []
        for i, (_, people, _, lived) in enumerate(self.blocks):
            self.each.append(min(people / homes[i], people / max(1, lived)) if homes[i] else 0)
        # Blocks wholly inside the boxes, where a count of buildings can be held against the census.
        self.whole = [(i, dwellings) for i, (area, _, dwellings, _) in enumerate(self.blocks) if self.seen.contains(area)]
        self.homes = homes

    def by_building(self, place, metres):
        near = [i for i, (_, shape_) in enumerate(self.buildings) if shape_.distance(place) <= metres]
        return near, sum(self.each[self.block[i]] for i in near if self.buildings[i][0] and self.block[i] is not None)

    def by_area(self, ground):
        return sum(people * area.intersection(ground).area / area.area for area, people, *_ in self.blocks if people)


def build(cache: Path) -> None:
    out = {"census": 2021, "mapped": "2026-12", "step": STEP, "lines": {}, "rupture": None}
    for line_id, pipe in PIPES.items():
        built = json.loads((OUT / f"{pipe['file']}.json").read_text())
        line = metric(LineString(next(item["path"] for item in built["lines"] if item["id"] == line_id)))
        ground = Ground(cache, pipe["file"])
        radius = impact_radius(pipe["maxKpa"], pipe["diameterMm"])
        stations = [line.interpolate(at) for at in range(0, int(line.length) + 1, STEP)]
        rings = [place.buffer(radius, 32) for place in stations]
        back = math.ceil(2 * radius / STEP) + 1
        near = [set(ground.by_building(place, radius)[0]) for place in stations]
        worth = [
            ground.each[ground.block[i]] if home and ground.block[i] is not None else 0
            for i, (home, _) in enumerate(ground.buildings)
        ]

        def people(found):
            return round(sum(worth[i] for i in found), 1)

        # At each place: how many are in its ring, and how many of them were not in the ring before it. A stretch holds
        # its first ring and every newcomer after.
        rows = []
        for k, found in enumerate(near):
            new = found - near[k - 1] if k else found
            fresh = rings[k].difference(unary_union(rings[max(0, k - back) : k])) if k else rings[k]
            rows.append(
                [
                    len(found),
                    len(new),
                    people(found),
                    people(new),
                    round(ground.by_area(rings[k]), 1),
                    round(ground.by_area(fresh), 2),
                ]
            )
        # A line that turned back on itself would count a building twice: hold the sums to a straight count.
        worst = 0
        for first in range(0, len(near), 10):
            for last in (first + 10, first + 50, len(near) - 1):
                part = near[first : last + 1]
                exact = len(set().union(*part))
                worst = max(worst, abs(exact - rows[first][0] - sum(row[1] for row in rows[first + 1 : last + 1])))
        crowds = []
        for kind, place in ground.crowds:
            at = [k for k, station in enumerate(stations) if station.distance(place) <= radius]
            if at:
                crowds.append([kind, at[0], at[-1]])
        beside = [(i, d) for i, d in ground.whole if ground.blocks[i][0].distance(line) <= 2000 and d]
        out["lines"][line_id] = {
            "diameterMm": pipe["diameterMm"],
            "maxKpa": pipe["maxKpa"],
            "ranKpa": pipe["ranKpa"],
            "radiusM": round(radius, 1),
            "lengthM": round(line.length),
            "columns": ["buildings", "newBuildings", "byHome", "newByHome", "byArea", "newByArea"],
            "rows": rows,
            "crowds": crowds,
            # Census blocks within 2 km with homes in them, and how many have fewer buildings on the map than homes.
            "blocks": len(beside),
            "short": sum(ground.homes[i] < d for i, d in beside),
        }
        print(line_id, f"{radius:.1f} m,", len(set().union(*near)), "buildings, counted twice at most", worst)
        if pipe["file"] == "shelley":
            broke = Point(*ALBERS.transform(*built["incidents"][0]["point"]))
            counted = []
            for metres in (radius, *FAR):
                found, homes = ground.by_building(broke, metres)
                counted.append([round(metres), len(found), round(homes), round(ground.by_area(broke.buffer(metres, 64)))])
            out["rupture"] = {"id": built["incidents"][0]["id"], "columns": ["metres", "buildings", "byHome", "byArea"], "rings": counted}
            print(counted)
    write("people", out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=("fetch", "build"))
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    fetch(args.cache) if args.step == "fetch" else build(args.cache)
