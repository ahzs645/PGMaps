"""Compile the 8 by 8 km Prince George display model.

    # Python 3.12, Node 22 and initialized vendor/bcdatamapper
    pip install -r scripts/corridor/requirements-city.txt
    node scripts/corridor/city-fetch.mjs CACHE
    python scripts/corridor/city.py CACHE
    python scripts/corridor/city_test.py

CACHE is outside this repository. Reuse it for a deterministic rebuild, or use an empty
directory for a refresh. The edition day is the last municipal download, not a survey date.
The LiDAR, corridor replays and elevation grid are independent of this file.

Contains information licensed under the Open Government License – City of Prince George.
The clip and local projection, placement of names and spatial joins are PGMaps' work.
The default build does not read assessment records. In an authorized workspace,
--parcel-years emits a separate supplement containing City outline identifiers
and matched BC Assessment years. Confirm redistribution rights before publication.
"""

import json
import sys
from collections import Counter, defaultdict
from datetime import UTC, datetime
from pathlib import Path

import shapely as geo
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "vendor/bcdatamapper/datascrapers/corridor/output/city-8km/downtown.json"
# Kept in this repository, empty until BC Assessment permits publishing the years.
PARCEL_YEARS = ROOT / "src/pages/dev-corridor/city/parcel-years.json"
ASSESSMENT = (
    ROOT / "vendor/bcdatamapper/datascrapers/bc/assessment/output/parcels.geojson"
)

# WGS84 metres per degree at the scene centre. South positive, as in the 3D view.
ORIGIN = (-122.746, 53.916)
SCALE = (65707.719203, -111303.437026)
HALF = 4000
FRAME = geo.box(-HALF, -HALF, HALF, HALF)
DEGREES = geo.box(-122.809, 53.879, -122.683, 53.953)
GRID = 0.1
MIN_RETAINED = 0.8
# The block of the tabletop's Downtown model (`cityCentre` and `district` in tabletop/model.ts).
CIVIC_CENTRE = geo.box(-420, -148, 420, 512)
# A manhole belongs to the end of a main when it is this close, in metres.
AT_MANHOLE = 5
# Metres from the ground to the inside bottom of a pipe. Values outside are typing errors.
DEPTHS = (0.5, 12)
# Zones the City maps twice over the same ground, looked at on 31 December 2026: neither
# code is drawn there. Any other pair stops the build.
REVIEWED_OVERLAPS = {frozenset({"P1", "Z2"}), frozenset({"AF", "AG"})}
# Metres. A narrower overlap is only a pair of outlines drawn apart.
SLIVER = 0.2
geo.prepare(DEGREES)
geo.prepare(FRAME)


def text(value):
    value = " ".join((value or "").split())
    return "" if value.lower() in ("<null>", "null", "none", "unknown") else value


def parts(geometry, kind):
    """Keep holes with their polygon. Drop lower-dimensional parts of clipped outlines."""
    if geometry.is_empty:
        return
    if geometry.geom_type == kind:
        yield geometry
    elif hasattr(geometry, "geoms"):
        for part in geometry.geoms:
            yield from parts(part, kind)


def local(features):
    for row in features:
        if not row.get("geometry"):
            continue
        g = shape(row["geometry"])
        if not DEGREES.intersects(g):
            continue
        g = geo.transform(g, lambda xy: (xy - ORIGIN) * SCALE)
        if not g.is_valid:
            g = geo.make_valid(g)
        if FRAME.intersects(g):
            yield g, row["properties"]


def snapshot(file):
    yield from local(json.loads(file.read_bytes())["features"])


def clip(g, kind):
    if not FRAME.covers(g):
        g = g.intersection(FRAME)
    yield from parts(geo.set_precision(g, GRID), kind)


def coords(line):
    return [[round(x, 1), round(z, 1)] for x, z in line.coords]


def outline(poly):
    return [coords(poly.exterior), *(coords(hole) for hole in poly.interiors)]


def at(g):
    p = g.centroid
    if not g.contains(p):
        p = g.representative_point()
    return [round(p.x, 2), round(p.y, 2)]


def positive(value):
    return value if value is not None and value > 0 else None


def matching(poly, index, fraction):
    """Return indices of substantial overlaps rather than guessing from nearest points."""
    for i in index.query(poly, predicate="intersects"):
        if poly.intersection(index.geometries[i]).area >= fraction * poly.area:
            yield int(i)


def link_years(buildings, shapes, parcels, edition):
    """Match only the dominant improvement on a single, fully visible, dated parcel."""
    index = geo.STRtree([g for g, _ in parcels])
    occupied = defaultdict(float)
    candidates = []
    for i, poly in enumerate(shapes):
        hits = []
        for j in index.query(poly, predicate="intersects"):
            overlap = poly.intersection(parcels[j][0]).area
            # Include even partial neighbours when testing dominance below.
            occupied[j] += overlap
            if overlap > 0.05 * poly.area:
                hits.append((j, overlap))
        if len(hits) == 1 and poly.area >= 50 and hits[0][1] >= 0.95 * poly.area:
            candidates.append((i, *hits[0]))
    for i, j, area in candidates:
        g, p = parcels[j]
        year = p.get("yr")
        if (
            not FRAME.covers(g)
            or p.get("cat") == "vacant"
            or area < 2 * (occupied[j] - area)
        ):
            continue
        if isinstance(year, int) and 1800 <= year <= edition:
            buildings[i]["year"] = year


def zone_polygons(zones):
    """Snap shared boundaries together. Rounding each outline separately creates overlaps."""
    clipped = [
        (p, code) for g, code in zones for p in parts(g.intersection(FRAME), "Polygon")
    ]
    shapes = [p for p, _ in clipped]
    index = geo.STRtree(shapes)
    edges = geo.union_all([p.boundary for p in shapes], grid_size=GRID)
    grouped = defaultdict(list)
    disputed = Counter()
    for face in geo.get_parts(geo.polygonize(geo.get_parts(edges))):
        hits = index.query(face.representative_point(), predicate="within")
        if not len(hits):
            continue  # unzoned space
        if len(hits) > 1 and face.area > max(1, face.length * SLIVER / 2):
            codes = frozenset(clipped[i][1] for i in hits)
            if codes not in REVIEWED_OVERLAPS:
                raise ValueError(
                    "Overlapping zones need review before drawing their boundaries"
                )
            for i in hits:
                disputed[i] += face.area
            continue
        # Slivers can straddle a pair of original outlines.
        i = (
            hits[0]
            if len(hits) == 1
            else max(hits, key=lambda i: face.intersection(shapes[i]).area)
        )
        grouped[i].append(face)
    for i, (original, code) in enumerate(clipped):
        merged = geo.coverage_union_all(grouped[i])
        if abs(merged.area + disputed[i] - original.area) > max(1, original.length * GRID):
            raise ValueError(f"Zone {code} changed by more than display rounding")
        for p in parts(merged, "Polygon"):
            yield {"code": code, "rings": outline(p), "at": at(p)}


def make_buildings(data, zones, facilities, edition):
    # Only full footprints contribute an area or an assessment match. Do not invent
    # a sheer wall on the square's edge. Bodies split by invalid geometry are left out.
    buildings, shapes = [], []
    labels = data["domains"]["BuildingType"]
    zone_index = geo.STRtree([poly for poly, _ in zones])
    facility_index = geo.STRtree([poly for poly, _ in facilities])
    for g, row in local(data["features"]):
        if not FRAME.covers(g):
            continue
        body = geo.set_precision(g, GRID)
        if body.geom_type != "Polygon" or body.area < 1:
            continue
        at_point = at(body)
        if not body.contains(geo.Point(at_point)):
            raise ValueError(f"Missing interior label for {row['OBJECTID']}")
        zone_codes = {zones[i][1] for i in matching(body, zone_index, 0.95)}
        name = text(row.get("Name"))
        civic = list(matching(body, facility_index, 0.90))
        if not civic and name:
            # The cadastre can combine a civic building with its annex in one footprint.
            civic = [
                i
                for i in matching(body, facility_index, 0.5)
                if text(facilities[i][1]["LongName"]) == name
            ]
        if len(civic) == 1:
            public = facilities[civic[0]][1]
            name = name or text(public["LongName"]) or text(public["ShortName"])
            address = text(public.get("Location"))
            if name and address and name != address:
                name += " · " + address
        kind = labels[str(row["BuildingType"])]
        buildings.append(
            {
                "id": row["OBJECTID"],
                "rings": outline(body),
                "at": at_point,
                "name": name,
                "kind": "Community centre" if kind == "CommunityCentre" else kind,
                "height": positive(row.get("BuildingHeight")),
                "ground": positive(row.get("GroundElevation")),
                "area": round(body.area, 1),
                "year": None,
                "zone": zone_codes.pop() if len(zone_codes) == 1 else "",
            }
        )
        shapes.append(body)
    if edition is not None:
        link_years(buildings, shapes, list(snapshot(ASSESSMENT)), edition)
    return buildings


def manholes_by_id(data):
    """Where each manhole is and how high the ground is there, by the City's asset number."""
    return {
        str(row["AssetID"]): (geo.Point(g.x, g.y), row["Elevation"])
        for g, row in local(data["features"])
        if g.geom_type == "Point" and row.get("AssetID") and row.get("Elevation")
    }


def buried(line, row, manholes):
    """How deep a main lies at the two ends of its line, in metres, or None.

    The depth is the ground at the manhole less the invert, both of them the City's
    own elevations: the drawn terrain is metres off either. A main counts only when
    both ends are known, both are believable and the pipe does not run uphill.
    """
    if line.geom_type != "LineString":
        return None
    ends = [geo.Point(line.coords[0]), geo.Point(line.coords[-1])]
    found = [manholes.get(str(row.get(key))) for key in ("US_MHID", "DS_MHID")]
    inverts = [row.get("UpstreamInvert"), row.get("DownstreamInvert")]
    if None in found or None in inverts or inverts[0] < inverts[1] - 0.05:
        return None
    depths = [ground - invert for (_, ground), invert in zip(found, inverts)]
    if not all(DEPTHS[0] <= d <= DEPTHS[1] for d in depths):
        return None
    for order in (1, -1):  # some lines are drawn from the lower end
        if all(
            place.distance(end) <= AT_MANHOLE
            for (place, _), end in zip(found[::order], ends)
        ):
            return depths[::order]
    return None


def mains(data, kind, edition, manholes=None):
    water = kind == "water"
    field = "material" if water else "Material"
    labels = data["domains"][field]
    types = data["domains"].get("waterMainTypes", {})
    if water and (
        types.get("1") != "Transmission Main" or types.get("2") != "Distribution Main"
    ):
        raise ValueError(
            "Missing or changed City water classes. Run node scripts/corridor/city-fetch.mjs with a fresh cache."
        )
    for g, row in local(data["features"]):
        material = text(labels.get(str(row.get(field)))).split(" - ")[0]
        stamp = row.get("installdate" if water else "InstallDate")
        year = (
            datetime.fromtimestamp(stamp / 1000, UTC).year
            if stamp is not None
            else None
        )
        if year is not None and not 1800 <= year <= edition:
            year = None
        # Both coded domains use millimetres. A nominal size is only a diameter for a round main.
        size = row.get("diameter") if water else row.get("NominalSize")
        if not water and row.get("CrossSectionShape") != "RND":
            size = None
        # The City defines these codes only within the Water Main subtype.
        # Preserve the remaining sections without inferring a role from size.
        if water:
            code = row.get("ASSETTYPE") if row.get("ASSETGROUP") == 1 else None
            category = {1: "transmission", 2: "distribution"}.get(code, "other")
        # A clipped main can leave the scene and return. Preserve each part, never bridge
        # a gap. The id is local to a system, not the operator's asset identifier.
        depth = buried(g, row, manholes) if manholes else None
        for i, line in enumerate(clip(g, "LineString")):
            if i >= 100:
                raise ValueError("Review split main ID range")
            part = {
                "id": 100 * row["OBJECTID"] + i,
                "kind": kind,
                "path": coords(line),
                "material": material,
                "year": year,
                "diameter": positive(size),
            }
            if water:
                part["waterClass"] = category
            if depth:
                part["depth"] = [
                    round(
                        depth[0]
                        + (depth[1] - depth[0])
                        * g.project(geo.Point(xy), normalized=True),
                        2,
                    )
                    for xy in (line.coords[0], line.coords[-1])
                ]
            yield part


def roads(cache, sources):
    for rows, kind, field in [
        (sources["roads"], "street", "FullName"),
        (local(cache["rail"]["features"]), "rail", None),
        (local(cache["trails"]["features"]), "trail", "TrailName"),
    ]:
        for g, row in rows:
            for line in clip(g, "LineString"):
                yield {"name": text(row.get(field)), "kind": kind, "path": coords(line)}


def places(parks, facilities, sources):
    named = set()
    # A park can occupy several polygons. Label the largest visible part once.
    for g, row in sorted(parks, key=lambda pair: -pair[0].area):
        name = text(row["ParkName"])
        if name and name not in named:
            named.add(name)
            yield {"name": name, "kind": "park", "at": at(g)}
    for g, row in facilities:
        name = text(row["LongName"]) or text(row["ShortName"])
        if name and name not in named and FRAME.covers(g):
            named.add(name)
            yield {"name": name, "kind": "civic", "at": at(g)}
    for g, row in sources["ocp_2025_community_facilities"]:
        name = text(row["Facility_Desc"])
        if name and name not in named and row["LifeCycleStatus"] == "ACT":
            named.add(name)
            kind = "park" if row["Comm_Facility"] == "4" else "civic"
            yield {"name": name, "kind": kind, "at": at(g)}
    for g, row in sources["parks_playing_areas"]:
        # Keep named facilities such as the BMX track. Some polygons just repeat a park's name.
        park, _, field = text(row["Location"]).partition(":")
        if (
            park
            and field.strip()
            and row["LifeCycleStatus"] == "ACT"
            and FRAME.covers(g)
        ):
            yield {
                "name": park + " · " + field.strip(),
                "kind": "recreation",
                "at": at(g),
            }
    for layer, kind, field in [
        ("parks_public_art", "art", "Title"),
        ("transit_bus_stops", "transit", "StopName"),
    ]:
        for g, row in sources[layer]:
            name = text(row[field])
            if name and row["LifeCycleStatus"] == "ACT":
                yield {"name": name, "kind": kind, "at": at(g)}


def civic_points(data):
    # Municipal site labels indicate parcels. Reject ambiguous house numbers and street names
    # instead of choosing a nearby building, a unit or one of several possible locations.
    candidates = {}
    for g, row in local(data["features"]):
        if (
            g.geom_type != "Point"
            or text(row.get("AddrSuffix"))
            or text(row.get("AddrPrefix"))
        ):
            continue
        number = text(row.get("AddrNumber"))
        if not number.isdigit() or int(number) < 1 or not text(row.get("StrName")):
            continue
        street = (
            text(row.get(key))
            for key in ("StrPrefix", "StrName", "StrType", "StrSuffix")
        )
        label = " ".join([str(int(number)), *filter(None, street)])
        key = label.casefold()
        candidates[key] = (
            {"at": at(g), "name": label} if key not in candidates else None
        )
    for key in sorted(candidates):
        if candidates[key]:
            yield candidates[key]


def build(directory, *, parcel_years=False):
    cache = {}
    paths = json.loads((directory / "sources.json").read_bytes())
    sources = {key: snapshot(ROOT / relative) for key, relative in paths.items()}
    for name in (
        "addresses",
        "buildings",
        "zones",
        "parks",
        "rivers",
        "lights",
        "trails",
        "rail",
        "water",
        "sanitary",
        "storm",
        "sanitary-manholes",
        "storm-manholes",
    ):
        data = json.loads((directory / (name + ".json")).read_bytes())
        rows = data["features"]
        if not rows or len({f["properties"]["OBJECTID"] for f in rows}) != len(rows):
            raise ValueError(f"{name}: empty or duplicate source rows")
        rows.sort(key=lambda f: f["properties"]["OBJECTID"])
        cache[name] = data
    as_of = max(d["date"] for d in cache.values())
    edition = int(as_of[:4])
    zones = [(g, text(row["ZONECODE"])) for g, row in local(cache["zones"]["features"])]
    parks = [
        (p, row)
        for g, row in local(cache["parks"]["features"])
        for p in clip(g, "Polygon")
    ]
    hydro = list(local(cache["rivers"]["features"]))
    water = geo.union_all([g for g, row in hydro if row["LAYER"] == "River"])
    islands = geo.union_all([g for g, row in hydro if row["LAYER"] == "River Island"])
    rivers = list(clip(water.difference(islands), "Polygon"))
    river_area = geo.union_all(rivers)
    facilities = list(sources["civic_facility_buildings"])
    flood = geo.union_all([g for g, _ in sources["ocp_2025_flood_hazard"]])
    buildings = make_buildings(
        cache["buildings"], zones, facilities, edition if parcel_years else None
    )
    labels = geo.points([b["at"] for b in buildings])
    # The count is a reproducible point-in-polygon check on the current
    # inventory. It is independent of the viewer's layer and year filters.
    areas = []
    for p in clip(flood, "Polygon"):
        geo.prepare(p)
        areas.append(
            {
                "rings": outline(p),
                "at": at(p),
                "labels": int(geo.contains(p, labels).sum()),
                "riverHa": round(p.intersection(river_area).area / 10000, 6),
            }
        )
    return {
        "asOf": as_of,
        "origin": ORIGIN,
        "bounds": [int(v) for v in FRAME.bounds],
        "buildings": buildings,
        "mains": [
            m
            for kind in ("water", "sanitary", "storm")
            for m in mains(
                cache[kind],
                kind,
                edition,
                manholes_by_id(cache[kind + "-manholes"]) if kind != "water" else None,
            )
        ],
        "roads": list(roads(cache, sources)),
        "zones": list(zone_polygons(zones)),
        "flood": areas,
        "rivers": [outline(p) for p in rivers],
        "parks": [
            {"name": text(row["ParkName"]), "rings": outline(p), "at": at(p)}
            for p, row in parks
        ],
        "lights": [at(g) for g, _ in local(cache["lights"]["features"])],
        "trees": [
            {
                "at": at(g),
                "species": text(row.get("CommonName")),
                "height": positive(row.get("TreeHeight_m")),
            }
            for g, row in sources["parks_trees"]
            if not row["TreeRemoveDate"]
        ],
        "places": list(places(parks, facilities, sources)),
        "addresses": list(civic_points(cache["addresses"])),
    }


def civic_centre(scene):
    """The few rows the tabletop's Downtown model draws, so it never loads the whole city."""
    near = {
        "buildings": lambda b: CIVIC_CENTRE.covers(geo.LineString(b["rings"][0])),
        "parks": lambda p: CIVIC_CENTRE.intersects(geo.Polygon(p["rings"][0])),
        "roads": lambda r: CIVIC_CENTRE.intersects(geo.LineString(r["path"])),
    }
    return {
        "asOf": scene["asOf"],
        **{name: [row for row in scene[name] if keep(row)] for name, keep in near.items()},
    }


def separate_years(scene):
    pairs = []
    for row in scene["buildings"]:
        if row["year"] is not None:
            pairs.append([row["id"], row["year"]])
            row["year"] = None
    return {"asOf": scene["asOf"], "outlines": len(scene["buildings"]), "pairs": pairs}


def check_water_retention(previous, current):
    """A class can disappear even when the total number of sections stays constant."""

    def counts(rows):
        return Counter(row.get("waterClass") for row in rows if row["kind"] == "water")

    before, after = counts(previous), counts(current)
    for role in ("transmission", "distribution"):
        # Older unclassified editions have no baseline for either role.
        if after[role] < MIN_RETAINED * before[role]:
            raise ValueError(
                f"Please review loss of water {role} sections "
                f"({before[role]} to {after[role]}) before replacing the scene"
            )


def write_data(path, data):
    partial = path.with_suffix(".partial")
    payload = json.dumps(
        data, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    )
    partial.write_bytes((payload + "\n").encode())
    partial.replace(path)


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[2:] not in (
        [],
        ["--no-parcel-years"],
        ["--parcel-years"],
    ):
        sys.exit(
            "Usage: python scripts/corridor/city.py CACHE [--parcel-years | --no-parcel-years]"
        )
    scene = build(Path(sys.argv[1]), parcel_years="--parcel-years" in sys.argv[2:])
    older = json.loads(OUT.read_bytes()) if OUT.exists() else {}
    for name, data in scene.items():
        if name not in ("bounds", "origin", "asOf"):
            print(name, len(data))
            if not data or len(data) < MIN_RETAINED * len(older.get(name, [])):
                sys.exit(f"Please review loss of {name} before replacing the scene")
    try:
        check_water_retention(older.get("mains", []), scene["mains"])
    except ValueError as error:
        sys.exit(str(error))
    years = separate_years(scene)
    print("Parcel years", len(years["pairs"]))
    print("Utility paths", dict(Counter(m["kind"] for m in scene["mains"])))
    print("With a depth", dict(Counter(m["kind"] for m in scene["mains"] if "depth" in m)))
    write_data(PARCEL_YEARS, years)
    write_data(OUT, scene)
    write_data(OUT.with_name("civic-centre.json"), civic_centre(scene))
