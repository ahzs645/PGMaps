"""Rebuild the BC overview of canopy in 2000 and annual loss through 2025.

    python3 scripts/corridor/loss.py /tmp/pgmaps-loss

Requires GDAL 3 with Python bindings and numpy. Use a new, empty directory
outside the app to refresh (~1.3 GB). The upstream GeoTIFFs have one strip
per row. Read the headers and a bounded strip range covering the BC latitude span.
The temporary files are intentionally incomplete away from those strips.

Source: Hansen/UMD/Google/USGS/NASA, Global Forest Change v1.13, CC BY 4.0
https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/download.html
https://creativecommons.org/licenses/by/4.0/
Hansen et al. 2013, Science 342, 850–853. https://doi.org/10.1126/science.1244693
Contains information licensed under the Open Government Licence – Canada
(Natural Resources Canada, NTS BC Coastline Polygons).
"""
import base64
import json
import math
import re
import sys
import time
import urllib.error
import urllib.request
import zlib
from pathlib import Path

import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
ogr.UseExceptions()
osr.UseExceptions()
gdal.SetCacheMax(128 * 1024**2)

OUT = Path(__file__).resolve().parents[2] / "vendor/bcdatamapper/datascrapers/corridor/output/resources/loss"
BASE = ("https://storage.googleapis.com/earthenginepartners-hansen/"
        "GFC-2025-v1.13/Hansen_GFC-2025-v1.13_")
NTS = ("https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0"
       "&request=GetFeature&outputFormat=json&srsName=EPSG:3005&typeNames=pub:"
       "WHSE_BASEMAPPING.NTS_BC_COASTLINE_POLYS_125M&count=10000"
       "&sortBy=OBJECTID&propertyName=OBJECTID,QCST_TAG,AREA,GEOMETRY")
# NW corner, range of rows in the tile, end exclusive. Trim at 60° N.
TILES = [(60, -130, 0, 40000), (60, -120, 24500, 40000),
         (60, -140, 0, 33000), (50, -130, 0, 7000), (50, -120, 0, 4200)]
BANDS = ("treecover2000", "lossyear", "datamask")
STEP = 0.00025


def read_range(url, start, end, etag=None):
    headers = {"Range": f"bytes={start}-{end-1}"}
    if etag:
        headers["If-Match"] = etag
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=90) as r:
                expected = fr"bytes {start}-{end-1}/\d+"
                if r.status != 206 or not re.fullmatch(expected, r.headers.get("Content-Range", "")):
                    raise ValueError(f"Expected {expected}, got {r.status} {r.headers.get('Content-Range')}")
                if not r.headers.get("ETag") or (etag and r.headers["ETag"] != etag):
                    raise ValueError("Missing or inconsistent version during download")
                data = r.read(end - start + 1)
                if len(data) != end - start:
                    raise OSError("Incomplete range")
                return data, r.headers["ETag"]
        except (OSError, urllib.error.URLError):
            if attempt == 3:
                raise
            time.sleep(2**attempt)


def download(cache, tile, key):
    lat, lon, y0, y1 = tile
    name = f"{key}_{lat}N_{-lon}W.tif"
    url = BASE + name
    path = cache / ("v1.13-partial-" + name)
    if path.is_file():
        return path
    partial = path.with_suffix(".tmp")
    header, tag = read_range(url, 0, 350000)
    partial.write_bytes(header)
    ds = gdal.Open(str(partial))
    band = ds.GetRasterBand(1)
    assert ds.RasterXSize == ds.RasterYSize == 40000 and ds.RasterCount == 1
    assert ds.GetGeoTransform() == (lon, STEP, 0, lat, 0, -STEP)
    assert ds.GetSpatialRef().GetAuthorityCode(None) == "4326"
    assert band.GetBlockSize() == [40000, 1] and band.DataType == gdal.GDT_Byte
    offsets = [int(band.GetMetadataItem(f"BLOCK_OFFSET_0_{i}", "TIFF")) for i in range(y0, y1)]
    assert all(a < b for a, b in zip(offsets, offsets[1:]))
    end = offsets[-1] + int(band.GetMetadataItem(f"BLOCK_SIZE_0_{y1-1}", "TIFF"))
    ds = band = None
    start = max(offsets[0], len(header))
    assert 0 < end - start < 700_000_000
    print(name, f"{(end - start)/1e6:.1f} MB", flush=True)
    with partial.open("r+b") as stream:
        stream.seek(start)
        while start < end:
            stop = min(end, start + 24 * 1024**2)
            data, _ = read_range(url, start, stop, tag)
            stream.write(data)
            start = stop
    partial.replace(path)
    return path


def refresh(cache):
    cache.mkdir(exist_ok=True, parents=True)
    for tile in TILES:
        for key in BANDS:
            download(cache, tile, key)


# Uniform grid in the map's Web Mercator world. Use the same projection
# as MapLibre to draw an image without any north–south pixel drift.
WORLD = 16384
LEFT, TOP, RIGHT, BOTTOM = 1850, 4750, 3010, 5690
WIDTH = RIGHT - LEFT
HEIGHT = BOTTOM - TOP
# A histogram for each cell. 0 is omitted, 1 land with canopy <=30%,
# 2 land with canopy >30% and no recorded loss, 3..27 dated loss.
N = 28


def coordinates(epsg):
    s = osr.SpatialReference()
    s.ImportFromEPSG(epsg)
    s.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return s


def polygons(cache):
    file = cache / "nts.json"
    if not file.exists():
        with urllib.request.urlopen(NTS, timeout=90) as req:
            data = req.read(32_000_000)
        assert len(data) < 32_000_000
        json.loads(data)
        file.write_bytes(data)
    rows = json.loads(file.read_bytes())
    assert rows["crs"]["properties"]["name"].endswith(":3005")
    assert len(rows["features"]) == int(rows["numberMatched"]) >= 6000
    geographic = coordinates(4326)
    reverse = osr.CoordinateTransformation(coordinates(3005), geographic)
    db = ogr.GetDriverByName("Memory").CreateDataSource("")
    layer = db.CreateLayer("nts", geographic, ogr.wkbUnknown)
    for row in rows["features"]:
        if row["properties"]["QCST_TAG"] not in ("MAINLAND", "ISLAND"):
            continue
        g = ogr.CreateGeometryFromJson(json.dumps(row["geometry"]))
        g.Transform(reverse)
        feature = ogr.Feature(layer.GetLayerDefn())
        feature.SetGeometry(g)
        layer.CreateFeature(feature)
    assert layer.GetFeatureCount() >= 5800
    return db


def pixel_area(latitude):
    """Hectares per pixel between lines of longitude and latitude on WGS84."""
    a, inv_f = 6378137, 298.257223563
    e = math.sqrt(2 / inv_f - 1 / inv_f**2)
    u = np.sin(np.radians(latitude))
    integral = (u / (1 - (u * e)**2) + np.arctanh(e * u) / e) / 2
    return -np.diff(integral) * (a * a * (1 - e * e) * math.radians(STEP) / 10_000)


def classify(inside, land_mask, canopy, loss):
    """Native pixels get exactly one code. Excluded pixels always get zero."""
    if canopy.max() > 100 or land_mask.max() > 2 or loss.max() > 25:
        raise ValueError("Unexpected Global Forest Change values")
    valid = inside & (land_mask == 1)
    return valid * (1 + (canopy > 30) * (loss + 1))


def aggregate(cache, db, tile, grid, totals):
    lat, lon, y0, y1 = tile
    print("Computing", tile, flush=True)
    tc, year, mask = [gdal.Open(str(download(cache, tile, key))) for key in BANDS]
    # Use the published polygons at native pixel centres, including small
    # islands. This mask has not been simplified for the browser.
    path = cache / "ntsmask.tif"
    shape = gdal.GetDriverByName("GTiff").Create(
        str(path), 40000, y1 - y0, 1, gdal.GDT_Byte,
        options=["BLOCKYSIZE=32", "SPARSE_OK=YES", "COMPRESS=DEFLATE", "ZLEVEL=1"])
    shape.SetProjection(tc.GetProjection())
    shape.SetGeoTransform((lon, STEP, 0, lat - y0 * STEP, 0, -STEP))
    gdal.RasterizeLayer(shape, [1], db.GetLayer(0), burn_values=[1])
    shape.FlushCache()
    xs = lon + (np.arange(40000) + 0.5) * STEP
    edges = lat - np.arange(y0, y1 + 1) * STEP
    ys = np.radians(edges[:-1] - STEP / 2)
    areas = pixel_area(edges)
    cols = np.floor((xs + 180) / 360 * WORLD).astype(np.int32) - LEFT
    rows = np.floor((1 - np.arcsinh(np.tan(ys)) / np.pi) * WORLD / 2).astype(np.int32) - TOP
    for p in range(0, y1 - y0, 96):
        depth = min(96, y1 - y0 - p)
        land = shape.ReadAsArray(0, p, 40000, depth)
        occupied = np.nonzero(land.any(axis=0))[0]
        if len(occupied) == 0:
            continue
        a, b = int(occupied[0]), int(occupied[-1]) + 1
        assert 0 <= cols[a] <= cols[b - 1] < WIDTH
        region = (a, y0 + p, b - a, depth)
        code = classify(land[:, a:b], mask.ReadAsArray(*region),
                        tc.ReadAsArray(*region), year.ReadAsArray(*region))
        # Hectares are always calculated at source resolution. Cell counts
        # for the map are separate and never used to estimate these areas.
        row_weight = np.broadcast_to(areas[p:p + depth, None], code.shape)
        totals += np.bincount(code.ravel(), weights=row_weight.ravel(), minlength=N)
        r = rows[p:p + depth]
        assert 0 <= r[0] <= r[-1] < HEIGHT
        indices = ((r[:, None] - r[0]) * WIDTH + cols[None, a:b]) * N + code
        result = grid[r[0]:r[-1] + 1]
        result += np.bincount(indices.ravel(), minlength=result.size).reshape(result.shape).astype(np.uint32)
    shape = None
    path.unlink()
    print(f"Land so far: {totals[1:].sum():,.0f} ha", flush=True)


def build(cache):
    db = polygons(cache)
    grid = np.zeros((HEIGHT, WIDTH, N), dtype=np.uint32)
    totals = np.zeros(N)
    for tile in TILES:
        aggregate(cache, db, tile, grid, totals)
    return grid, totals


def emit(grid, totals):
    land = grid[:, :, 1:].sum(axis=2, dtype=np.int32)
    canopy = grid[:, :, 2:].sum(axis=2, dtype=np.int32)
    assert 400_000 < (land > 0).sum() < 550_000
    assert 85e6 < totals[1:].sum() < 96e6 and 50e6 < totals[2:].sum() < 70e6
    assert (totals[3:] > 0).all()
    # One count per 0.5 percentage points of mapped land. Round each
    # cumulative share, then difference it, so the error never compounds.
    # Zero means no data in the baseline byte only.
    scale = 200 / np.maximum(land, 1)
    base = np.where(land, 1 + np.rint(canopy * scale), 0).astype('u1')
    running = np.zeros(land.shape, dtype=np.int32)
    prev = np.zeros_like(base)
    changes = np.empty((*land.shape, 25), dtype='u1')
    for i in range(25):
        running += grid[:, :, i + 3].astype(np.int32)
        rounded = np.rint(running * scale).astype('u1')
        assert (rounded >= prev).all()
        changes[:, :, i] = rounded - prev
        prev = rounded
    assert (prev <= np.maximum(base, 1) - 1).all()
    # Parallel streams in row-major cell order. Dates with no change at
    # overview precision are omitted. No data or years are imputed.
    count = np.count_nonzero(changes, axis=2).astype('u1')
    index = np.flatnonzero(changes)
    years = (1 + index % 25).astype('u1')
    values = changes.ravel()[index]
    payload = b''.join(part.tobytes() for part in (base, count, years, values))
    info = {
        'x': LEFT / WORLD, 'y': TOP / WORLD, 'size': 1 / WORLD,
        'width': WIDTH, 'height': HEIGHT,
        'landHa': round(totals[1:].sum()), 'canopyHa': round(totals[2:].sum()),
        'lossHa': [round(n) for n in totals[3:]],
        'cells': base64.b64encode(zlib.compress(payload, 7)).decode('ascii'),
    }
    print('Mapped land cells:', np.count_nonzero(land), 'events:', len(years))
    print({k: v for k, v in info.items() if k != 'cells'})
    data = json.dumps(info, separators=(',', ':'), allow_nan=False) + "\n"
    assert len(data) < 3_500_000
    OUT.mkdir(parents=True, exist_ok=True)
    temp = OUT / "canopy-loss.json.partial"
    temp.write_text(data, encoding="ascii")
    temp.replace(OUT / "canopy-loss.json")
    print("canopy-loss.json", len(data), "bytes")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python3 scripts/corridor/loss.py CACHE_DIRECTORY")
    cache = Path(sys.argv[1])
    refresh(cache)
    emit(*build(cache))
