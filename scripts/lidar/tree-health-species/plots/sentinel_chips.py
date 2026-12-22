"""Clear Sentinel-2 L2A chips (5x5 px at 10 m, 5x5 at 20 m) round each plot, five seasonal windows, 2020-2024."""

import workdir  # noqa: F401  moves to TREE_WORK

import json
import os
import time
import urllib.request
import glob

os.environ.update(
    GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
    GDAL_HTTP_MAX_RETRY="4",
    GDAL_HTTP_RETRY_DELAY="1",
    GDAL_HTTP_TIMEOUT="40",
    CPL_VSIL_CURL_CACHE_SIZE="64000000",
    GDAL_NUM_THREADS="1",
)
import numpy as np, rasterio
from pyproj import Transformer
from concurrent.futures import ThreadPoolExecutor

W = {
    "spring": ("04-15", "05-14"),
    "leafout": ("05-15", "06-14"),
    "summer": ("07-01", "08-25"),
    "fall": ("09-10", "10-07"),
    "late": ("10-08", "11-10"),
}
B10 = ["blue", "green", "red", "nir"]
B20 = ["rededge1", "rededge2", "rededge3", "nir08", "swir16", "swir22"]
YR = range(2020, 2025)
KEEP = 4


def post(b):
    for k in range(5):
        try:
            r = urllib.request.Request(
                "https://earth-search.aws.element84.com/v1/search",
                json.dumps(b).encode(),
                {"Content-Type": "application/json"},
            )
            return json.load(urllib.request.urlopen(r, timeout=60))["features"]
        except Exception as e:
            err = e
            time.sleep(1 + 2 * k)
    raise err


def read(u, lon, lat, n=5):
    for k in range(3):
        try:
            with rasterio.open(u) as s:
                x, y = Transformer.from_crs(4326, s.crs, always_xy=True).transform(lon, lat)
                c, r = ~s.transform * (x, y)
                c, r = (int(c) - n // 2, int(r) - n // 2)
                a = s.read(1, window=((r, r + n), (c, c + n)), boundless=False)
                if a.shape != (n, n):
                    return None
                t = s.transform
                return (a.astype("float32"), (t.c + c * t.a, t.f + r * t.e, t.a), s.crs.to_epsg())
        except Exception as e:
            err = e
            time.sleep(1 + k)
    raise err


def job(a):
    s, lon, lat, w = a
    out = f"sentinel/{s}_{w}.npz"
    if os.path.exists(out):
        return (s, w, "have")
    F = []
    for y in YR:
        F += post(
            {
                "collections": ["sentinel-2-l2a"],
                "intersects": {"type": "Point", "coordinates": [lon, lat]},
                "datetime": f"{y}-{W[w][0]}T00:00:00Z/{y}-{W[w][1]}T23:59:59Z",
                "query": {"eo:cloud_cover": {"lt": 60}},
                "limit": 60,
                "fields": {"include": ["properties", "assets"]},
            }
        )
    F.sort(key=lambda f: f["properties"]["eo:cloud_cover"])
    D = []
    seen = set()
    tried = 0
    for f in F:
        if len(D) >= KEEP or tried >= 14:
            break
        day = f["properties"]["datetime"][:10]
        if day in seen:
            continue
        tried += 1
        try:
            q = read(f["assets"]["scl"]["href"], lon, lat)
        except Exception:
            continue
        if q is None or not np.isin(q[0][1:4, 1:4], (4, 5)).all():
            continue
        try:
            V = {b: read(f["assets"][b]["href"], lon, lat) for b in B10 + B20}
        except Exception:
            continue
        if any((v is None or (v[0] <= 0).any() for v in V.values())):
            continue
        p = f["properties"]
        off = (
            1000.0
            if not p.get("earthsearch:boa_offset_applied") and float(p.get("s2:processing_baseline", "0")) >= 4
            else 0.0
        )
        seen.add(day)
        D.append((f["id"], V, off))
    if not D:
        return (s, w, "none")
    np.savez(
        out,
        ids=[d[0] for d in D],
        epsg=[d[1]["red"][2] for d in D],
        a10=np.array([[d[1][b][0] - d[2] for b in B10] for d in D]),
        a20=np.array([[d[1][b][0] - d[2] for b in B20] for d in D]),
        t10=np.array([d[1]["red"][1] for d in D]),
        t20=np.array([d[1]["swir16"][1] for d in D]),
    )
    return (s, w, len(D))


if __name__ == "__main__":
    P = [json.load(open(f)) for f in sorted(glob.glob("field/*.json"))]
    J = [(p["site"], p["lon"], p["lat"], w) for p in P for w in W]
    n = 0
    t = time.time()
    R = {}

    with ThreadPoolExecutor(48) as ex:
        for r in ex.map(lambda a: (lambda: job(a))(), J):
            R[r[0] + "_" + r[1]] = r[2]
            n += 1
            if n % 50 == 0:
                print(n, "/", len(J), round(time.time() - t), "s", flush=True)
    json.dump(R, open("s2status.json", "w"))
    from collections import Counter

    print(Counter(((k[8:], str(v)) for k, v in R.items())))
