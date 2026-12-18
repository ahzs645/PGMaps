"""Download BC subsets of the 2022 AWI field, BorFIT and Altum products."""

import argparse
import io
import os
import struct
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import laspy
import numpy as np
import pandas as pd
import rasterio
import requests
import tifffile
from pyproj import Transformer
from rasterio.windows import Window

from borfit import SITES, inventory

BASE = "https://download.pangaea.de/dataset/"
TABLE = "https://doi.pangaea.de/10.1594/PANGAEA."
BANDS = ["blue", "green", "red", "red edge", "near infrared", "longwave infrared", "validity mask"]


def retrieve(url, span=None, wait=900):
    """Archive can report 503 while restoring an object from tape."""
    until = time.monotonic() + wait
    headers = {"Accept-Encoding": "identity"}
    if span:
        a, b = span
        headers["Range"] = f"bytes={a}-{b}"
    retries = 0
    while True:
        try:
            with requests.get(url, headers=headers, stream=True, timeout=75) as r:
                if r.status_code in (429, 502, 503, 504) and time.monotonic() < until:
                    interval = max(10, int(r.headers.get("Retry-After", "20")))
                    print(f"Retrying {url.rsplit('/', 1)[-1]} in {interval} s", flush=True)
                else:
                    r.raise_for_status()
                    if span:
                        if r.status_code != 206:
                            raise ValueError("Server must support partial reads")
                        total = int(r.headers["Content-Range"].split("/")[-1])
                        end = min(total - 1, b)
                        if (
                            r.headers["Content-Range"] != f"bytes {a}-{end}/{total}"
                            or len(r.content) != end + 1 - a
                        ):
                            raise ValueError("Incorrect HTTP range")
                        return r.content, total
                    return r.content
        except (
            requests.Timeout,
            requests.ConnectionError,
            requests.exceptions.ChunkedEncodingError,
        ):
            retries += 1
            if retries > 4 or time.monotonic() > until:
                raise
            interval = 2**retries
        time.sleep(interval)


def sources(root):
    for key, name in [("982332", "survey.tsv"), ("980505", "borfit.tsv"), ("995738", "altum.tsv")]:
        f = root / name
        if not f.exists():
            raw = retrieve(TABLE + key + "?format=textfile")
            if b"\n*/\n" not in raw:
                raise ValueError("Expected PANGAEA data matrix")
            f.write_bytes(raw)
    raw = (root / "borfit.tsv").read_text(encoding="utf-8")
    files = pd.read_csv(io.StringIO(raw.split("\n*/\n", 1)[1]), sep="\t")
    expected = files[files["Area"] == "British Columbia, Canada"]["Binary"]
    if len(expected) != 13:
        raise ValueError("Review current BorFIT coverage before changing the benchmark")
    cloud = root / "lidar"
    cloud.mkdir(exist_ok=True)
    for name in expected:
        if Path(name).name != name or name[:7] not in SITES or not name.endswith(".laz"):
            raise ValueError("Unexpected BorFIT entry")
        path = cloud / name
        if not path.exists():
            b = retrieve(BASE + "980505/files/" + name)
            if not b.startswith(b"LASF"):
                raise ValueError("Expected LAZ point cloud")
            path.write_bytes(b)
    return inventory(root / "survey.tsv")


def windows(site, path, field, root):
    with rasterio.open(path) as f:
        if f.count != 7 or f.crs is None or not 0.02 < f.res[0] < 0.05:
            raise ValueError("Review Altum image grid")
        positions = {}
        for p in sorted((root / "lidar").glob(site + "*.laz")):
            key = p.name.split("_")[2].zfill(2)
            with laspy.open(p) as src:
                h = src.header
                x, y = (h.mins[:2] + h.maxs[:2]) / 2
                positions[key] = f.index(
                    *Transformer.from_crs(h.parse_crs(), f.crs, always_xy=True).transform(x, y)
                )
        g = field[field.site == site]
        x, y = Transformer.from_crs(4326, f.crs, always_xy=True).transform(
            g.lon.values, g.lat.values
        )
        positions["field"] = f.index(float(np.median(x)), float(np.median(y)))
        win = {}
        for k, (r, c) in positions.items():
            s = round((27 if k == "field" else 18) / f.res[0])
            win[k] = Window(c - s, r - s, 2 * s, 2 * s).intersection(
                Window(0, 0, f.width, f.height)
            )
        return win


def ranges(page, win):
    # Tile storage order differs from row order in the Metashape files.
    if page.tilewidth != 256 or page.tilelength != 256 or page.planarconfig != 1:
        raise ValueError("Unexpected TIFF layout")
    blocks = set()
    for w in win.values():
        for i in range(w.row_off // 256, (w.row_off + w.height - 1) // 256 + 1):
            for j in range(w.col_off // 256, (w.col_off + w.width - 1) // 256 + 1):
                blocks.add(i * ((page.imagewidth + 255) // 256) + j)
    jobs = []
    for b in sorted(blocks, key=lambda i: page.dataoffsets[i]):
        lo = page.dataoffsets[b]
        hi = lo + page.databytecounts[b] - 1
        if not lo or hi < lo:
            raise ValueError("Missing TIFF block")
        if jobs and 0 < lo - jobs[-1][1] < 20000 and hi - jobs[-1][0] < 7400000:
            jobs[-1][1] = hi
        else:
            jobs.append([lo, hi])
    return jobs


def mosaic(site, root, field, read=retrieve):
    chips = root / "chips"
    chips.mkdir(exist_ok=True)
    keys = ["field"] + [
        p.name.split("_")[2].zfill(2) for p in (root / "lidar").glob(site + "*.laz")
    ]
    if all((chips / f"{site}_{k}.tif").exists() for k in keys):
        return
    url = BASE + f"995738/files/{site}_MSI-orthomosaic.tif"
    # Restore just the relevant bytes to a sparse local file. Never retain it as
    # an apparently complete orthomosaic.
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        path = Path(tmp) / "source.tif"
        head, n = read(url, (0, 16383))
        if head[:4] != b"II*\0" or n > 2**32:
            raise ValueError("Expected classic little-endian TIFF")
        first = struct.unpack("<I", head[4:8])[0]
        buf, size = read(url, (first, first + 524287))
        if n != size:
            raise ValueError("Source changed during download")
        with path.open("wb") as f:
            f.truncate(n)
            f.write(head)
            f.seek(first)
            f.write(buf)
        win = windows(site, path, field, root)
        with tifffile.TiffFile(path) as t:
            jobs = ranges(t.pages[0], win)
        with path.open("r+b") as f:
            for a, b in jobs:
                buf, size = read(url, (a, b))
                if size != n:
                    raise ValueError("Source changed during download")
                f.seek(a)
                f.write(buf)
        with rasterio.open(path) as r:
            for k, w in win.items():
                dst = Path(tmp) / f"{site}_{k}.tif"
                d = r.read(window=w)
                with rasterio.open(
                    dst,
                    "w",
                    driver="GTiff",
                    width=w.width,
                    height=w.height,
                    count=7,
                    dtype="uint16",
                    crs=r.crs,
                    transform=r.window_transform(w),
                    compress="deflate",
                    predictor=2,
                ) as f:
                    f.write(d)
                    f.descriptions = BANDS
                os.replace(dst, chips / dst.name)
                print(site, k, round(float((d[6] == 65535).mean()), 4), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root", type=Path)
    p.add_argument("--sites", nargs="+", choices=SITES, default=SITES)
    args = p.parse_args()
    args.root.mkdir(parents=True, exist_ok=True)
    field = sources(args.root)
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(lambda site: mosaic(site, args.root, field), args.sites))
