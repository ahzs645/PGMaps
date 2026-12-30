"""Build five PGMaps tabletop crops from open terrain. From this folder run
python3 prepare.py /path/to/private-cache with GDAL, NumPy, Pillow and pyproj installed.
Only the smaller display grids and their shade textures belong in bcdatamapper. Delete no source tiles.

The sites are independent display windows near the NRCan inventory points.
LidarBC DEM sheets are dated deliveries. No two survey years are blended.
"""
import hashlib
import json
from pathlib import Path
import sys
import urllib.request

import numpy as np
from PIL import Image
from osgeo import gdal
from pyproj import CRS, Transformer

# bcdatamapper publishes the grids at /data/corridor/tabletop.
DATA = Path(__file__).resolve().parents[4] / "vendor/bcdatamapper/datascrapers/corridor/output/tabletop"
gdal.UseExceptions()
gdal.SetConfigOption("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
gdal.SetConfigOption("GDAL_HTTP_TIMEOUT", "90")
gdal.SetConfigOption("GDAL_HTTP_MULTIRANGE", "SERIAL")
gdal.SetConfigOption("CPL_VSIL_CURL_USE_HEAD", "NO")
gdal.SetConfigOption("CPL_VSIL_CURL_CHUNK_SIZE", "524288")
gdal.SetConfigOption("GDAL_HTTP_MAX_RETRY", "2")

NRS = "https://nrs.objectstore.gov.bc.ca/gdwuts"
MOSAIC = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif"
# Product sheets, rather than arbitrary query results. At 1 m the first node
# averages a spacing × spacing pixel block centred at west, north.
SITES = {
    "gibraltar": (546200, 5821030, 283, 166, 16, {
        "20240519_20240519": "093b059_1_2_4 093b059_1_4_2 093b059_1_4_4",
        "20240520_20240609": "093b059_2_1_3 093b059_2_1_4 093b059_2_3_1 093b059_2_3_2",
    }),
    "milligan": (433005, 6110445, 275, 247, 12, {
        "20250905_20250905": "093n020_2_1_2 093n020_2_1_4 093n020_2_2_1 093n020_2_2_3 093n020_2_3_2",
        "20250822_20250905": "093n020_2_2_2 093n020_2_2_4 093n020_2_4_1 093n020_2_4_2 093o011_1_1_1 093o011_1_1_3",
        "20250822_20250822": "093o011_1_3_1",
    }),
    "willow": (547560, 6164275, 256, 233, 12, {
        "20250522_20250815": "093o059_4_4_3 093o059_4_4_4 093o069_2_2_1 093o069_2_2_2 093o069_2_2_3 093o069_2_2_4",
        "20250513_20250531": "093o060_3_3_3 093o070_1_1_1 093o070_1_1_3",
    }),
    # Focus on a contiguous southern crop. The 2022 delivery has a large
    # gap here and the 2017 survey crosses only the north of the site.
    "fording": (650520, 5563110, 245, 176, 14, {"2016": "082j016"}),
    # The 2020 provincial DEM does not span this pit. Resample the
    # federal 30 m terrain mosaic in UTM 10N without sharpening it.
    "highland": (635300, 5596850, 265, 197, 30, {}),
}


def read_dem(cache, url):
    name = url.rsplit("/", 1)[-1]
    if name == "mrdem-30-dtm.tif" or "082j016" in name:
        # The federal COG spans Canada. Read only the local range.
        return gdal.Open("/vsicurl/" + url)
    tile = cache / name
    if not tile.exists():
        with urllib.request.urlopen(url, timeout=90) as stream:
            payload = stream.read(25_000_000)
        if payload[:4] not in (b"II*\x00", b"MM\x00*"):
            raise ValueError(f"Unexpected DEM response from {url}")
        tile.write_bytes(payload)
    return gdal.Open(str(tile))


def bc_samples(cache, urls, bounds, epsg, rows, columns, step):
    west, south, east, north = bounds
    values = np.full((north-south, east-west), np.nan, np.float32)
    distance = np.full(values.shape, np.inf, np.float32)
    tiles = []
    for url in urls:
        ds = read_dem(cache, url)
        ox, dx, rx, oy, ry, dy = ds.GetGeoTransform()
        if (dx, rx, ry, dy) != (1, 0, 0, -1) or int(ox)!=ox or int(oy)!=oy:
            raise ValueError(f"Expected aligned 1 m DEM in {url}")
        if CRS.from_wkt(ds.GetProjection()).to_2d().to_epsg()!=epsg:
            raise ValueError(f"Unexpected CRS in {url}")
        x, y = int(ox)-west, north-int(oy)
        x0, y0, x1, y1 = max(x,0), max(y,0), min(x+ds.RasterXSize, east-west), min(y+ds.RasterYSize, north-south)
        band = ds.GetRasterBand(1)
        block = band.ReadAsArray(x0-x,y0-y,x1-x0,y1-y0)
        good = np.isfinite(block) & (block != band.GetNoDataValue())
        if not good.any():
            continue
        if np.any((block[good]<100)|(block[good]>3500)):
            raise ValueError(f"Unexpected heights in {url}")
        # The nearest tile centre owns supported overlaps in the same delivery.
        dest = values[y0:y1,x0:x1]
        dist = distance[y0:y1,x0:x1]
        grid = ((np.arange(y0,y1,dtype=np.float32)+0.5-y-ds.RasterYSize/2)**2)[:,None] + (
            np.arange(x0,x1,dtype=np.float32)+0.5-x-ds.RasterXSize/2)**2
        take = good & (grid<dist)
        dest[take] = block[take]
        dist[take] = grid[take]
        tiles.append(url.rsplit("/",1)[-1])
    cells = values.reshape(rows,step,columns,step)
    count = np.isfinite(cells).sum(axis=(1,3))
    heights = np.nansum(cells,axis=(1,3),dtype=np.float64) / count.clip(min=1)
    heights[count < (step**2 / 2)] = np.nan
    return heights, tiles, int(count.sum()), int(values.size), values


def shade(values, path):
    """Relief detail in the same footprint. Use 4 m cells where possible and
    central differences towards the NW. Unsupported neighbourhoods are flat.
    This visual channel is never used for readings, profiles or dimensions.
    """
    height, width = values.shape
    stride = 4 if height % 4 == 0 and width % 4 == 0 else 2
    cells = values.reshape(height//stride,stride,width//stride,stride)
    count = np.isfinite(cells).sum(axis=(1,3))
    means = np.nansum(cells,axis=(1,3),dtype=np.float64)/count.clip(min=1)
    means[count==0] = np.nan
    dy, dx = np.gradient(means,stride)
    slope = np.clip(dx*1.05+dy*.85,-.48,.24)
    light = (1+slope)/(1+dx**2+dy**2)**.28
    tone = np.where(np.isfinite(means) & np.isfinite(light),np.clip(light*.85,0,1),.85)
    image = Image.fromarray(np.uint8(tone*255))
    image.thumbnail((1200,1200))
    image.save(path.with_suffix(".jpg"),quality=90,optimize=True)


def compile_site(cache, name, west, north, columns, rows, step, sheets):
    bounds = (west-step//2, north-rows*step+step//2, west+columns*step-step//2, north+step//2)
    epsg = 2955 if name == "fording" else 3157
    if sheets:
        zone = "11" if name=="fording" else "10"
        urls = [f"{NRS}/{tile[:3]}/{tile[:4]}/{date[:4]}/dem/bc_{tile}_xli1m_utm{zone}_{date}.tif"
                for date, ids in sheets.items() for tile in ids.split()]
        if len({date[:4] for date in sheets})!=1:
            raise ValueError("Mixed acquisition years")
        heights, tiles, supported, total, values = bc_samples(cache,urls,bounds,epsg,rows,columns,step)
        survey = int(next(iter(sheets))[:4])
    else:
        ds = read_dem(cache,MOSAIC)
        out = gdal.Warp("",ds,format="MEM",dstSRS=f"EPSG:{epsg}",outputBounds=bounds,
                        width=columns,height=rows,resampleAlg="bilinear",dstNodata=-32767)
        heights = out.ReadAsArray()
        heights[heights==-32767] = np.nan
        tiles, survey = ["mrdem-30-dtm.tif"], None
        supported, total = int(np.isfinite(heights).sum()), int(heights.size)
    if not 0.92 < supported/total <= 1 or heights.shape!=(rows,columns):
        raise ValueError(f"Check {name} coverage and dimensions")
    centre = Transformer.from_crs(epsg,4326,always_xy=True).transform(
        west+(columns-1)*step/2,north-(rows-1)*step/2)
    grid = dict(site=name,epsg=epsg,west=west,north=north,centre=[round(v,6) for v in centre],
                rows=rows,columns=columns,step=step,survey=survey,tiles=tiles,
                supported=supported,total=total,
                dm=[int(round(v*10)) if np.isfinite(v) else None for v in heights.flat])
    path = DATA / "grids" / (name+".json")
    path.parent.mkdir(exist_ok=True)
    if sheets:
        shade(values, path)
    path.write_text(json.dumps(grid,separators=(",",":"))+"\n")
    data = json.loads(path.read_text())
    assert len(data["dm"])==rows*columns
    print(name,len(tiles),survey,grid["centre"],round(supported/total,5),grid["dm"].count(None),
          round(np.nanmin(heights),1),round(np.nanmax(heights),1),hashlib.sha256(path.read_bytes()).hexdigest())


if __name__=="__main__":
    if len(sys.argv)!=2:
        sys.exit("Usage: python3 prepare.py PRIVATE_CACHE")
    cache = Path(sys.argv[1])
    cache.mkdir(parents=True,exist_ok=True)
    for site, setting in SITES.items():
        compile_site(cache,site,*setting)
