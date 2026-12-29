#!/usr/bin/env python3
"""Build the summer files of /dev/ski-hills: the walking and bike trails on and round each hill.

    python3 scripts/ski-hills/build_summer.py [hill ...] [--refresh]

Run it after build_hills.py. Trails, their names and their signs come from OpenStreetMap (ODbL) through Overpass; heights
from the Mapterhorn tiles, as the runs' do. A rating is the trail's own bike sign (`mtb:scale:imba`), which has the ski
signs' shapes; a trail without one has none, however steep it is. What may use a trail is only what the map says.
Which lifts run in summer is not in OpenStreetMap: a resort's own page says it (`summer` in hills.json).

Writes `src/pages/dev-ski-hills/data/<hill>-summer.json`. Needs what build_hills.py needs.
"""

import json
import math
import sys
import urllib.parse

from build_hills import CACHE, EARTH, HILLS, OUT, OVERPASS, Terrain, get, length, metres, mostly_inside, sampled, slug, whole

# How far past the boundary a trail is still the hill's, and how long an unnamed path must be to count as one.
REACH_M = 600
UNNAMED_M = 150
WAYS = ("path", "footway", "cycleway", "bridleway", "track")
# Parts of one trail whose ends are this near go on from each other, and a trail this near a lift's top is one it reaches.
JOIN_M = 40
LIFT_TOP_M = 150
RATINGS = {"0": "easy", "1": "easy", "2": "intermediate", "3": "advanced", "4": "expert"}
YES, NO = ("yes", "designated", "permissive"), ("no", "private")


def overpass(hill_id, ring, refresh):
    path = CACHE / f"{hill_id}-summer-osm.json"
    if refresh or not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        lngs, lats = [p[0] for p in ring], [p[1] for p in ring]
        up = math.degrees(REACH_M / EARTH)
        out = up / math.cos(math.radians(lats[0]))
        box = f"{min(lats) - up:.5f},{min(lngs) - out:.5f},{max(lats) + up:.5f},{max(lngs) + out:.5f}"
        query = (
            f'[out:json][timeout:90];(way["highway"~"^({"|".join(WAYS)})$"]({box});'
            f'way["roller_coaster"="track"]({box}););out geom;'
        )
        body = get(OVERPASS, urllib.parse.urlencode({"data": query}).encode())
        json.loads(body)
        path.write_bytes(body)
    return json.loads(path.read_bytes())


def widened(ring):
    """The boundary pushed REACH_M out from its middle, near enough for choosing trails by."""
    x, y = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
    out = []
    for lng, lat, *_ in ring:
        far = max(metres((x, y), (lng, lat)), 1)
        out.append((x + (lng - x) * (1 + REACH_M / far), y + (lat - y) * (1 + REACH_M / far)))
    return out


def is_trail(tags, points):
    if len(points) < 2 or tags.get("access") in NO or tags.get("area") == "yes":
        return False
    if tags.get("roller_coaster") == "track":
        return True
    # A road along a ski run is the run's own; a pavement or a crossing is the village's.
    if tags.get("piste:type") == "downhill" or tags.get("footway") in ("sidewalk", "crossing"):
        return False
    if tags.get("name"):
        return True
    return tags["highway"] in ("path", "cycleway", "bridleway") and length([(*p, 0) for p in points]) >= UNNAMED_M


def use(ways):
    """Who a trail is for, as far as its tags say: `bike`, `foot`, `both`, `coaster`, or None where they do not."""
    tags = [way["tags"] for way in ways]
    if any(t.get("roller_coaster") for t in tags):
        return "coaster"
    signed = any(key.startswith("mtb:") for t in tags for key in t)
    bikes = signed or any(t.get("bicycle") in YES or t["highway"] == "cycleway" for t in tags)
    walkers = any(t.get("foot") in YES or t["highway"] == "footway" or "sac_scale" in t for t in tags)
    if bikes:
        return "both" if walkers and not any(t.get("foot") in NO for t in tags) else "bike"
    return "foot" if walkers or any(t.get("bicycle") in NO for t in tags) else None


def joined(parts, one_way):
    """The longest way along a trail's parts, turning those that were mapped the other way round; the lower end first."""
    left = sorted(parts, key=lambda part: -length(part["line"]))
    main = left.pop(0)["line"]
    while True:
        best = None
        for part in left:
            for line in [part["line"]] if one_way else [part["line"], part["line"][::-1]]:
                for gap, way in ((metres(main[-1], line[0]), main + line), (metres(line[-1], main[0]), line + main)):
                    if gap < JOIN_M and (best is None or length(way) > length(best[1])):
                        best = (part, way)
        if best is None:
            break
        left.remove(best[0])
        main = best[1]
    return main if one_way or main[0][2] <= main[-1][2] else main[::-1]


def build(hill_id, refresh):
    hill = json.loads((OUT / f"{hill_id}.json").read_text())
    source, terrain, reach = overpass(hill_id, hill["boundary"], refresh), Terrain(), widened(hill["boundary"])
    groups = {}
    for way in sorted(source["elements"], key=lambda e: e["id"]):
        tags, points = way["tags"], [(p["lon"], p["lat"]) for p in way.get("geometry") or []]
        if not is_trail(tags, points) or not mostly_inside(points, reach):
            continue
        name = (tags.get("name") or "").strip() or None
        groups.setdefault(name.lower() if name else f"way-{way['id']}", []).append((way, name, points))

    trails = []
    for key, ways in groups.items():
        parts = [
            dict(way=way["id"], rating=RATINGS.get(way["tags"].get("mtb:scale:imba")), line=sampled(points, terrain))
            for way, _, points in ways
        ]
        tags, name = [way for way, _, _ in ways], ways[0][1]
        # The way it is mapped is then the way to go; nothing is known of the others.
        one_way = all(way["tags"].get("oneway") == "yes" for way in tags)
        main = joined(parts, one_way)
        heights = [p[2] for part in parts for p in part["line"]]
        along, drop = length(main), abs(main[0][2] - main[-1][2])
        trails.append(
            dict(
                id=f"trail-{slug(name)}" if name else f"trail-{key}",
                name=name,
                slow=False,
                park=False,
                gladed=False,
                groomed=None,
                lengthM=whole(along),
                dropM=whole(drop),
                topM=whole(max(heights)),
                bottomM=whole(min(heights)),
                averageGrade=round(drop / along * 100) if along else 0,
                steepestGrade=None,
                profile=main if main != parts[0]["line"] else None,
                parts=parts,
                use=use(tags),
                oneWay=one_way,
            )
        )
    ids = [t["id"] for t in trails]
    assert len(ids) == len(set(ids)), f"{hill_id}: two trails share an id"
    trails.sort(key=lambda t: (t["name"] is None, (t["name"] or "").lower(), t["id"]))
    tops = {}
    for lift in hill["lifts"]:
        top = lift["line"][-1]
        away = {t["id"]: min(metres(top, p) for part in t["parts"] for p in part["line"]) for t in trails}
        tops[lift["id"]] = [t for t in sorted(away, key=away.get) if away[t] <= LIFT_TOP_M]
    result = dict(id=hill_id, osmDate=source["osm3s"]["timestamp_osm_base"][:10], trails=trails, liftTops=tops)
    path = OUT / f"{hill_id}-summer.json"
    path.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    uses = {u: sum(t["use"] == u for t in trails) for u in dict.fromkeys(t["use"] for t in trails)}
    print(f"{hill_id}: {len(trails)} trails ({sum(bool(t['name']) for t in trails)} named), {uses}, {path.stat().st_size / 1024:.0f} kB")


if __name__ == "__main__":
    for item in [a for a in sys.argv[1:] if not a.startswith("--")] or list(HILLS):
        build(item, "--refresh" in sys.argv)
