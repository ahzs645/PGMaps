"""Build the bundled BC hike guide from a local Hiker Atlas release.

Read only the routes bundle, never community posts, reviews, photos or reports.
The small search index and per-area members let Hermes open one park at a time.
"""
import argparse
import gzip
import json
import math
from collections import Counter
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

from pyproj import Transformer
from shapely.geometry import LineString
from shapely import transform

from bc_trails_dem import profiles

CREDIT = "Hiker Atlas · © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright"
TERRAIN = (
    "Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence "
    "and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. All rights reserved. "
    "The organisations in charge of the Copernicus programme by law or by delegation do not incur "
    "any liability for any use of the Copernicus WorldDEM-30."
)
KINDS = {
    "loop": "Loop", "out-and-back": "Out and back",
    "point-to-point": "Point to point", "one-way": "Point to point",
}


def itineraries(doc):
    for h in doc["day_hikes"]:
        yield "Day hike", h
    for h in doc["point_to_points"]:
        yield "Multi-day", h
    for camp in doc["base_camps"]:
        yield "Camp approach", camp
        for h in camp["hikes"]:
            yield "From camp", h
    for h in doc["stops"]:
        yield "Short walk", h


def point(p):
    if len(p) != 2 or not (-145 <= p[0] <= -110 and 45 <= p[1] <= 65):
        raise ValueError(f"Unexpected BC position {p}")
    return p


def places(h, r):
    seen = set()
    for kind, name, km, at in sorted(
        r["along"] + [["camp", s["name"], s["km"], s["at"]] for s in r["stopovers"]],
        key=lambda p: p[2],
    ):
        identity = (name, *point(at))
        if identity not in seen:
            seen.add(identity)
            yield [kind, name or kind.title(), km, at]
    if "camp" in h:
        yield ["camp", h["camp"], r["km"], point(h["at"])]
    elif "dest_at" in h and h["dest_kind"] != "trail" and not any(p[0] == h["dest"] for p in seen):
        yield [h["dest_kind"], h["dest"], None, point(h["dest_at"])]
    elif "to" in h and h["kind"] != "loop":
        yield ["finish", h["to"], r["km"], r["line"][-1]]


def build(source, out, date, cache, fetch):
    index = json.loads((source / "index.json").read_text())
    regions = json.loads((source / "regions.json").read_text())
    bc = next(s for c in regions["countries"] if c["slug"] == "canada"
              for s in c["states"] if s["slug"] == "british-columbia")
    release = index["bundle"]
    if not (release.endswith(".bin") and release[:-4].isdigit()):
        raise ValueError("Expected a numbered Hiker Atlas routes bundle")
    project = Transformer.from_crs(4326, 3005, always_xy=True).transform
    rows, details, sample = [], {}, []
    skipped = Counter()
    with (source / release).open("rb") as data:
        for area in bc["areas"]:
            slug = area["slug"]
            entries = details.setdefault(slug, {})
            for doc_id in area["ids"]:
                start, size = index["parks"][doc_id]
                data.seek(start)
                doc = json.loads(gzip.decompress(data.read(size)))
                if str(doc["park"]["id"]) not in area["ids"]:
                    raise ValueError(f"Index mismatch for {slug}")
                for kind, h in itineraries(doc):
                    r = h.get("route") or h["approach"]
                    line = [point(p) for p in r["line"]]
                    if len(line) < 2:
                        skipped["point only"] += 1
                        continue
                    key = r["route_key"]
                    if key in entries:
                        skipped["same line in area"] += 1
                        continue
                    geom = transform(LineString(line), project, interleaved=False)
                    if not geom.length or not math.isfinite(geom.length) or len(line) > 5000:
                        raise ValueError(f"Invalid line for {key}")
                    dest = h.get("dest") or h.get("camp") or h["to"]
                    title = h.get("name") or (h["from"] + " to " + dest if "to" in h else dest)
                    rows.append(dict(
                        area=area["name"], slug=slug, key=key, title=title, start=h["from"], destination=dest,
                        kind=kind, shape=KINDS[h.get("kind", "point-to-point")],
                        metres=round(r["km"] * 1000) or round(geom.length),
                        gain=round(r["gain"]), loss=round(r["loss"]), sac=r["max_sac"],
                        returnBy=h.get("return_by", ""), startAt=line[0],
                        road=round(r.get("road_share", 0) * 100),
                        features=sorted({p[0] for p in places(h, r)}),
                    ))
                    entries[key] = dict(line=line, via=r["via"], places=list(places(h, r)))
                    sample.append(((slug, key), geom, geom.length))
    if not rows or len(details) != bc["parks"] or not all(details.values()):
        raise ValueError("Missing BC routes or areas")
    # The operator prohibits descending the Grind, including as part of another itinerary.
    def edges(row):
        line = [tuple(p) for p in details[row["slug"]][row["key"]]["line"]]
        return set(zip(line, line[1:]))

    grind = edges(next(h for h in rows if h["title"] == "Grouse Grind" and h["returnBy"]))
    for row in rows:
        path = edges(row)
        if len(path & {(b, a) for a, b in grind}) > 1:
            raise ValueError("Review possible downhill Grind segment: " + row["title"])
        if len(path & grind) > 2:
            row["uphill"] = True
    for (slug, key), result in profiles(sample, cache, fetch).items():
        details[slug][key]["profile"] = result["profile"]

    def write(archive, name, value):
        payload = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        archive.writestr(ZipInfo(name), payload.encode(), compress_type=ZIP_DEFLATED, compresslevel=9)

    with ZipFile(out, "w") as archive:
        write(archive, "index.json", dict(
            build=release, date=date, credit=CREDIT, terrain=TERRAIN, rows=rows,
            source="https://public.hikeratlas.com/routes/north-america/",
        ))
        for slug, entries in sorted(details.items()):
            write(archive, f"{slug}.json", entries)
    print(f"{len(rows)} hikes in {len(details)} areas", Counter(r["kind"] for r in rows), skipped)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--date", required=True, help="Source snapshot date in YYYY-MM-DD form")
    parser.add_argument("--dem-cache", type=Path, required=True)
    parser.add_argument("--fetch-dem", action="store_true")
    options = parser.parse_args()
    build(options.source, options.out, options.date, options.dem_cache, options.fetch_dem)
