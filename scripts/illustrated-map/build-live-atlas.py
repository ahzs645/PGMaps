#!/usr/bin/env python3
"""Build what the live illustrated map shows beyond the drawing: the whole province at every zoom.

The drawing's own geography (`geography*.generated.json`) stops at its frame, which cuts off Haida
Gwaii and everything north of about 54.8 N. This joins that geography, unchanged inside the frame,
to the same sources outside it, and adds what comes in as a live map zooms: rivers by stream order,
mountains with the zoom level each one first stands at, names, and a coarse grid of forest cover and
hill shade. The drawing never reads the result, but for one small file: the coastal region with its gaps
filled (`coastal-solid.generated.json`), in the drawing's own coordinates.

Requires numpy, Pillow, pyproj, pyshp and Shapely. It downloads nothing: `fetch-live-atlas.py` fills
the `--sources` folder, with
  gshhg/GSHHS_shp/{f,i}/...   GSHHG 2.3.7 shapefiles
  province.json               Statistics Canada 2021 digital boundary of BC, GeoJSON in EPSG:3005
  lakes.json.gz               FWA_LAKES_POLY of 40 ha and more, [{g: geometry, p: properties}]
  streams.json.gz             FWA_STREAM_NETWORKS_SP of order 6 and more, the same way
  bec.json.gz                 BEC_BIOGEOCLIMATIC_POLY, the same way
  cgn_bc.zip                  Canadian Geographical Names, the BC file as CSV
  dem/8_{x}_{y}.png           Terrarium elevation tiles of zoom 8 over the province

  python -I scripts/illustrated-map/build-live-atlas.py --sources /path/to/sources
"""
from __future__ import annotations

import argparse
import collections
import csv
import gzip
import io
import json
import math
import re
import zipfile
from pathlib import Path

import numpy as np
import shapefile
import shapely
from PIL import Image
from pyproj import Transformer
from shapely import STRtree, make_valid
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box, shape
from shapely.ops import linemerge, unary_union

ROOT = Path(__file__).resolve().parents[2]
LIB = ROOT / "src/lib/illustratedMap"
OUT = ROOT / "public/illustrated-map/live"
TO_ALBERS = Transformer.from_crs(4326, 3005, always_xy=True).transform
TO_LNGLAT = Transformer.from_crs(3005, 4326, always_xy=True).transform
# What a view of the province can take in round it.
WORLD = (-146.0, 43.5, -104.0, 63.5)
# Decimal places of a degree kept: about a metre.
PRECISION = 5
SIMPLIFY_BC = 125
SIMPLIFY_AWAY = 400
MIN_ISLAND_AWAY = 1.5e6
MIN_LAKE_AWAY = 60e6
COASTAL_ZONES = {"CWH", "CDF", "MH"}
# The hatch runs on through gaps in the coastal zones up to twice this wide, metres, and through any
# hole they close round: alpine tops and valley floors of other zones, which would tatter it.
COASTAL_CLOSING = 12_000
# Cells of the cover grid along the world: about 1.4 km on the ground in the middle of the province.
GRID_WORLD = 2**14
DEM_ZOOM = 8
# Mountains stand at least this far apart where they come in, CSS pixels.
PEAK_SPACING = 92
PEAK_LEVELS = (6, 13)
# Mountain country: where at least this share of the ground within about 10 km stands in relief of more
# than 800 m (highest less lowest, some 7 km across). It holds the Coast Mountains, the Rockies, the
# Columbias, the Cassiars and the island ranges, and leaves out the plateaus and the Peace plains.
RANGE_RELIEF = 800
RANGE_SHARE = 0.3
# A named summit that stands alone outside it waits for this level, when its own hill fills the view.
LONE_PEAK_LEVEL = 10


def load(path):
    with gzip.open(path) as handle:
        return json.load(handle)


def polygons(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == "Polygon":
        return [geometry]
    return [p for g in getattr(geometry, "geoms", []) for p in polygons(g)]


def lines(geometry):
    if geometry.is_empty:
        return []
    if geometry.geom_type == "LineString":
        return [geometry]
    return [p for g in getattr(geometry, "geoms", []) for p in lines(g)]


def drawn(path, projection):
    """A path of the drawing back in BC Albers metres."""
    minx, _, _, maxy = projection["boundsMetres"]
    scale, left, top = projection["scale"], projection["left"], projection["top"]
    rings = []
    for part in path.split("M")[1:]:
        values = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", part)]
        ring = [(minx + (x - left) / scale, maxy - (y - top) / scale) for x, y in zip(values[::2], values[1::2])]
        if len(ring) >= 4:
            rings.append(ring)
    # The build winds outer rings and holes opposite ways; the largest ring is an outer one.
    areas = [shapely.LinearRing(r).is_ccw for r in rings]
    largest = max(range(len(rings)), key=lambda i: Polygon(rings[i]).area)
    outers = [make_valid(Polygon(r)) for r, a in zip(rings, areas) if a == areas[largest]]
    holes = unary_union([make_valid(Polygon(r)) for r, a in zip(rings, areas) if a != areas[largest]])
    # An island in a lake is an outer ring inside a hole: it goes back after the lake is taken out.
    islands = [g for g in outers if holes.contains(g.representative_point())]
    return unary_union([unary_union(outers).difference(holes), *islands])


def shapefile_polygons(path, minimum=0.0):
    west, south, east, north = WORLD
    window = box(west, south, east, north)
    found = []
    with shapefile.Reader(str(path)) as reader:
        for record in reader.iterShapes():
            x0, y0, x1, y1 = record.bbox
            if x1 < west or x0 > east or y1 < south or y0 > north:
                continue
            geometry = make_valid(shape(record.__geo_interface__)).intersection(window)
            for polygon in polygons(geometry):
                metres = make_valid(
                    shapely.transform(shapely.segmentize(polygon, 0.25), TO_ALBERS, interleaved=False)
                )
                if metres.area >= minimum:
                    found.append(metres)
    return found


def clean(geometry, tolerance, smallest=0.0):
    simple = make_valid(geometry.simplify(tolerance))
    kept = []
    for polygon in polygons(simple):
        if polygon.area < smallest:
            continue
        kept.append(Polygon(polygon.exterior, [h for h in polygon.interiors if Polygon(h).area > 2.5e4]))
    return MultiPolygon(kept)


def packed(points):
    """Coordinates as whole steps from the point before, which gzip and JSON both keep small."""
    unit = 10**PRECISION
    out, px, py = [], 0, 0
    for lng, lat in points:
        x, y = round(lng * unit), round(lat * unit)
        if out and x == px and y == py:
            continue
        out += [x - px, y - py]
        px, py = x, y
    return out


def packed_polygons(geometry):
    out = []
    for polygon in polygons(geometry):
        polygon = shapely.geometry.polygon.orient(polygon, 1.0)
        rings = [packed(list(zip(*TO_LNGLAT(*ring.coords.xy)))) for ring in [polygon.exterior, *polygon.interiors]]
        if len(rings[0]) >= 8:
            out.append([rings[0], *(hole for hole in rings[1:] if len(hole) >= 8)])
    return out


def gazetteer(path):
    """BC's official names: what each is, the largest scale it is worth lettering at, and where."""
    with zipfile.ZipFile(path) as archive:
        inside = next(name for name in archive.namelist() if name.endswith(".csv"))
        with archive.open(inside) as handle:
            return [
                (row["Geographical Name"], row["Generic Term"], row["Concise Code"],
                 int(row["Relevance at Scale"] or 0), float(row["Longitude"]), float(row["Latitude"]))
                for row in csv.DictReader(io.TextIOWrapper(handle, encoding="utf-8-sig"))
            ]


def mercator(lng, lat, world):
    s = np.sin(np.radians(lat))
    return (np.asarray(lng) + 180) / 360 * world, (0.5 - np.log((1 + s) / (1 - s)) / (4 * np.pi)) * world


def unmercator(x, y, world):
    return x / world * 360 - 180, np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y / world))))


def elevation(folder):
    tiles = {tuple(map(int, p.stem.split("_")[1:])): p for p in Path(folder).glob(f"{DEM_ZOOM}_*.png")}
    xs, ys = [k[0] for k in tiles], [k[1] for k in tiles]
    x0, y0 = min(xs), min(ys)
    grid = np.zeros(((max(ys) - y0 + 1) * 256, (max(xs) - x0 + 1) * 256), np.float32)
    for (x, y), path in tiles.items():
        rgb = np.asarray(Image.open(path).convert("RGB"), np.float32)
        metres = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
        grid[(y - y0) * 256 : (y - y0 + 1) * 256, (x - x0) * 256 : (x - x0 + 1) * 256] = np.maximum(metres, 0)
    return grid, x0 * 256, y0 * 256


def extremum(grid, radius, largest=True):
    """The largest (or smallest) value within `radius` cells, by running windows."""
    pick = np.maximum if largest else np.minimum
    out = grid.copy()
    for axis in (0, 1):
        source = out.copy()
        for step in range(1, radius + 1):
            for way in (step, -step):
                moved = np.roll(source, way, axis)
                out = pick(out, moved)
    return out


def solid(region, reach=COASTAL_CLOSING):
    """A region with its gaps and holes filled. Lakes are the land's own holes and are cut there."""
    closed = region.simplify(200).buffer(reach, quad_segs=4).buffer(-reach, quad_segs=4)
    whole = unary_union([Polygon(p.exterior) for p in polygons(unary_union([closed, region]))])
    return unary_union([Polygon(p.exterior) for p in polygons(whole.simplify(120))])


def averaged(grid, radius):
    """The mean within `radius` cells either way, by running sums."""
    size = 2 * radius + 1
    for axis in (0, 1):
        pad = [(radius + 1, radius) if i == axis else (0, 0) for i in (0, 1)]
        sums = np.pad(grid, pad, mode="edge").cumsum(axis, dtype=np.float64)
        last = sums.shape[axis]
        grid = (np.take(sums, range(size, last), axis) - np.take(sums, range(last - size), axis)) / size
    return grid


def mountain_country(dem, ratio=4):
    """The share of rugged ground round each block of `ratio` cells (`RANGE_RELIEF`)."""
    height, width = dem.shape[0] // ratio, dem.shape[1] // ratio
    blocks = dem[: height * ratio, : width * ratio].reshape(height, ratio, width, ratio)
    relief = extremum(blocks.max((1, 3)), 2) - extremum(blocks.min((1, 3)), 2, largest=False)
    return averaged((relief > RANGE_RELIEF).astype(np.float64), 7)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sources", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--solid", type=Path, default=LIB / "coastal-solid.generated.json")
    args = parser.parse_args()
    src = args.sources
    data = json.loads((LIB / "geography.generated.json").read_text())
    paths = json.loads((LIB / "geography-paths.generated.json").read_text())
    projection, art = data["projection"], data["artboard"]
    minx, _, _, maxy = projection["boundsMetres"]
    scale, left, top = projection["scale"], projection["left"], projection["top"]
    metres = lambda x, y: (minx + (x - left) / scale, maxy - (y - top) / scale)
    (fx0, fy1), (fx1, fy0) = metres(0, 0), metres(art["width"], art["height"] - projection["footer"])
    # A little inside the frame's edge, so the two sides overlap and fuse there.
    frame = box(fx0 + 60, fy0 + 60, fx1 - 60, fy1 - 60)

    province = unary_union([make_valid(shape(f["geometry"])) for f in json.loads((src / "province.json").read_text())["features"]])
    shore = unary_union(shapefile_polygons(src / "gshhg/GSHHS_shp/f/GSHHS_f_L1.shp"))
    lakes = [make_valid(shape(r["g"])) for r in load(src / "lakes.json.gz")]
    inland = unary_union([lake for lake in lakes if not frame.contains(lake)])
    # Land under the province's own boundary; its shore is GSHHG's, as in the drawing.
    outside_bc = shore.intersection(province).difference(frame).difference(inland)
    outside_bc = clean(outside_bc, SIMPLIFY_BC, 2.5e4)
    away_lakes = unary_union(shapefile_polygons(src / "gshhg/GSHHS_shp/i/GSHHS_i_L2.shp", MIN_LAKE_AWAY))
    away = clean(shore.difference(province).difference(frame).difference(away_lakes), SIMPLIFY_AWAY, MIN_ISLAND_AWAY)

    bc = unary_union([drawn(paths["bcLand"], projection), outside_bc.buffer(0)])
    land = unary_union([drawn(paths["land"], projection), bc, away.buffer(30)])
    print("bc km2", round(bc.area / 1e6), "parts", len(polygons(bc)), "land parts", len(polygons(land)))

    # The zones come on a 200 m grid, which folds their thinnest parts; only what has area is kept.
    records = load(src / "bec.json.gz")
    shapes = shapely.make_valid([shape(r["g"]) for r in records], method="structure", keep_collapsed=False)
    zones = collections.defaultdict(list)
    for record, geometry in zip(records, shapes):
        zones[record["p"]["ZONE"]].append(geometry)
    coastal_drawn = drawn(paths["coastalCoverage"], projection)
    # Simplified before it is smoothed by kilometres: two million points take many minutes to buffer.
    coastal_zone = unary_union([g for z in COASTAL_ZONES for g in zones[z]]).simplify(300).buffer(0)
    # On dry land: the drawing's extent also runs over the sea.
    ours, theirs = (g.intersection(frame).intersection(bc) for g in (coastal_zone, coastal_drawn))
    print("coastal zones against the drawing's, share in common",
          round(ours.intersection(theirs).area / ours.union(theirs).area, 3))
    # The drawing fills the alpine inside the coast's forest; so does this, then joins the two.
    beyond = coastal_zone.difference(frame).buffer(4000, quad_segs=2).buffer(-4000, quad_segs=2)
    beyond = unary_union([Polygon(p.exterior) for p in polygons(beyond) if p.area > 4e7]).difference(frame)
    seaward = shore.intersection(province).difference(frame).intersection(coastal_zone.buffer(5000, quad_segs=2))
    coastal = unary_union([coastal_drawn, clean(beyond, 600, 4e7).buffer(0), clean(seaward, 600, 0).buffer(700)])
    zones_only = coastal.intersection(bc).area
    coastal = solid(coastal)
    print("coastal km2 on land", round(zones_only / 1e6), "with its gaps filled", round(coastal.intersection(bc).area / 1e6))
    sheet = lambda x, y: (left + (x - minx) * scale, top + (maxy - y) * scale)
    rings = [[sheet(x, y) for x, y in p.exterior.coords] for p in polygons(coastal.intersection(frame.buffer(40 / scale)))]
    d = "".join("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in ring[:-1]) + "Z" for ring in rings)
    args.solid.write_text(json.dumps({"d": d}) + "\n")
    print("coastal-solid", len(d) // 1000, "kB")

    # Cover and shade, on one grid of web mercator cells.
    dem, dx, dy = elevation(src / "dem")
    dem_world = 256 * 2**DEM_ZOOM
    ratio = dem_world // GRID_WORLD
    gx, gy = dx // ratio, dy // ratio
    height, width = dem.shape[0] // ratio, dem.shape[1] // ratio
    coarse = dem[: height * ratio, : width * ratio].reshape(height, ratio, width, ratio).mean((1, 3))
    lng, lat = unmercator(np.arange(width) + gx + 0.5, 0, GRID_WORLD)[0], unmercator(0, np.arange(height) + gy + 0.5, GRID_WORLD)[1]
    ground = 40_075_016.7 / GRID_WORLD * np.cos(np.radians(lat))[:, None]
    slope_y, slope_x = np.gradient(coarse)
    slope_x, slope_y = slope_x / ground, slope_y / ground
    # Light from the north-west: 0 is a slope in full shade, 1 in full light, 0.5 level ground.
    light = np.clip(0.5 + (slope_x + slope_y) * 1.9, 0, 1)
    print("light", np.percentile(light, [2, 25, 50, 75, 98]).round(2))
    longitudes, latitudes = np.meshgrid(lng, lat)
    ex, ny = TO_ALBERS(longitudes.ravel(), latitudes.ravel())
    cells = shapely.points(ex, ny)
    kind = np.zeros(cells.shape, np.uint8)
    # 1 open country, 2 dry open forest, 3 interior forest, 4 northern forest, 5 coast forest.
    for value, names in ((5, ("CWH", "CDF", "MH")), (3, ("ICH", "SBS", "MS", "ESSF")), (4, ("BWBS", "SWB", "SBPS")),
                         (2, ("IDF", "PP")), (1, ("BG", "BAFA", "CMA", "IMA"))):
        members = [g for z in names for g in zones[z]]
        kind[np.unique(STRtree(cells).query(members, predicate="contains")[1])] = value
    kind = kind.reshape(height, width)
    grid = Image.fromarray(np.stack([(light * 15).round().astype(np.uint8) * 17, kind * 40, np.zeros_like(kind)], -1), "RGB")

    # Mountains: named ones by their own top, then unnamed tops of the elevation grid between them,
    # in mountain country; elsewhere a named one only, and only from close by.
    high = extremum(dem, 2)
    base = extremum(dem, 16, largest=False)
    peaks = []
    prepared = bc.buffer(0)
    shapely.prepare(prepared)
    names = gazetteer(src / "cgn_bc.zip")
    summits = {"Mount", "Mountain", "Peak", "Peaks", "Cone", "Spire", "Dome", "Tower", "Butte", "Pinnacle", "Volcano"}
    for name, term, _, _, lo, la in names:
        if term not in summits:
            continue
        x, y = mercator(lo, la, dem_world)
        i, j = int(y) - dy, int(x) - dx
        if not (0 <= i < dem.shape[0] and 0 <= j < dem.shape[1]):
            continue
        peaks.append((float(high[i, j]), float(high[i, j] - base[i, j]), lo, la, name))
    tops = (dem == extremum(dem, 5)) & (dem - base > 420)
    for i, j in zip(*np.nonzero(tops)):
        a, b = unmercator(j + dx + 0.5, i + dy + 0.5, dem_world)
        peaks.append((float(dem[i, j]), float(dem[i, j] - base[i, j]), float(a), float(b), ""))
    px, py = TO_ALBERS([p[2] for p in peaks], [p[3] for p in peaks])
    held = shapely.contains_xy(prepared, px, py)
    country = mountain_country(dem)
    cx, cy = mercator(np.array([p[2] for p in peaks]), np.array([p[3] for p in peaks]), dem_world)
    ranged = country[(cy.astype(int) - dy) // 4, (cx.astype(int) - dx) // 4] >= RANGE_SHARE
    peaks = [((*p, bool(r)), x, y) for p, x, y, h, r in zip(peaks, px, py, held, ranged)
             if h and p[1] > 160 and (r or p[4])]
    print("summits in mountain country", sum(p[5] for p, _, _ in peaks), "alone", sum(not p[5] for p, _, _ in peaks))
    # Tall above its own surroundings first; a named mountain before an unnamed top as high.
    peaks.sort(key=lambda e: -(e[0][1] + 0.35 * e[0][0] + (900 if e[0][4] else 0)))
    placed, standing, left_over = [], collections.defaultdict(list), peaks
    for level in range(PEAK_LEVELS[0], PEAK_LEVELS[1] + 1):
        gap = PEAK_SPACING * 40_075_016.7 * math.cos(math.radians(54)) / (512 * 2**level)
        standing = collections.defaultdict(list)
        for _, x, y, _ in placed:
            standing[(int(x // gap), int(y // gap))].append((x, y))
        rest = []
        for peak, x, y in left_over:
            cx, cy = int(x // gap), int(y // gap)
            near = any((x - a) ** 2 + (y - b) ** 2 < gap * gap
                       for u in (cx - 1, cx, cx + 1) for v in (cy - 1, cy, cy + 1) for a, b in standing[(u, v)])
            if near or (level < 8 and not peak[4]) or (level < LONE_PEAK_LEVEL and not peak[5]):
                rest.append((peak, x, y))
                continue
            standing[(cx, cy)].append((x, y))
            placed.append((peak, x, y, level))
        left_over = rest
    print("mountains", collections.Counter(p[3] for p in placed))

    # Rivers: the main stem of each blue line, joined up.
    rivers = []
    if (src / "streams.json.gz").exists():
        grouped = collections.defaultdict(list)
        for record in load(src / "streams.json.gz"):
            p = record["p"]
            grouped[(p["BLUE_LINE_KEY"], p["STREAM_ORDER"], p["GNIS_NAME"] or "")].extend(
                LineString([c[:2] for c in part.coords]) for part in lines(shape(record["g"])))
        # The atlas's lines run on through lakes; the drawn ones stop at the shore and start again.
        still = [Polygon(hole) for polygon in polygons(bc) for hole in polygon.interiors]
        water = STRtree(still)
        for (_, order, name), parts in sorted(grouped.items(), key=lambda kv: (-kv[0][1], kv[0][0])):
            merged = linemerge(parts) if len(parts) > 1 else parts[0]
            crossed = [still[i] for i in water.query(merged, predicate="intersects")]
            if crossed:
                merged = merged.difference(unary_union(crossed))
            for line in lines(merged):
                simple = line.simplify(90)
                if line.length < 900:
                    continue
                points = packed(list(zip(*TO_LNGLAT(*simple.coords.xy))))
                if len(points) >= 4:
                    rivers.append([order, name, points])
        print("rivers", len(rivers), collections.Counter(r[0] for r in rivers))

    # Names: what the feature is, where, and how much it matters: the gazetteer's own scale for it, and
    # the size of the lake, island or water it stands on.
    by_scale = lambda scale: 0 if scale >= 3.5e6 else 1 if scale >= 1e6 else 2 if scale >= 4e5 else 3
    by_size = lambda size, steps: next((rank for rank, step in enumerate(steps) if size >= step), None)
    waters = {"Sound", "Strait", "Inlet", "Channel", "Bay", "Passage", "Arm", "Gulf", "Entrance", "Harbour", "Sea", "Canal"}
    labels = []
    islands, still = STRtree(polygons(bc)), STRtree(lakes)
    holes = STRtree([Polygon(hole) for polygon in polygons(bc) for hole in polygon.interiors])
    size_at = lambda tree, at, slack: max((tree.geometries[i].area for i in tree.query(at, "dwithin", slack)), default=0)
    for name, term, code, scale, lo, la in names:
        at = Point(TO_ALBERS(lo, la))
        rank, entry = by_scale(scale), None
        if code in ("CITY", "TOWN", "VILG") or term in ("Community", "District Municipality", "Resort Municipality"):
            entry = ("town", rank)
        elif term in ("Lake", "Lakes", "Reservoir"):
            size = by_size(size_at(still, at, 1500), (2e8, 4e7, 9e6, 1.5e6))
            entry = None if size is None else ("lake", max(size, rank - 1))
        elif term in ("Range", "Ranges", "Mountains", "Plateau"):
            entry = ("range", rank)
        elif term in ("Glacier", "Icefield"):
            entry = ("range", 3)
        elif term in waters and not len(holes.query(at, "within")):
            # Room to letter it: how far it is from a shore.
            entry = ("sea", max(rank, by_size(bc.boundary.distance(at), (3000, 1000, 400, 0))))
        elif term in ("Island", "Islands", "Archipelago"):
            size = by_size(min((islands.geometries[i].area for i in islands.query(at, "within")), default=0), (6e8, 5e7, 8e6, 1.5e6))
            entry = None if size is None else ("island", max(size, rank - 1))
        if entry:
            labels.append([*entry, name, round(lo, 4), round(la, 4)])
    print("names", collections.Counter((l[0], l[1]) for l in labels))

    out = {
        "version": 1,
        "unit": 10**PRECISION,
        "land": packed_polygons(land),
        "bcLand": packed_polygons(bc),
        "coastal": packed_polygons(coastal),
        "grid": {"world": GRID_WORLD, "x": gx, "y": gy, "width": width, "height": height},
        "peaks": [[round(p[2], 4), round(p[3], 4), round(p[0]), round(p[1]), level, p[4]] for p, _, _, level in placed],
        "rivers": rivers,
        "names": labels,
    }
    args.out.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(out, separators=(",", ":"), ensure_ascii=False).encode()
    target = args.out / "atlas.json.gz"
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, mode="wb", compresslevel=9, mtime=0) as handle:
        handle.write(raw)
    target.write_bytes(buffer.getvalue())
    grid.save(args.out / "cover.png", optimize=True)
    print("atlas", len(raw) // 1000, "kB,", len(buffer.getvalue()) // 1000, "kB gzip; cover", (args.out / "cover.png").stat().st_size // 1000, "kB")
    print({k: len(json.dumps(v)) // 1000 for k, v in out.items()})


if __name__ == "__main__":
    main()
