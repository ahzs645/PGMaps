"""Crop the provincial 15 cm photo around each field plot, 77 m each way, straight from the online file."""

import workdir  # noqa: F401  moves to TREE_WORK

import glob
import json
import os
import urllib.request
from multiprocessing.pool import ThreadPool
import shapefile, rasterio
from rasterio.windows import from_bounds
from shapely.geometry import Point, shape
from shapely import STRtree
from pyproj import Transformer, CRS

INDEX = "https://nrs.objectstore.gov.bc.ca/gdwuts/index/update_2023-06-28/lidar_orthophoto_index_2023-06-28"
os.makedirs("photo-index", exist_ok=True)
for part in ("shp", "dbf", "shx", "prj"):
    if not os.path.exists(f"photo-index/o.{part}"):
        urllib.request.urlretrieve(f"{INDEX}.{part}", f"photo-index/o.{part}")
r = shapefile.Reader("photo-index/o")
K = [i for i, s in enumerate(r.shapes()) if s.shapeType != 0]
T = STRtree([shape(r.shape(i).__geo_interface__) for i in K])
tr = Transformer.from_crs(4326, CRS.from_wkt(open("photo-index/o.prj").read()), always_xy=True)
J = []
for f in sorted(glob.glob("field/*.json")):
    m = json.load(open(f))
    for i in T.query(Point(*tr.transform(m["lon"], m["lat"])), predicate="within"):
        J.append((m, r.record(K[int(i)]).as_dict()))
os.makedirs("photos", exist_ok=True)


def one(a):
    m, d = a
    u = d["s3Url"]
    o = f"photos/{m['site']}_{d['year']}_{d['fid']}.tif"
    try:
        with rasterio.Env(
            GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="60", GDAL_HTTP_MAX_RETRY="3"
        ), rasterio.open("/vsicurl/" + u) as s:
            x, y = Transformer.from_crs(4326, s.crs, always_xy=True).transform(m["lon"], m["lat"])
            w = from_bounds(x - 77, y - 77, x + 77, y + 77, s.transform).round_offsets().round_lengths()
            a = s.read(window=w, boundless=True, fill_value=0)
            p = dict(
                driver="GTiff",
                height=a.shape[1],
                width=a.shape[2],
                count=a.shape[0],
                dtype=a.dtype,
                crs=s.crs,
                transform=s.window_transform(w),
                compress="deflate",
            )
            with rasterio.open(o, "w", **p) as q:
                q.write(a)
            return (
                m["site"],
                d["year"],
                d["fid"],
                d["oper_name"],
                s.res[0],
                s.crs.to_epsg(),
                a.shape,
                a.dtype.name,
                s.nodata,
                round(float((a[:3] == 0).all(0).mean()), 2),
                s.tags().get("TIFFTAG_DATETIME"),
                d["open"],
            )
    except Exception as e:
        return (m["site"], d["year"], u, "FAILED", str(e)[:150])


for q in ThreadPool(6).imap(one, J):
    print(*q, flush=True)
