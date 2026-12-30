"""Prepare the two independent Mount Milligan surfaces. See README.md for sources."""
import hashlib
import json
from pathlib import Path
import sys

import numpy as np
from osgeo import gdal
from pyproj import CRS

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from prepare import DATA, NRS, SITES, bc_samples, read_dem

OLD_TILE = "bc_093n020_xli1m_utm10_2021.tif"
OLD_URL = f"{NRS}/093/093n/2021/dem/{OLD_TILE}"
# Decoded native 1 m support window, including NoData as supplied, in little-endian float32.
OLD_SHA256 = "30b551f0547430a9a6753024b7528b4397a78625951afa4efb14be8951d8e3c7"


def old_window(cache, bounds):
    west, south, east, north = bounds
    width, height = east-west, north-south
    path = cache / ("frame-" + OLD_TILE)
    if not path.exists():
        ds = gdal.Open("/vsicurl/" + OLD_URL)
        x, dx, rx, y, ry, dy = ds.GetGeoTransform()
        if ds.GetRasterBand(1).GetUnitType() != "metre":
            raise ValueError("The 2021 source must report heights in metres.")
        if (dx, rx, ry, dy) != (1, 0, 0, -1) or x != int(x) or y != int(y):
            raise ValueError("The source grid moved. Review the 2021 survey.")
        xoff, yoff = west-int(x), int(y)-north
        if min(xoff, yoff) < 0 or xoff+width > ds.RasterXSize or yoff+height > ds.RasterYSize:
            raise ValueError("The 2021 tile no longer contains the window.")
        gdal.Translate(str(path), ds, srcWin=[xoff, yoff, width, height],
                       creationOptions=["TILED=YES", "COMPRESS=DEFLATE"])
    ds = gdal.Open(str(path))
    band = ds.GetRasterBand(1)
    # The older TIFF records only the horizontal CRS. GeoBC OP22BMRS011 fixes
    # the height reference. See the report and point-cloud cross-check in README.
    if (ds.RasterCount != 1 or ds.GetGeoTransform() != (west, 1, 0, north, 0, -1)
            or CRS.from_wkt(ds.GetProjection()).to_2d().to_epsg() != 3157
            or ds.GetMetadataItem("AREA_OR_POINT") != "Area" or band.GetUnitType() not in ("", "metre")
            or band.GetNoDataValue() != -32767 or band.DataType != gdal.GDT_Float32
            or (ds.RasterXSize, ds.RasterYSize) != (width, height)):
        raise ValueError("Unexpected 2021 crop metadata.")
    z = band.ReadAsArray()
    if hashlib.sha256(z.astype("<f4", copy=False).tobytes()).hexdigest() != OLD_SHA256:
        raise ValueError("The decoded 2021 crop changed. Verify the new delivery before replacing it.")
    # This sheet advertises -32767 but actually uses Float32 minimum outside its footprint.
    z[(z == band.GetNoDataValue()) | (z == np.finfo(np.float32).min)] = np.nan
    if np.any((z < 100) | (z > 3500)):
        raise ValueError("Unexpected 2021 ground values.")
    return z


def current_window(cache, bounds, grid, sheets):
    urls = [f"{NRS}/{tile[:3]}/{tile[:4]}/{date[:4]}/dem/bc_{tile}_xli1m_utm10_{date}.tif"
            for date, ids in sheets.items() for tile in ids.split()]
    for url in urls:
        ds = read_dem(cache, url)
        if (ds.GetSpatialRef().GetAuthorityCode("VERT_CS") != "6647"
                or ds.GetMetadataItem("AREA_OR_POINT") != "Area"):
            raise ValueError(f"Unexpected vertical or pixel reference in {url}")
    # Same nearest-tile-centre overlap ownership as the 2025 plate.
    z, tiles, supported, total, values = bc_samples(
        cache, urls, bounds, grid["epsg"], grid["rows"], grid["columns"], grid["step"])
    dm = [int(round(v*10)) if np.isfinite(v) else None for v in z.flat]
    if (tiles, supported, total, dm) != tuple(grid[k] for k in ("tiles", "supported", "total", "dm")):
        raise ValueError("The rebuilt 2025 surface differs from the current tabletop plate.")
    return values


def alignment_check(older, newer, full, step):
    """Screen for terrain-dependent disagreement. Never shift the survey heights."""
    a = np.where(full, older, np.nan)
    b = np.where(full, newer, np.nan)
    dy, dx = np.gradient((a+b)/2, step)
    keep = full & np.isfinite(dx) & np.isfinite(dy)
    keep[:, [0, -1]] = False
    keep[[0, -1], :] = False
    x = np.column_stack((np.ones(keep.sum()), dx[keep], dy[keep]))
    y = (b-a)[keep]
    fit = np.linalg.lstsq(x, y, rcond=None)[0]
    r2 = 1 - np.var(y - x @ fit)/np.var(y)
    print(f"Alignment screening on {len(y)} complete stencils. Slope components give R² = {r2:.3f}.")


def build(cache):
    site = "milligan"
    west, north, columns, rows, step, sheets = SITES[site]
    grid = json.loads((DATA/"grids/milligan.json").read_text())
    frame = dict(site=site, west=west, north=north, columns=columns, rows=rows, step=step, epsg=3157)
    if grid["survey"] != 2025 or any(grid[k] != v for k, v in frame.items()):
        raise ValueError("Recheck the Mount Milligan grid.")
    left, top = west-step//2, north+step//2
    bounds = (left, top-rows*step, left+columns*step, top)
    old = old_window(cache, bounds)
    new = current_window(cache, bounds, grid, sheets)
    common = np.isfinite(old) & np.isfinite(new)
    full = common.reshape(rows, step, columns, step).all(axis=(1, 3))
    # Only whole, coincident blocks. Never lend a pixel from a different year.
    avg = old.reshape(rows, step, columns, step).mean(axis=(1, 3), dtype=np.float64)
    runs = []
    for y, valid in enumerate(full):
        edges = np.flatnonzero(np.diff(np.r_[False, valid, False]))
        for x0, x1 in edges.reshape((-1, 2)):
            start = int(y*columns+x0)
            older = [int(round(z*10)) for z in avg[y, x0:x1]]
            newer = grid["dm"][start:start+len(older)]
            if any(z is None or not 0 < z < 35000 for z in older+newer):
                raise ValueError("Invalid pair of ground elevations.")
            runs.append([start, older, newer])
    counts = int(common.sum()), int(full.sum())
    if counts != (559448, 3783) or sum(len(a) for _, a, _ in runs) != counts[1]:
        raise ValueError(f"The shared support changed to {counts}. Check both survey footprints.")
    current_avg = new.reshape(rows, step, columns, step).mean(axis=(1, 3), dtype=np.float64)
    alignment_check(avg, current_avg, full, step)
    result = dict(**frame, olderTile=OLD_TILE, newerTiles=grid["tiles"], nativeCommon=counts[0], runs=runs)
    payload = (json.dumps(result, separators=(",", ":"))+"\n").encode("utf-8")
    path = DATA/"surveys/milligan.json"
    if not path.is_file() or path.read_bytes() != payload:
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(payload)
        if json.loads(tmp.read_bytes()) != result:
            raise ValueError("The survey readback failed.")
        tmp.replace(path)
    print(site, counts, len(runs), len(payload), hashlib.sha256(payload).hexdigest())


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 build.py PRIVATE_CACHE")
    directory = Path(sys.argv[1]).resolve()
    directory.mkdir(parents=True, exist_ok=True)
    build(directory)
