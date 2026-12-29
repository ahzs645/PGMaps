"""Build the independent PG building edition from Statistics Canada ODB v3.

    python -m pip install -r scripts/corridor/city-history-requirements.txt
    curl -fL https://www150.statcan.gc.ca/n1/pub/34-26-0001/2018001/zip/ODB_v3_BC.zip -o "$CACHE/ODB_v3_BC.zip"
    python scripts/corridor/city-history.py "$CACHE/ODB_v3_BC.zip"

The 15 April 2025 ODB release includes City outlines downloaded 4 December 2024.
The source's survey date is unknown. See the provider CSV in this exact release.
Contains information licensed under the Open Government Licence – Canada and
the Open Government License – City of Prince George. PGMaps projected and
clipped the display geometry. Only the original archived heights accompany it.
"""

import csv
import hashlib
import io
import json
import shutil
import sqlite3
import sys
import tempfile
import zipfile
from pathlib import Path

import pyproj
import shapely as geo
from city import DEGREES, FRAME, GRID, ORIGIN, OUT, SCALE, at, outline, parts

OUTPUT = OUT.parent / "history/odb-v3.json"
SHA256 = "d698798dfa2af3cfc5a20ac59c09d43348327dc321ee2b6e2d528acc2a8a0edd"
DOWNLOADED = "2024-12-04"
PUBLISHED = "2025-04-15"
PROVIDER = "City of Prince George"


def wkb(blob):
    """Strip the GeoPackage header and its optional bounding box per OGC GeoPackage §2.1.3."""
    flags = blob[3]
    order = "little" if flags & 1 else "big"
    envelope = (flags >> 1) & 7
    if blob[:3] != b"GP\x00" or flags & 0x30 or envelope > 4 or int.from_bytes(blob[4:8], order) != 3347:
        raise ValueError("Unexpected geometry in the British Columbia geopackage")
    return blob[8 + (0, 32, 48, 48, 64)[envelope] :]


def rows(database):
    # EPSG:3347 is the ODB's published Statistics Canada Lambert coordinate system.
    lambert = pyproj.Transformer.from_crs(4326, 3347, always_xy=True)
    west, south, east, north = lambert.transform_bounds(*DEGREES.bounds)
    # The archive combines some building rows with address points. Read geometry and height only.
    return database.execute(
        """
        SELECT a.fid, a.geom, a.height
        FROM rtree_ODB_v3_BC_geom f JOIN ODB_v3_BC a ON a.fid = f.id
        WHERE f.minx <= ? AND f.maxx >= ? AND f.miny <= ? AND f.maxy >= ?
          AND a.source = ? AND a.dataset IN ('Building Outlines', 'Building Outlines; Civic Address Points')
        ORDER BY a.fid
        """,
        (east, west, north, south, PROVIDER),
    )


def buildings(database):
    # Preserve the city's display frame. Invert Lambert to NAD83 then apply EPSG:1946 as
    # for the City's WGS84 service output. Comparing 96 vertices in both native UTM and
    # service WGS84 gave <1 cm residual with this step and a 1.28 m shift without it.
    native = pyproj.Transformer.from_crs(3347, 4269, always_xy=True)
    display = pyproj.Transformer.from_crs(4617, 4326, always_xy=True, accuracy=1)
    for fid, blob, value in rows(database):
        geometry = geo.force_2d(geo.from_wkb(wkb(blob)))
        geometry = geo.transform(geometry, native.transform, interleaved=False)
        geometry = geo.transform(geometry, display.transform, interleaved=False)
        geometry = geo.transform(geometry, lambda xy: (xy - ORIGIN) * SCALE)
        if not geometry.is_valid:
            geometry = geo.make_valid(geometry)
        if not FRAME.covers(geometry):
            continue
        polygons = list(parts(geo.set_precision(geometry, GRID), "Polygon"))
        if len(polygons) != 1 or polygons[0].area < 1:
            continue
        body = polygons[0]
        center = at(body)
        if not body.contains(geo.Point(center)):
            raise ValueError(f"No interior label for ODB row {fid}")
        height = None if value in (None, "", "..") else float(value)
        if height is not None and height <= 0:
            raise ValueError(f"Check height for ODB row {fid}")
        yield {
            "id": fid,
            "at": center,
            "area": round(body.area, 1),
            "height": height,
            "rings": outline(body),
            # All downtown name/type fields are missing in this edition. Keep current attributes out.
            "name": "",
            "kind": "Archived building",
            "ground": None,
            "zone": "",
            "year": None,
        }


def build(path):
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != SHA256:
            raise ValueError("Expected Statistics Canada ODB v3 BC, release of 15 April 2025")
    with zipfile.ZipFile(path) as archive, tempfile.TemporaryDirectory(dir=path.parent) as scratch:
        with archive.open("ODB_v3_data_providers.csv") as csv_file:
            providers = csv.DictReader(io.TextIOWrapper(csv_file, encoding="utf-8-sig"))
            dates = [
                row["download_date"]
                for row in providers
                if row["source"] == PROVIDER and row["dataset"] == "Building Outlines"
            ]
            if dates != [DOWNLOADED]:
                raise ValueError("Unexpected ODB building source")
        # SQLite's spatial index needs seekable input. Keep the 648 MB package outside the app.
        gpkg = Path(scratch) / "odb.gpkg"
        with archive.open("ODB_v3_BC.gpkg") as src, gpkg.open("wb") as dest:
            shutil.copyfileobj(src, dest)
        database = sqlite3.connect(gpkg.resolve().as_uri() + "?mode=ro", uri=True)
        try:
            bodies = list(buildings(database))
        finally:
            database.close()
    if len(bodies) < 4000:
        raise ValueError("Missing Prince George building records")
    return {
        "edition": "ODB v3",
        "published": PUBLISHED,
        "downloaded": DOWNLOADED,
        "origin": ORIGIN,
        "bounds": [int(v) for v in FRAME.bounds],
        "buildings": bodies,
    }


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python scripts/corridor/city-history.py CACHE/ODB_v3_BC.zip")
    result = build(Path(sys.argv[1]))
    partial = OUTPUT.with_suffix(".partial")
    partial.write_bytes((json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n").encode())
    partial.replace(OUTPUT)
    print(len(result["buildings"]), "outlines")
    print(sum(row["height"] is not None for row in result["buildings"]), "reported heights")
