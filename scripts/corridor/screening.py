"""Build the corridor's British Columbia wind and PV screening grid.

Use Python 3 with GDAL 3.10 (OpenFileGDB, PNG, GeoTIFF, ZSTD), NumPy and SciPy.
    python3 scripts/corridor/screening.py /path/to/empty/cache

A refresh is deliberate. Inspect coverage and the independent checks in
screening/model.test.ts before updating them for a new source edition.
Only the derived analytical grid goes in the app, never the source archives.

Adapted Global Wind Atlas v4.0, DTU, World Bank Group and Vortex (CC BY 4.0).
Contains information licensed under the Open Government Licences – Canada
(NRCan solar, NTS coastal polygons) and British Columbia (BC Transmission
Lines and BC Parks, Ecological Reserves and Protected Areas). Terrain from
Mapzen Terrain Tiles on AWS. See Sources.tsx for credits and source links.
"""

from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import math
from http.client import IncompleteRead
from pathlib import Path
import struct
import sys
import time
from threading import Event
from urllib.request import urlopen

import numpy as np
from osgeo import gdal, ogr, osr
from scipy.spatial import cKDTree

gdal.UseExceptions()
ogr.UseExceptions()
osr.UseExceptions()
gdal.SetCacheMax(128 * 1024 * 1024)

# EPSG:3005, metres. One square kilometre per cell. Bounds allow a margin
# around the NTS mainland and islands. Pixel (0, 0) starts in the NW.
WEST, SOUTH, EAST, NORTH = 260, 360, 1880, 1740
W, H = EAST - WEST, NORTH - SOUTH
ALBERS = osr.SpatialReference()
ALBERS.ImportFromEPSG(3005)
WFS = ("https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0"
       "&request=GetFeature&outputFormat=json&srsName=EPSG:3005&typeNames=pub:")
QUERIES = {
    "nts.json": "WHSE_BASEMAPPING.NTS_BC_COASTLINE_POLYS_125M&count=10000"
                "&sortBy=OBJECTID&propertyName=OBJECTID,QCST_TAG,AREA,GEOMETRY",
    "parks.json": "WHSE_TANTALIS.TA_PARK_ECORES_PA_SVW&count=2000"
                  "&sortBy=OBJECTID&propertyName=OBJECTID,PROTECTED_LANDS_DESIGNATION,SHAPE",
    "lines.json": "WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP&startIndex=0&count=10000"
                  "&sortBy=OBJECTID&propertyName=OBJECTID,SHAPE",
}
PV = ("https://ftp.maps.canada.ca/pub/nrcan_rncan/Solar-energy_Energie-solaire/"
      "photovoltaic_canada_photovoltaique/PPSRMC_CEPESPC_FGP_PGF.zip")
WIND = "https://globalwindatlas.info/api/gis/country/CAN/wind-speed/100"
OUT = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/corridor/output/screening/bc.bin.gz"


def fetch(path, url):
    if not path.exists():
        for attempt in range(3):
            try:
                with urlopen(url, timeout=240) as stream:
                    content = stream.read()
                path.write_bytes(content)
                break
            except (OSError, IncompleteRead):
                if attempt == 2:
                    raise
                time.sleep(3 * (attempt + 1))
    return path


def sources(cache):
    """The government WFS can silently cap a request. Refuse partial lists."""
    dates = []
    for name, query in QUERIES.items():
        path = fetch(cache / name, WFS + query)
        doc = json.loads(path.read_bytes())
        n = int(doc["numberMatched"])
        assert n > 0 and n == len(doc["features"]) == len(
            {x["properties"]["OBJECTID"] for x in doc["features"]}
        ), name
        assert doc["crs"]["properties"]["name"].endswith("3005")
        dates.append(doc["timeStamp"][:10])
        print(name, n, dates[-1], flush=True)
    # The map gives the oldest of the three WFS extraction days.
    return int(min(dates).replace("-", ""))


def mask(path, condition=None, line=False):
    ds = ogr.Open(str(path))
    layer = ds.GetLayer(0)
    if condition:
        layer.SetAttributeFilter(condition)
    image = gdal.GetDriverByName("MEM").Create("", W, H, 1, gdal.GDT_Byte)
    image.SetGeoTransform((WEST * 1000, 1000, 0, NORTH * 1000, 0, -1000))
    image.SetProjection(ALBERS.ExportToWkt())
    # Only the displayed strokes touch neighbouring pixels. Area calculations
    # sample the polygon at the centre, and line reach uses the full vectors.
    gdal.RasterizeLayer(image, [1], layer, burn_values=[1],
                        options=["ALL_TOUCHED=TRUE"] if line else [])
    return image.ReadAsArray().astype(bool)


def warp(source, scale=1):
    return gdal.Warp(
        "", source, format="MEM", dstSRS="EPSG:3005", outputType=gdal.GDT_Float32,
        outputBounds=[v * 1000 for v in (WEST, SOUTH, EAST, NORTH)],
        width=W * scale, height=H * scale, resampleAlg="average", dstNodata=np.nan,
        errorThreshold=0,
    ).ReadAsArray()


def wind(cache):
    file = cache / "wind.tif"
    if not file.exists():
        # The Canada layer is a 1.3 GB COG. Read only the full-resolution
        # blocks overlapping BC through its published download redirect.
        with urlopen(WIND, timeout=60) as response:
            url = response.geturl()
        if "/country_tifs_v4/" not in url:
            raise ValueError("Check the Global Wind Atlas edition and terms before updating.")
        part = cache / "wind.part.tif"
        with gdal.config_options({"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
                                  "GDAL_HTTP_MAX_RETRY": "3", "GDAL_HTTP_RETRY_DELAY": "1"}):
            src = gdal.Translate(
                str(part), "/vsicurl/" + url, projWin=[-140, 60.1, -113, 47.7],
                overviewLevel="NONE", creationOptions=["COMPRESS=ZSTD", "PREDICTOR=3", "TILED=YES"],
            )
            src.Close()
            part.replace(file)
    return warp(str(file))


def solar(cache):
    archive = fetch(cache / "solar.zip", PV)
    db = ogr.Open(f"/vsizip/{archive}/PPSRMC_CEPESPC_FGP_PGF.gdb")
    layer = db.GetLayerByName("Photovoltaic_maps")
    # Annual is 1 in the map polygons, unlike 13 in the municipality service.
    layer.SetAttributeFilter("Variable = 'Photovoltaic potential (kWh/kWp)' "
                             "AND Orientation = 'South-facing with latitude tilt' AND Time_period = 1")
    coords = osr.CoordinateTransformation(layer.GetSpatialRef(), ALBERS)
    result = np.zeros((H, W), dtype=np.uint8)
    ambiguous = np.zeros_like(result, dtype=bool)
    # Rasterize each class independently. Mark shared boundary slivers unscored.
    for row in layer:
        low, high = [int(v) for v in row["Value"].split(" - ")]
        assert high == low + 100 and 700 <= low <= 1300 and low % 100 == 0
        shape = row.GetGeometryRef().Clone()
        shape.Transform(coords)
        img = gdal.GetDriverByName("MEM").Create("", W, H, 1, gdal.GDT_Byte)
        img.SetGeoTransform((WEST * 1000, 1000, 0, NORTH * 1000, 0, -1000))
        img.SetProjection(ALBERS.ExportToWkt())
        mem = ogr.GetDriverByName("Memory").CreateDataSource("")
        target = mem.CreateLayer("pv", ALBERS, geom_type=ogr.wkbMultiPolygon)
        feature = ogr.Feature(target.GetLayerDefn())
        feature.SetGeometry(shape)
        target.CreateFeature(feature)
        gdal.RasterizeLayer(img, [1], target, burn_values=[1])
        inside = img.ReadAsArray().astype(bool)
        ambiguous |= (result > 0) & inside
        result[inside] = low // 100
    result[ambiguous] = 0
    return result


def tile(lon, lat):
    return (int((lon + 180) / 360 * 256),
            int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) * 128))


def terrain(cache):
    """Mapzen Terrarium z8 to a 3×3 grid per cell for mean height and slope."""
    folder = cache / "dem"
    folder.mkdir(exist_ok=True)
    x0, y0 = tile(-139.5, 60.3)
    x1, y1 = tile(-113.5, 47.9)

    stop = Event()

    def read(pair):
        if stop.is_set():
            return
        x, y = pair
        try:
            return fetch(folder / f"{x}-{y}.png",
                         f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/8/{x}/{y}.png")
        except Exception:
            # Do not launch the rest of a batch against an unavailable source.
            stop.set()
            raise

    tiles = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(read, tiles))
    mosaic = gdal.GetDriverByName("MEM").Create(
        "", (x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256, 1, gdal.GDT_Float32,
    )
    side = 2 * math.pi * 6378137 / 256
    mosaic.SetGeoTransform(((x0 - 128) * side, side / 256, 0, (128 - y0) * side, 0, -side / 256))
    mosaic.SetProjection("EPSG:3857")
    for x, y in tiles:
        rgb = gdal.Open(str(read((x, y)))).ReadAsArray()
        assert rgb.shape == (3, 256, 256)
        red, green, blue = rgb.astype(np.float32)
        # Keep below-sea-level seafloor samples from lowering mixed coastal cells.
        mosaic.GetRasterBand(1).WriteArray(
            np.maximum(0, red * 256 + green + blue / 256 - 32768),
            256 * (x - x0), 256 * (y - y0),
        )
    heights = warp(mosaic, 3)
    del mosaic
    dy, dx = np.gradient(heights, 1000 / 3)
    degrees = np.degrees(np.arctan(np.hypot(dx, dy)))
    return tuple(a.reshape(H, 3, W, 3).mean(axis=(1, 3)) for a in (heights, degrees))


def buckets(tree, ends, centres):
    """Exact distance to the nearest segment, rounded up to 100 m and capped.

    With segments of at most 100 m, the nearest endpoint squared distance
    exceeds the nearest segment squared distance by at most 50². Test actual
    segments wherever that bound could cross a storage bucket. This preserves
    comparisons to whole km thresholds, including a point exactly on a line.
    """
    d, _ = tree.query(centres, distance_upper_bound=100001)
    d = np.minimum(d, 100100)
    result = np.ceil(d / 100)
    lower = (result - 1) * 100
    radius = np.hypot(lower, 50) + 1e-6
    check = np.flatnonzero((result > 0) & (d <= radius))
    if len(check):
        hits = tree.query_ball_point(centres[check], radius[check])
        segment = ends[np.concatenate(hits) // 2]
        row = np.repeat(check, [len(h) for h in hits])
        v = segment[:, 1] - segment[:, 0]
        offset = centres[row] - segment[:, 0]
        t = np.clip((v * offset).sum(axis=1) / (v * v).sum(axis=1), 0, 1)
        delta = offset - v * t[:, None]
        crosses = (delta * delta).sum(axis=1) <= (lower[row] + 1e-6) ** 2
        result[np.unique(row[crosses])] -= 1
    return result


def line_distance(path, land):
    db = ogr.Open(str(path))
    segments = []
    for feature in db.GetLayer(0):
        route = feature.GetGeometryRef()
        route.Segmentize(100.0)
        pieces = [route] if route.GetGeometryName() == "LINESTRING" else list(route)
        for piece in pieces:
            points = np.asarray(piece.GetPoints())[:, :2]
            segments.append(np.stack((points[:-1], points[1:]), axis=1))
    ends = np.concatenate(segments)
    ends = ends[np.any(ends[:, 0] != ends[:, 1], axis=1)]
    tree = cKDTree(ends.reshape(-1, 2))
    distance = np.full((H, W), 1001, dtype=np.uint16)
    rows, cols = np.nonzero(land)
    for i in range(0, len(rows), 50000):
        y, x = rows[i:i+50000], cols[i:i+50000]
        centres = np.column_stack(((WEST + x + .5) * 1000, (NORTH - y - .5) * 1000))
        distance[y, x] = buckets(tree, ends, centres)
    return distance


def build(cache):
    date = sources(cache)
    land = mask(cache / "nts.json", "QCST_TAG IN ('MAINLAND','ISLAND')")
    protected = mask(cache / "parks.json",
                     "PROTECTED_LANDS_DESIGNATION IN ('PROVINCIAL PARK','PROTECTED AREA','ECOLOGICAL RESERVE')")
    lines = mask(cache / "lines.json", line=True)
    assert 930000 < land.sum() < 960000 and (land & protected).sum() > 60000
    print("Land, parks, lines", land.sum(), (land & protected).sum(), lines.sum(), flush=True)

    pv = solar(cache)
    speed = wind(cache)
    print("Solar classes", np.unique(pv[land], return_counts=True), flush=True)
    print("Wind range", np.nanmin(speed[land]), np.nanmax(speed[land]), flush=True)
    heights, slope = terrain(cache)
    distance = line_distance(cache / "lines.json", land)

    # Floor to the threshold resolution. A class of 69 cannot pass 7.0 m/s.
    winds = np.where(np.isfinite(speed), np.floor(speed * 10), 255)
    grade = np.where(np.isfinite(slope), np.floor(slope * 2), 255)
    elevation = np.where(np.isfinite(heights), np.rint(heights), -32768)
    assert np.nanmax(speed[land]) < 25.5 and np.nanmin(speed[land]) >= 0
    assert np.all(np.isfinite(heights[land])) and np.all(np.isfinite(slope[land]))
    coverage = land & (pv > 0) & (winds < 255) & (grade < 255)
    assert coverage.sum() / land.sum() > .95
    print("Coverage", coverage.sum(), "of", land.sum(), flush=True)

    # Planar, little-endian arrays for direct typed views. Exterior cells are
    # zeroed so the package contains only the study area and compresses well.
    flags = pv | (land.astype(np.uint8) << 7) | (protected.astype(np.uint8) << 6) | (lines.astype(np.uint8) << 5)
    header = struct.pack("<4sHHHHI", b"BCS1", W, H, WEST, NORTH, date)
    raw = bytearray(header)
    for channel, dtype in [(flags, "u1"), (winds, "u1"), (grade, "u1"),
                           (distance, "<u2"), (elevation, "<i2")]:
        raw.extend(np.where(land, channel, 0).astype(dtype).tobytes())
    OUT.write_bytes(gzip.compress(bytes(raw), compresslevel=9, mtime=0))
    print(OUT.name, OUT.stat().st_size, "bytes", flush=True)


if __name__ == "__main__":
    folder = Path(sys.argv[1]).resolve()
    folder.mkdir(parents=True, exist_ok=True)
    build(folder)
