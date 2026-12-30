#!/usr/bin/env python3
"""Build the ski hill files /dev/ski-hills reads: runs, lifts, areas and the boundary.

    python3 scripts/ski-hills/build_hills.py [hill ...] [--refresh] [--places-only | --lights-only]

Shapes, names and ratings come from OpenStreetMap (ODbL) through Overpass; heights come from the
Mapterhorn terrain tiles the page itself draws, so a run's figures agree with the ground under it.
Needs Pillow and NumPy. Downloads are kept in tmp/ski-hills; --refresh asks Overpass again, and
--places-only renews the named peaks and places of a hill's file and leaves its runs as they are;
--lights-only does the same for its lamp posts, which are read by hand from an air photo (floodlights.json).
Register ride packages in hills.json, cross-country trail maps in nordic.json.
"""

import io
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "tmp" / "ski-hills"
GAME = ROOT / "vendor" / "hart-ski-hill"
OUT = ROOT / "src" / "pages" / "dev-ski-hills" / "data"
OVERPASS = "https://overpass-api.de/api/interpreter"
TERRAIN = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"
TERRAIN_ZOOM = 15
USER_AGENT = "ski-hill-map-builder/1.0"

# The registry can widen the ride's OSM box for the map. "slow" records
# the full-length slow zones marked on the 2026/27 resort map (docs/ski-hills.md).
REGISTRY = json.loads(Path(__file__).with_name("hills.json").read_text())
NORDIC = json.loads(Path(__file__).with_name("nordic.json").read_text())
FLOODLIGHTS = json.loads(Path(__file__).with_name("floodlights.json").read_text())


def settings(entry):
    package = entry["package"]
    osm = json.loads((GAME / "scripts/hills" / (package + ".json")).read_text())["osm"]
    build = entry["build"]
    box = build.get("box") or [osm["bbox"][key] for key in ("south", "west", "north", "east")]
    extent = {"boundary": osm["boundaryWay"]} if "boundaryWay" in osm else {"model": package}
    return {"box": box, **extent, "slow": set(build.get("slow", [])), "excluded": osm.get("excludeWays", [])}


HILLS = {key: settings(entry) for key, entry in REGISTRY.items()}
HILLS.update({key: entry["build"] for key, entry in NORDIC.items()})

RATINGS = {
    "novice": "easy",
    "easy": "easy",
    "intermediate": "intermediate",
    "advanced": "advanced",
    "expert": "expert",
    "freeride": "expert",
    "extreme": "expert",
}
LIFT_KINDS = {
    "gondola": "gondola",
    "cable_car": "gondola",
    "mixed_lift": "gondola",
    "chair_lift": "chair",
    "magic_carpet": "carpet",
    "drag_lift": "surface",
    "t-bar": "surface",
    "j-bar": "surface",
    "platter": "surface",
    "rope_tow": "surface",
}
EARTH = 6371008.8
STEP_M = 25  # a run is sampled at least this often
STEEP_WINDOW_M = 100  # "steepest 100 m"
PART_GAP_M = 80  # parts of one run whose ends are this near are drawn as joined
LIFT_TOP_REACH_M = 250  # a run starting this near a lift's top is one the lift serves
STATION_REACH_M = 8  # a station building holds a lift's end, or stands this near it
PLACES_REACH_M = 6000  # named peaks and places are kept this far past the boundary
# m/s: a fixed chair runs at 2.3 to 2.6, a detachable chair or a gondola at 4.5 to 6, and a belt at a walk.
ROPE_SPEEDS = (1.5, 6.5)
BELT_SPEEDS = (0.4, 1.3)


def get(url, data=None, tries=5):
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=120) as response:
                return response.read()
        except (urllib.error.URLError, TimeoutError) as error:
            if attempt == tries - 1 or getattr(error, "code", 500) in (400, 404):
                raise
            time.sleep(8 * (attempt + 1))


def overpass(hill_id, refresh):
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"{hill_id}-osm.json"
    if refresh or not path.exists():
        box = ",".join(str(v) for v in HILLS[hill_id]["box"])
        query = (
            "[out:json][timeout:90];("
            f'way["piste:type"]({box});way["aerialway"]({box});way["landuse"="winter_sports"]({box});'
            # Most large glades are multipolygons; asking for ways alone loses them without a word.
            f'relation["piste:type"]["type"="multipolygon"]({box});'
            ");out geom;"
        )
        body = get(OVERPASS, urllib.parse.urlencode({"data": query}).encode())
        json.loads(body)
        path.write_bytes(body)
    return json.loads(path.read_bytes())


def places_near(hill_id, boundary, refresh):
    """The named peaks and the places people live or call by name, on the hill and round it."""
    path = CACHE / f"{hill_id}-places-osm.json"
    if refresh or not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        lngs, lats = [p[0] for p in boundary], [p[1] for p in boundary]
        up = math.degrees(PLACES_REACH_M / EARTH)
        out = up / math.cos(math.radians(lats[0]))
        box = f"{min(lats) - up:.5f},{min(lngs) - out:.5f},{max(lats) + up:.5f},{max(lngs) + out:.5f}"
        query = (
            f'[out:json][timeout:60];(node["natural"~"^(peak|volcano)$"]["name"]({box});'
            f'node["place"~"^(city|town|village|hamlet|suburb|locality)$"]["name"]({box}););out;'
        )
        body = get(OVERPASS, urllib.parse.urlencode({"data": query}).encode())
        json.loads(body)
        path.write_bytes(body)
    places = []
    for node in json.loads(path.read_bytes())["elements"]:
        tags, lng, lat = node["tags"], node["lon"], node["lat"]
        surveyed = re.fullmatch(r"(\d+(?:\.\d+)?)(?: ?m)?", tags.get("ele", ""))
        kind = "peak" if "natural" in tags else "locality" if tags["place"] == "locality" else "town"
        places.append(
            {
                "id": f"node-{node['id']}",
                "name": tags["name"].strip(),
                "kind": kind,
                # Only a height the map gives: the ground model rounds a summit off.
                "elevationM": whole(float(surveyed[1])) if surveyed and kind == "peak" else None,
                "at": [round(lng, 6), round(lat, 6)],
            }
        )
    return sorted(places, key=lambda place: (place["kind"], place["name"], place["id"]))


def floodlights_of(hill_id):
    """The lamp posts read off an air photo, or nothing for a hill nobody has read one for."""
    posts = FLOODLIGHTS.get(hill_id)
    if not posts:
        return {}
    photo = {key: FLOODLIGHTS["photo"][key] for key in ("date", "credit")}
    listed = [{"at": at} for at in posts["clear"]] + [{"at": at, "probable": True} for at in posts["probable"]]
    return {"floodlights": {**photo, "posts": listed}}


def renew(hill_id, change):
    """Changes one part of a hill's file and leaves its runs and lifts as they are."""
    path = OUT / f"{hill_id}.json"
    hill = json.loads(path.read_text())
    change(hill)
    path.write_text(json.dumps(hill, ensure_ascii=False, separators=(",", ":")) + "\n")


def renew_places(hill_id, refresh):
    renew(hill_id, lambda hill: hill.update(places=places_near(hill_id, hill["boundary"], refresh)))
    print(f"{hill_id}: places")


def renew_lights(hill_id, _refresh):
    def change(hill):
        hill.pop("floodlights", None)
        hill.update(floodlights_of(hill_id))

    renew(hill_id, change)
    print(f"{hill_id}: {sum(len(v) for v in FLOODLIGHTS.get(hill_id, {}).values())} lamp posts")


class Terrain:
    """Bilinear heights from the terrarium tiles."""

    def __init__(self):
        self.tiles = {}

    def tile(self, x, y):
        key = (x, y)
        if key not in self.tiles:
            path = CACHE / f"terrain-{TERRAIN_ZOOM}-{x}-{y}.webp"
            if not path.exists():
                path.write_bytes(get(TERRAIN.format(z=TERRAIN_ZOOM, x=x, y=y)))
            rgb = np.asarray(Image.open(io.BytesIO(path.read_bytes())).convert("RGB"), dtype=np.float64)
            self.tiles[key] = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
        return self.tiles[key]

    def pixel(self, px, py):
        tile = self.tile(px // 512, py // 512)
        return tile[py % 512, px % 512]

    def height(self, lng, lat):
        size = 512 * 2**TERRAIN_ZOOM
        x = (lng + 180) / 360 * size - 0.5
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size - 0.5
        x0, y0 = math.floor(x), math.floor(y)
        fx, fy = x - x0, y - y0
        top = self.pixel(x0, y0) * (1 - fx) + self.pixel(x0 + 1, y0) * fx
        low = self.pixel(x0, y0 + 1) * (1 - fx) + self.pixel(x0 + 1, y0 + 1) * fx
        return float(top * (1 - fy) + low * fy)


def metres(a, b):
    lat = math.radians((a[1] + b[1]) / 2)
    dx = math.radians(b[0] - a[0]) * math.cos(lat) * EARTH
    dy = math.radians(b[1] - a[1]) * EARTH
    return math.hypot(dx, dy)


def sampled(points, terrain):
    """The line with a vertex at least every STEP_M, each with its height."""
    out = []
    for a, b in zip(points, points[1:]):
        steps = max(1, math.ceil(metres(a, b) / STEP_M))
        out += [(a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps) for i in range(steps)]
    out.append(points[-1])
    return [[round(x, 6), round(y, 6), round(terrain.height(x, y), 1)] for x, y in out]


def downhill(line):
    return line if line[0][2] >= line[-1][2] else line[::-1]


def length(line):
    return sum(metres(a, b) for a, b in zip(line, line[1:]))


def steepest(line):
    """The steepest average grade over any STEEP_WINDOW_M of the line, in percent."""
    at = [0.0]
    for a, b in zip(line, line[1:]):
        at.append(at[-1] + metres(a, b))
    if at[-1] < STEEP_WINDOW_M:
        return None
    best = 0.0
    heights = [p[2] for p in line]
    for start, distance in enumerate(at):
        end = distance + STEEP_WINDOW_M
        if end > at[-1]:
            break
        best = max(best, (heights[start] - float(np.interp(end, at, heights))) / STEEP_WINDOW_M * 100)
    return round(best)


def main_line(parts):
    """Follow a run's joined parts downhill and return the longest way through, as one line.

    OpenStreetMap cuts a run where its rating changes or another run joins it.
    """
    best_from = {}

    def follow(index, seen):
        if index in best_from:
            return best_from[index]
        end = parts[index]["line"][-1]
        tails = [
            follow(i, seen | {i})
            for i, part in enumerate(parts)
            if i not in seen and metres(end, part["line"][0]) < PART_GAP_M
        ]
        tail = max(tails, key=length, default=[])
        joined = parts[index]["line"] + tail[1:]
        if not seen - {index}:
            best_from[index] = joined
        return joined

    return max((follow(i, {i}) for i in range(len(parts))), key=length)


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower().replace("'", "")).strip("-")


def whole(value):
    """Round as the page does; Python's own round() sends 1388.5 to 1388."""
    return math.floor(value + 0.5)


def inside(x, y, ring):
    odd = False
    for (ax, ay, *_), (bx, by, *_) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            odd = not odd
    return odd


def mostly_inside(points, ring):
    """Whether at least half of a line's points lie inside the boundary."""
    return 2 * sum(inside(x, y, ring) for x, y in points) >= len(points)


def ride_minutes(tags, line):
    """Minutes from the bottom to the top. Where `aerialway:duration` and `duration` disagree, the first that gives
    a speed such a lift runs at is taken: both gondola sections say 7m30s, which is 2.2 m/s on the lower one."""
    slowest, fastest = BELT_SPEEDS if tags["aerialway"] == "magic_carpet" else ROPE_SPEEDS
    slope = sum(math.hypot(metres(a, b), b[2] - a[2]) for a, b in zip(line, line[1:]))
    for text in (tags.get("aerialway:duration", ""), tags.get("duration", "")):
        parts = re.fullmatch(r"(?:(\d+(?:\.\d+)?)m?)?(?:(\d+)s)?", text)
        minutes = float(parts[1] or 0) + float(parts[2] or 0) / 60 if parts else 0
        if minutes and slowest <= slope / minutes / 60 <= fastest:
            return round(minutes, 2)
    return None


def stations_at(line, outlines):
    """The outline of the station building at each end of a lift, where one is mapped."""
    found = {}
    for end, (x, y, _) in (("bottom", line[0]), ("top", line[-1])):
        for ring in outlines:
            near = min(metres((x, y), (ax + (bx - ax) * i / 20, ay + (by - ay) * i / 20))
                       for (ax, ay), (bx, by) in zip(ring, ring[1:]) for i in range(21))
            if inside(x, y, ring) or near <= STATION_REACH_M:
                found[end] = [[round(a, 6), round(b, 6)] for a, b in ring]
    return found


def rings_of(members, role):
    """The closed rings a multipolygon's ways of one role make, joined end to end."""
    loose = [
        [(p["lon"], p["lat"]) for p in m["geometry"]]
        for m in members
        if m["type"] == "way" and (m.get("role") or "outer") == role and m.get("geometry")
    ]
    rings = []
    while loose:
        ring = loose.pop()
        while ring[0] != ring[-1]:
            following = next((way for way in loose if ring[-1] in (way[0], way[-1])), None)
            if following is None:
                raise SystemExit("a multipolygon's outline does not close")
            loose.remove(following)
            ring += (following if following[0] == ring[-1] else following[::-1])[1:]
        rings.append(ring)
    return rings


def polygons_of(members):
    """[outline, hole, ...] for each piece of a multipolygon, the largest first."""
    holes = rings_of(members, "inner")
    outlines = sorted(rings_of(members, "outer"), key=lambda r: -length([(x, y, 0) for x, y in r]))
    return [[outline] + [hole for hole in holes if mostly_inside(hole, outline)] for outline in outlines]


def area(element, name, kind, polygons, terrain):
    tags = element["tags"]
    return {
        "id": f"area-{element['id']}",
        "name": name,
        "kind": "park" if kind == "snow_park" else "glade" if tags.get("gladed") == "yes" else "slope",
        "rating": RATINGS.get(tags.get("piste:difficulty")),
        "polygons": [
            [[[round(x, 6), round(y, 6), round(terrain.height(x, y), 1)] for x, y in ring] for ring in polygon]
            for polygon in polygons
        ],
    }


def weather_ground(boundary, terrain):
    """A local east/south grid for maps without ride terrain, with a margin for near shadows."""
    west, east = min(p[0] for p in boundary), max(p[0] for p in boundary)
    south, north = min(p[1] for p in boundary), max(p[1] for p in boundary)
    # Each sample is at the centre of a square, in decimetres above sea level.
    dy = math.degrees(16 / EARTH)
    dx = dy / math.cos(math.radians((north + south) / 2))
    columns, rows = math.ceil((east - west) / dx) + 24, math.ceil((north - south) / dy) + 24
    west, north = west - 12 * dx, north + 12 * dy
    samples = [
        round(terrain.height(west + (x + .5) * dx, north - (y + .5) * dy) * 10)
        for y in range(rows) for x in range(columns)
    ]
    return dict(west=west, north=north, dx=dx, dy=dy, columns=columns, rows=rows, step=16, decimetres=samples)


def build(hill_id, refresh):
    hill = HILLS[hill_id]
    source = overpass(hill_id, refresh)
    terrain = Terrain()
    boundary, groups, areas, lifts = None, {}, [], []
    nordic = hill_id in NORDIC
    excluded = set(hill.get("excluded", []))
    if "model" in hill:
        config = json.loads((GAME / "scripts/hills" / (hill["model"] + ".json")).read_text())
        footprint = json.loads((GAME / config["out"] / "boundary.geojson").read_text())
        ring = footprint["features"][0]["geometry"]["coordinates"][0]
        boundary = [[round(x, 6), round(y, 6), round(terrain.height(x, y), 1)] for x, y in ring]
    stations = [
        [(p["lon"], p["lat"]) for p in way["geometry"]]
        for way in source["elements"]
        if way.get("tags", {}).get("aerialway") == "station" and len(way.get("geometry") or []) > 3
    ]

    for way in sorted(source["elements"], key=lambda e: e["id"]):
        tags = way.get("tags", {})
        points = [(p["lon"], p["lat"]) for p in way.get("geometry") or []]
        if way["type"] == "way" and way["id"] in excluded:
            continue
        if way["id"] == hill.get("boundary"):
            boundary = [[round(x, 6), round(y, 6), round(terrain.height(x, y), 1)] for x, y in points]
            continue
        name = (tags.get("piste:name") or tags.get("name") or "").strip() or None
        kind = tags.get("piste:type")
        if nordic:
            # Keep each mapped section and its original direction. Nordic loops,
            # junctions and two-way trails cannot be joined by steepest descent.
            if (way["type"] == "way" and kind == "nordic" and len(points) >= 2
                    and tags.get("access") not in ("private", "no") and tags.get("area") != "yes"):
                groups[f"way-{way['id']}"] = [(way, name, kind, points)]
            continue
        if way["type"] == "relation":
            if kind in ("downhill", "snow_park"):
                areas.append(area(way, name, kind, polygons_of(way["members"]), terrain))
            continue
        if len(points) < 2:
            continue
        if kind in ("downhill", "snow_park"):
            closed = points[0] == points[-1] and len(points) > 3
            if closed and (tags.get("area") == "yes" or tags.get("gladed") == "yes" or kind == "snow_park"):
                areas.append(area(way, name, kind, [[points]], terrain))
                continue
            key = name.lower() if name else f"way-{way['id']}"
            groups.setdefault(key, []).append((way, name, kind, points))
        elif tags.get("aerialway") in LIFT_KINDS:
            line = downhill(sampled(points, terrain))[::-1]
            kind = LIFT_KINDS[tags["aerialway"]]
            lifts.append(
                {
                    "id": f"lift-{slug(name)}" if name else f"lift-{way['id']}",
                    "way": way["id"],
                    "name": name,
                    "kind": kind,
                    "seats": int(tags["aerialway:occupancy"]) if tags.get("aerialway:occupancy", "").isdigit() else None,
                    # What the ride's lifts are built and run from; a carpet has no rope and no station.
                    "perHour": int(tags["aerialway:capacity"]) if tags.get("aerialway:capacity", "").isdigit() else None,
                    "rideMinutes": ride_minutes(tags, line),
                    "stations": stations_at(line, stations) if kind in ("chair", "gondola") else {},
                    "line": line,
                    "lengthM": whole(length(line)),
                    "topM": whole(line[-1][2]),
                    "bottomM": whole(line[0][2]),
                }
            )

    if boundary is None:
        raise SystemExit(f"{hill_id}: boundary way {hill['boundary']} is not in the download")
    # Unnamed backcountry descents past the boundary are not the hill's runs: they are not patrolled,
    # and neither the resort's printed map nor its online one shows them.
    past = [
        key
        for key, ways in groups.items()
        if all(
            not name and way["tags"].get("piste:grooming") == "backcountry" and not mostly_inside(points, boundary)
            for way, name, _, points in ways
        )
    ]
    for key in past:
        del groups[key]

    runs = []
    for key, ways in groups.items():
        parts = [
            {
                "way": way["id"],
                "rating": RATINGS.get(way["tags"].get("piste:difficulty")),
                "line": sampled(points, terrain) if nordic else downhill(sampled(points, terrain)),
                # Only where OpenStreetMap says so: a part that is not marked is not known to be dark.
                **({"lit": True} if way["tags"].get("lit") == "yes" else {}),
            }
            for way, _, _, points in ways
        ]
        main = main_line(parts)
        heights = [p[2] for part in parts for p in part["line"]]
        along = length(main)
        drop = abs(main[0][2] - main[-1][2])
        name = ways[0][1]
        runs.append(
            {
                "id": slug(name) if name and not nordic else key,
                "name": name,
                "slow": name in hill.get("slow", ()),
                "park": any(kind == "snow_park" for _, _, kind, _ in ways),
                "gladed": any(way["tags"].get("gladed") == "yes" for way, _, _, _ in ways),
                "groomed": None if nordic else next(
                    (
                        way["tags"]["piste:grooming"] != "backcountry"
                        for way, _, _, _ in ways
                        if way["tags"].get("piste:grooming")
                    ),
                    None,
                ),
                "lengthM": whole(along),
                "dropM": whole(drop),
                "topM": whole(max(heights)),
                "bottomM": whole(min(heights)),
                "averageGrade": round(drop / along * 100) if along else 0,
                "steepestGrade": None if nordic else steepest(main),
                "profile": main if len(parts) > 1 else None,
                "parts": parts,
            }
        )

    for lift in lifts:
        top = lift["line"][-1]
        near = [(min(metres(top, p["line"][0]) for p in run["parts"]), run) for run in runs]
        lift["runs"] = [
            run["id"] for d, run in sorted(near, key=lambda n: n[0]) if d <= LIFT_TOP_REACH_M and run["topM"] > lift["bottomM"]
        ]

    ids = [item["id"] for item in runs + lifts + areas]
    for seen in {i for i in ids if ids.count(i) > 1}:
        same = [item for item in runs + lifts + areas if item["id"] == seen]
        for number, item in enumerate(same[1:], 2):
            item["id"] = f"{seen}-{number}"

    missing = hill.get("slow", set()) - {run["name"] for run in runs}
    if missing:
        raise SystemExit(f"{hill_id}: no run for the slow areas {sorted(missing)}")
    runs.sort(key=lambda r: (r["name"] is None, (r["name"] or "").lower(), -r["topM"]))
    lifts.sort(key=lambda lift: -lift["topM"] + lift["bottomM"])
    result = {
        "id": hill_id,
        "osmDate": source["osm3s"]["timestamp_osm_base"][:10],
        "licence": "Runs, lifts, areas and boundary © OpenStreetMap contributors, ODbL 1.0. Heights: Mapterhorn.",
        "boundary": boundary,
        "runs": runs,
        "lifts": lifts,
        "areas": areas,
        "places": places_near(hill_id, boundary, refresh),
        **floodlights_of(hill_id),
    }
    if nordic:
        result["nordic"] = weather_ground(boundary, terrain)
        result["licence"] = "Nordic trails and boundary © OpenStreetMap contributors, ODbL 1.0. Heights: Mapterhorn."
    if "model" in hill:
        result["approximateExtent"] = True
        result["licence"] = "Runs, lifts and derived model extent © OpenStreetMap contributors, ODbL 1.0. Heights: Mapterhorn."
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{hill_id}.json"
    path.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    named = sum(1 for r in runs if r["name"])
    print(f"{hill_id}: {len(runs)} runs ({named} named), {len(lifts)} lifts, {len(areas)} areas, {len(past)} backcountry lines left out, {path.stat().st_size / 1024:.0f} kB")


if __name__ == "__main__":
    wanted = [a for a in sys.argv[1:] if not a.startswith("--")] or list(HILLS)
    work = renew_places if "--places-only" in sys.argv else renew_lights if "--lights-only" in sys.argv else build
    for item in wanted:
        work(item, "--refresh" in sys.argv)
