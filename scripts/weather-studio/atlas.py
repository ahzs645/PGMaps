"""Build the optional detailed Weather Studio atlas from public-domain Natural Earth data.

From the repository root, using Python 3.12, curl, numpy==2.3.5,
pyshp==2.3.1 and shapely==2.1.2 (GEOS 3.13.1), run
    python scripts/weather-studio/atlas.py [cache-dir] [--check]
The cache is optional and holds the five original zips. Only the generated
atlas-detail.json.gz is read in the app. Natural Earth license and attribution
https://www.naturalearthdata.com/about/terms-of-use/
"""

import argparse
import gzip
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

import numpy as np
import shapefile
import shapely as geo
from shapely.geometry import shape


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT = ROOT / "src/pages/dev-weather-studio/atlas-detail.json.gz"
SCALE = 10_000
BASE = "https://naturalearth.s3.amazonaws.com"
# Official 1:10 million cultural (5.1.1) and physical (5.0.0) layers.
SOURCES = {
    "admin_0_countries": "ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6",
    "lakes": "0803a06f9c3cb4671d89b68c48b142aad9366ba40f665245e12a913fbc61722a",
    "lakes_north_america": "96c824a2f2646ea8b16fe6711f7906ba690788a547f51e391654c8e94271ffba",
    "rivers_lake_centerlines": "ded71b01870855ccfe19b51f2ec14c9bb48fae23c0e9f3c11974d426433b5c38",
    "rivers_north_america": "7fbe85a2acbf1f3ef4361a16bb39677ad1ea86f888be1689f7a4caeafc7529e8",
}

# Preserve source vertices in the Pacific replay, western Canada, Alaska,
# the Aleutians on both sides of the date line, Hawaii, Milton and El Reno.
FOCUS = [
    (-180, 35, -109, 72),
    (170, 45, 180, 72),
    (-164, 18, -153, 23),
    (-95, 17, -74, 35),
    (-101, 32, -94, 38),
]


def layer(cache, key):
    name = f"ne_10m_{key}.zip"
    directory = "10m_cultural" if key == "admin_0_countries" else "10m_physical"
    path = cache / name if cache else None
    if path and path.is_file():
        raw = path.read_bytes()
    else:
        raw = subprocess.check_output([
            "curl", "-fsSL", "--max-time", "75", "--retry", "2",
            "--max-filesize", "6000000", f"{BASE}/{directory}/{name}",
        ])
    if sha256(raw).hexdigest() != SOURCES[key]:
        raise ValueError(f"Review changed Natural Earth archive before using {name}")
    if path and not path.is_file():
        path.write_bytes(raw)
    with ZipFile(BytesIO(raw)) as archive:
        files = {
            ext: BytesIO(archive.read(name[:-3] + ext))
            for ext in ("shp", "dbf", "shx")
        }
    with shapefile.Reader(**files) as source:
        for pair in source.iterShapeRecords(fields=["featurecla", "scalerank"]):
            if pair.shape.shapeType == shapefile.NULL:
                continue
            # The hydrography is illustrative. Avoid artificial lake connectors,
            # canals and intermittent reaches styled as permanent rivers.
            if key.startswith("river") and pair.record.featurecla != "River":
                continue
            feature = shape(pair.shape.__geo_interface__)
            if not feature.is_valid:
                # A self-touching ring (e.g. Egypt) may produce linear debris.
                feature = geo.make_valid(feature)
                if feature.geom_type == "GeometryCollection":
                    feature = geo.union_all([
                        g for g in feature.geoms if g.geom_type in ("Polygon", "MultiPolygon")
                    ])
            yield feature, int(pair.record.scalerank)


def deltas(line):
    # Each ring or line restarts at an absolute longitude and latitude.
    # Following pairs are signed deltas on the same 0.0001-degree grid.
    points = np.rint(np.asarray(line.coords) * SCALE).astype(np.int32)
    steps = np.diff(points, axis=0)
    if len(steps) < 1 or np.any(abs(steps[:, 0]) > 180 * SCALE):
        raise ValueError("Empty path or invalid antimeridian crossing")
    points[1:] = steps
    return points.ravel().tolist()


def polygon(part):
    return [deltas(part.exterior), *(deltas(hole) for hole in part.interiors)]


def land(cache):
    # One shared simplification of the complete international boundary
    # network prevents gaps and slivers along national borders. The tolerance
    # is in degrees (roughly 2 km at the equator), away from the focus areas.
    countries = np.array([geom for geom, _ in layer(cache, "admin_0_countries")])
    if not geo.coverage_is_valid(countries):
        raise ValueError("Country boundaries do not form a coverage")
    reduced = geo.coverage_simplify(countries, 0.018)

    # Restore detail by retaining more of the *same* rings. Cutting out
    # rectangles would draw false border lines across the replays. Include
    # the original pole and date-line vertices on Natural Earth's split edges.
    kind, coords, offsets = geo.to_ragged_array(countries)
    x, y = coords.T

    def keys(xy):
        # Compare whole coordinate pairs exactly, including shared vertices.
        return np.ascontiguousarray(xy).view("V16").ravel()

    keep = np.isin(keys(coords), keys(geo.get_coordinates(reduced)))
    keep |= (y < -89.9999) | (abs(x) > 179.9999)
    for west, south, east, north in FOCUS:
        keep |= (west <= x) & (x <= east) & (south <= y) & (y <= north)
    rings = np.r_[0, np.cumsum(keep)][offsets[0]]
    if np.any(np.diff(rings) < 3):
        raise ValueError("Simplification collapsed a ring")
    countries = geo.from_ragged_array(kind, coords[keep], (rings, *offsets[1:]))
    countries = geo.set_precision(countries, 1 / SCALE)
    if not geo.is_valid(countries).all() or not geo.coverage_is_valid(countries):
        raise ValueError("Invalid or overlapping country polygons")
    return [polygon(g) for g in geo.orient_polygons(geo.get_parts(countries))]


def water(cache, focus, lakes):
    names = ("lakes", "lakes_north_america") if lakes else (
        "rivers_lake_centerlines", "rivers_north_america"
    )
    geometries, ranks = zip(*(item for name in names for item in layer(cache, name)))
    parts, source = geo.get_parts(geometries, return_index=True)
    # Keep every source vertex on complete reaches and lakes touching a focus
    # area. A line keeps its endpoint connections outside the areas too.
    outside = ~geo.intersects(focus, parts)
    parts[outside] = geo.simplify(parts[outside], 0.012 if lakes else 0.015)
    parts = geo.set_precision(parts, 1 / SCALE)
    present = ~geo.is_empty(parts)
    parts = parts[present]
    rank = np.asarray(ranks)[source[present]]
    if not geo.is_valid(parts).all():
        raise ValueError("Invalid hydrography")

    if lakes:
        # Named bays and contiguous lakes sometimes share lines. Dissolve
        # them, retaining islands and using the largest constituent's rank.
        merged = geo.get_parts(geo.disjoint_subset_union_all(parts))
        owner, original = geo.STRtree(parts).query(merged, predicate="intersects")
        scale = np.full(len(merged), 99)
        np.minimum.at(scale, owner, rank[original])
        if np.any(scale > 12) or not geo.coverage_is_valid(merged):
            raise ValueError("Unmatched or overlapping lake shores")
        return [[int(r), polygon(g)] for r, g in zip(scale, geo.orient_polygons(merged))]
    # A few supplemental reaches are duplicated. Compare each whole line
    # independently of drawing direction and keep the more prominent rank.
    reaches = {}
    for key, r, line in zip(geo.to_wkb(geo.normalize(parts)), rank, parts):
        if key not in reaches or r < reaches[key][0]:
            reaches[key] = [int(r), deltas(line)]
    return list(reaches.values())


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("cache", nargs="?", type=Path)
    args.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args.add_argument("--check", action="store_true")
    options = args.parse_args()
    if options.cache:
        options.cache.mkdir(parents=True, exist_ok=True)
    focus = geo.union_all([geo.box(*bounds) for bounds in FOCUS])
    geo.prepare(focus)
    atlas = {
        "scale": SCALE,
        "land": land(options.cache),
        "lakes": water(options.cache, focus, True),
        "rivers": water(options.cache, focus, False),
    }
    raw = json.dumps(atlas, separators=(",", ":"), allow_nan=False).encode()
    stream = BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0, compresslevel=9) as archive:
        archive.write(raw)
    blob = stream.getvalue()
    if len(blob) > 2_000_000:
        raise ValueError("Detailed atlas exceeds 2 MB")
    if options.check:
        if options.output.read_bytes() != blob:
            raise ValueError("The detailed atlas differs from this build")
    else:
        options.output.write_bytes(blob)
    print({key: len(atlas[key]) for key in ("land", "lakes", "rivers")})
    print(len(blob), "bytes", sha256(blob).hexdigest())


if __name__ == "__main__":
    main()
