"""Sample local summer Sentinel-2 context at a list of BC plot centres.
Use local IDs. Supplying coordinates to the public STAC catalogue requires
permission to disclose them. The search uses a 0.1-degree box, not exact points.
"""

import argparse
import hashlib
import io
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import numpy as np
import pandas as pd
import requests
import tifffile
from pyproj import Transformer
from shapely.geometry import Point, shape

bands = ["blue", "green", "red", "nir", "rededge1", "rededge2", "rededge3", "swir16", "swir22"]
local = threading.local()


def request(url, **kw):
    if not hasattr(local, "session"):
        local.session = requests.Session()
    for i in range(4):
        try:
            r = local.session.get(url, timeout=34, stream=True, **kw)
            if r.status_code in (200, 206):
                return r
            r.raise_for_status()
        except requests.RequestException:
            if i == 3:
                raise
            time.sleep(2**i)


@lru_cache(maxsize=64)
def projection(epsg):
    return Transformer.from_crs(4326, epsg, always_xy=True)


def data(url, a, b):
    with request(url, headers={"Range": f"bytes={a}-{b}", "Accept-Encoding": "identity"}) as r:
        if (
            r.status_code != 206
            or not r.headers["content-range"].startswith(f"bytes {a}-{b}/")
            or len(r.content) != b - a + 1
        ):
            raise ValueError("Bad range")
        return r.content


@lru_cache(maxsize=500)
def header(url):
    return data(url, 0, 32767)


@lru_cache(maxsize=120)
def block(url, a, b):
    return data(url, a, b)


def sample(asset, x, y):
    url = asset["href"]
    if not url.startswith("https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/"):
        raise ValueError("Unexpected source")
    with tifffile.TiffFile(io.BytesIO(header(url))) as tif:
        t = tif.pages[0]
        w = t.tilewidth
        h = t.tilelength
        dx, dy, _ = t.tags[33550].value
        _, _, _, west, north, _ = t.tags[33922].value
        c = int((x - west) // dx)
        r = int((north - y) // dy)
        n = 1
        if not (n <= r < t.imagelength - n and n <= c < t.imagewidth - n):
            raise ValueError("Outside image")
        out = np.empty((3, 3), dtype=float)
        for row in range((r - n) // h, (r + n) // h + 1):
            for col in range((c - n) // w, (c + n) // w + 1):
                i = row * ((t.imagewidth + w - 1) // w) + col
                a = t.dataoffsets[i]
                b = a + t.databytecounts[i] - 1
                if not a or b < a:
                    raise ValueError("Empty block")
                tile = t.decode(block(url, a, b), i)[0][0, :, :, 0]
                y0 = max(row * h, r - n)
                y1 = min((row + 1) * h, r + n + 1)
                x0 = max(col * w, c - n)
                x1 = min((col + 1) * w, c + n + 1)
                out[y0 - r + n : y1 - r + n, x0 - c + n : x1 - c + n] = tile[
                    y0 - row * h : y1 - row * h, x0 - col * w : x1 - col * w
                ]
        return out


@lru_cache(maxsize=180)
def search(x, y, year):
    bbox = f"{x / 10:.1f},{y / 10:.1f},{(x + 1) / 10:.1f},{(y + 1) / 10:.1f}"
    with request(
        "https://earth-search.aws.element84.com/v1/search",
        params={
            "collections": "sentinel-2-l2a",
            "bbox": bbox,
            "datetime": f"{year}-06-20T00:00:00Z/{year}-08-31T23:59:59Z",
            "limit": 100,
        },
    ) as r:
        return sorted(
            r.json()["features"], key=lambda z: (z["properties"]["eo:cloud_cover"], z["id"])
        )


def point(q, out):
    path = out / f"{q.plot}.csv"
    if path.exists():
        return
    errors = []
    try:
        scenes = search(math.floor(q.lon * 10), math.floor(q.lat * 10), int(q.flightYear))
        scenes = [z for z in scenes if shape(z["geometry"]).covers(Point(q.lon, q.lat))]
        for z in scenes[:14]:
            p = z["properties"]
            assets = z["assets"]
            try:
                x, y = projection(p["proj:epsg"]).transform(q.lon, q.lat)
                scl = sample(assets["scl"], x, y)
                if not (scl[1, 1] == 4 and np.isin(scl, [4, 5]).all()):
                    continue
                vals = {}
                for b in bands:
                    ar = sample(assets[b], x, y)
                    if ar.min() <= 0:
                        raise ValueError("Invalid pixels")
                    offset = (
                        0
                        if p.get("earthsearch:boa_offset_applied")
                        else assets[b]["raster:bands"][0].get("offset", 0)
                    )
                    vals[b] = float(np.median(ar) * 0.0001 + offset)
                row = dict(
                    plot=q.plot,
                    scene=z["id"],
                    date=p["datetime"][:10],
                    cloud=p["eo:cloud_cover"],
                    **vals,
                )
                tmp = path.with_suffix(".partial")
                pd.DataFrame([row]).to_csv(tmp, index=False)
                tmp.replace(path)
                print("done", q.plot, row["date"], flush=True)
                return
            except Exception as e:
                errors.append(str(e)[:72])
                if len(errors) > 2 and len(set(errors)) == 1 and "503" in errors[-1]:
                    break
    except Exception as e:
        errors.append(str(e)[:90])
    print("no image", q.plot, errors[:2], flush=True)


def run(plots, out, workers):
    out.mkdir(exist_ok=True, parents=True)
    a = pd.read_csv(plots)
    if not a["plot"].is_unique or not a["plot"].astype(str).str.fullmatch("[0-9]+").all():
        raise ValueError("Use unique numeric plot keys")
    if not (
        a.lat.between(-90, 90) & a.lon.between(-180, 180) & a.flightYear.between(2015, 2100)
    ).all():
        raise ValueError("Expected geographic coordinates and a Sentinel-2 year")
    # A replay can number a different set of input plots from one onwards.
    # Avoid reusing a different survey's cache under the same numeric key.
    stamp = out / "input.sha256"
    fingerprint = hashlib.sha256(plots.read_bytes()).hexdigest()
    if stamp.exists():
        if stamp.read_text().strip() != fingerprint:
            raise ValueError("Use a fresh folder for changed inputs")
    elif any(out.glob("*.csv")):
        raise ValueError("Existing CSV files have no input fingerprint")
    else:
        stamp.write_text(fingerprint + "\n")
    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(lambda q: point(q, out), a.itertuples()))
    files = [out / f"{k}.csv" for k in a["plot"] if (out / f"{k}.csv").exists()]
    if not files:
        raise ValueError("No scenes passed the imagery checks")
    merged = pd.concat(pd.read_csv(f) for f in files)
    merged.to_csv(out / "imagery.csv", index=False)
    a[["plot"]].assign(available=a["plot"].isin(merged["plot"])).to_csv(
        out / "availability.csv", index=False
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("plots", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--workers", type=int, default=4)
    args = p.parse_args()
    run(args.plots, args.out, args.workers)
