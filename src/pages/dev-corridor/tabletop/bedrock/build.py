"""Sample BCGS polygons at the centres of the five PGMaps tabletop grids.

Run /usr/bin/python3 -B build.py PRIVATE_CACHE. The cache can be shared with
scripts/corridor/geology.py. See README.md for the licence and scale limits.
"""
from pathlib import Path
import json
import sys

import numpy as np
from osgeo import gdal, ogr
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[5]
DATA = ROOT / "vendor/bcdatamapper/datascrapers/corridor/output/tabletop"
sys.path.insert(0, str(ROOT / "scripts/corridor"))
from geology import CLASSES, read

SITES = ("gibraltar", "highland", "fording", "milligan", "willow")
FIELDS = "UNIT,ROCK_CLASS,ROCK_TYPE_DESCRIPTION,STRATIGRAPHIC_AGE_NAME"


def site_grid(site):
    grid = json.loads((DATA / "grids" / (site + ".json")).read_bytes())
    frame = {k: grid[k] for k in ("site", "epsg", "west", "north", "columns", "rows", "step")}
    nx, ny, step = grid["columns"], grid["rows"], grid["step"]
    if (grid["site"] != site or grid["epsg"] != (2955 if site == "fording" else 3157)
            or min(nx, ny) < 2 or step <= 0 or len(grid["dm"]) != nx*ny):
        raise ValueError(f"Unexpected frame for {site}")
    # Bring the UTM node centres to the polygons' own Albers CRS. This keeps
    # every source vertex and interior ring intact, even beside a narrow unit.
    e, n = np.meshgrid(grid["west"] + np.arange(nx)*step, grid["north"] - np.arange(ny)*step)
    transform = Transformer.from_crs(grid["epsg"], 3005, always_xy=True)
    x, y = transform.transform(e.ravel(), n.ravel(), errcheck=True)
    back_e, back_n = transform.transform(x, y, direction="INVERSE", errcheck=True)
    if np.max(np.hypot(back_e-e.ravel(), back_n-n.ravel())) > 0.05:
        raise ValueError(f"Check coordinate conversion for {site}")
    supported = np.array([z is not None for z in grid["dm"]])
    return frame, supported, x, y, np.zeros(nx*ny, dtype=np.int64)


def intersects(a, b):
    return a[0] <= b[1] and a[1] >= b[0] and a[2] <= b[3] and a[3] >= b[2]


def classify(polygon, key, grid):
    frame, supported, x, y, cells = grid
    west, east, south, north = polygon.GetEnvelope()
    candidates = np.flatnonzero(supported & (x >= west) & (x <= east) & (y >= south) & (y <= north))
    if not len(candidates):
        return
    if not polygon.IsValid():
        raise ValueError(f"Review invalid polygon {key} near {frame['site']}")
    shape = polygon.CreatePreparedGeometry()
    point = ogr.Geometry(ogr.wkbPoint)
    for i in candidates:
        point.SetPoint_2D(0, x[i], y[i])
        if shape.Contains(point):
            # Do not depend on feature order when two source units overlap.
            cells[i] = key if cells[i] in (0, key) else -1
        elif shape.Intersects(point):
            cells[i] = -1  # A point exactly on a mapped boundary is ambiguous.


def survey(cache, grids):
    source = json.loads(read(cache, "labels.json", "json", FIELDS, 4).read_bytes())
    labels = {f["properties"]["OBJECTID"]: f["properties"] for f in source["features"]}
    if (len(labels) != len(source["features"]) or len(labels) != int(source["numberMatched"])
            or len(labels) < 2500 or min(labels) < 1
            or len({v["BEDROCK_UNIT_ID"] for v in labels.values()}) != len(labels)
            or {v["ROCK_CLASS"] for v in labels.values() if v["ROCK_CLASS"]} != CLASSES):
        raise ValueError("Review the source labels, record count and legend.")
    path = read(cache, "shapes.zip", "SHAPE-ZIP", "GEOMETRY", 32)
    shapes = gdal.OpenEx("/vsizip/" + str(path), gdal.OF_VECTOR)
    layer = shapes.GetLayer()
    if layer.GetSpatialRef().GetAuthorityCode(None) != "3005" or layer.GetFeatureCount() != len(labels):
        raise ValueError("Expected one BC Albers shape per label.")
    windows = []
    for grid in grids:
        _, _, x, y, _ = grid
        windows.append(((x.min(), x.max(), y.min(), y.max()), grid))
    seen = set()
    for feature in layer:
        key = int(feature.GetField("OBJECTID"))
        if (key in seen or key not in labels
                or labels[key]["BEDROCK_UNIT_ID"] != feature.GetField("BEDROCK_UN")
                or labels[key]["STRATIGRAPHIC_AGE_CODE"] != feature.GetField("STRATIGRAP")):
            raise ValueError(f"Geometry and labels disagree for record {key}")
        seen.add(key)
        geom = feature.GetGeometryRef()
        if geom is None or geom.GetGeometryName() not in ("POLYGON", "MULTIPOLYGON"):
            raise ValueError(f"Missing polygon geometry for record {key}")
        nearby = [(bounds, grid) for bounds, grid in windows if intersects(bounds, geom.GetEnvelope())]
        if nearby:
            for poly in ([geom] if geom.GetGeometryName() == "POLYGON" else geom):
                for bounds, grid in nearby:
                    if intersects(bounds, poly.GetEnvelope()):
                        classify(poly, key, grid)
    if seen != labels.keys():
        raise ValueError("Incomplete geometry read.")
    return labels, source["timeStamp"][:10]


def interior(mask):
    """Largest supported square around a node, then nearest to this unit's centroid."""
    cy, cx = (v.mean() for v in np.nonzero(mask))
    rows, cols = mask.shape
    while True:
        padded = np.pad(mask, 1)
        inner = mask.copy()
        for dy in range(3):
            for dx in range(3):
                inner &= padded[dy:dy+rows, dx:dx+cols]
        if not inner.any():
            break
        mask = inner
    y, x = np.nonzero(mask)
    i = np.argmin((y-cy)**2 + (x-cx)**2)
    return [int(x[i]), int(y[i])]


def optional(text):
    return text.strip() if text and text.strip().lower() not in ("", "unknown", "age unknown") else None


def encode(grid, labels, date):
    frame, supported, _, _, raw = grid
    keys = [int(k) for k in np.unique(raw) if k > 0 and labels[k]["ROCK_CLASS"]]
    keys.sort(key=lambda k: (-np.sum(raw == k), labels[k]["BEDROCK_UNIT_ID"]))
    index = np.zeros_like(raw, dtype=np.uint16).reshape(frame["rows"], frame["columns"])
    units = []
    for local_id, key in enumerate(keys, 1):
        record = labels[key]
        mask = raw.reshape(index.shape) == key
        index[mask] = local_id
        units.append(dict(id=record["BEDROCK_UNIT_ID"], rockClass=record["ROCK_CLASS"],
                          unit=record["UNIT"].strip(), lithology=optional(record["ROCK_TYPE_DESCRIPTION"]),
                          age=optional(record["STRATIGRAPHIC_AGE_NAME"]), at=interior(mask), count=int(mask.sum())))
    mapped = int(np.count_nonzero(index))
    if not units or np.any(index.ravel()[~supported]):
        raise ValueError(f"Review coverage for {frame['site']}")
    # Each pair is (exclusive column end, one-based local unit). Zero is unknown.
    runs = []
    for row in index:
        ends = np.r_[np.flatnonzero(row[1:] != row[:-1])+1, frame["columns"]]
        runs.append(np.column_stack((ends, row[ends-1])).ravel().tolist())
    result = dict(**frame, asOf=date, mapped=mapped, units=units, runs=runs)
    payload = (json.dumps(result, ensure_ascii=False, separators=(",", ":"), allow_nan=False)+"\n").encode()
    decoded = json.loads(payload)
    check = np.array([np.repeat(row[1::2], np.diff([0]+row[::2])) for row in decoded["runs"]])
    if not np.array_equal(check, index) or len(payload) > 65536:
        raise ValueError("Review the grid encoding.")
    print(frame["site"], len(units), "units,", mapped, "mapped,",
          int(supported.sum()) - mapped, "without a unit including", int((raw == -1).sum()),
          "ambiguous,", int((~supported).sum()), "terrain gaps,", len(payload), "bytes")
    return payload


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    grids = [site_grid(site) for site in SITES]
    labels, date = survey(cache, grids)
    files = [encode(grid, labels, date) for grid in grids]
    for site, payload in zip(SITES, files):
        path = DATA / "bedrock" / (site+".json")
        if not path.exists() or path.read_bytes() != payload:
            pending = path.with_suffix(".partial")
            pending.write_bytes(payload)
            pending.replace(path)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 -B build.py PRIVATE_CACHE")
    main(Path(sys.argv[1]).resolve())
