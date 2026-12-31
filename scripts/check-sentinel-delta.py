#!/usr/bin/env python3
"""Recompute the PGMaps Delta pilot from Sentinel-2 L2A GeoTIFF byte ranges.

The fixed one-kilometre grid is independent of property boundaries.
Requires requests, numpy, tifffile and imagecodecs.
"""
import argparse
import io
import json
from pathlib import Path

import numpy as np
import requests
import tifffile

FIXTURE = Path(__file__).resolve().parents[1] / "src/pages/dev-sentinel/delta.generated.json"
SEARCH = "https://earth-search.aws.element84.com/v1/search"
BANDS = ("red", "nir", "swir16", "swir22")
# One 10.24 km square in tile T10UDV, upper-left corner in UTM zone 10N.
WEST, NORTH = 492120, 5438580
SIZE = 512


def monthly_scenes(cache, offline):
    for year in range(2021, 2026):
        path = cache / f"delta{year}.json"
        if not path.exists() and not offline:
            response = requests.get(SEARCH, timeout=45, params={
                "collections": "sentinel-2-l2a", "limit": 250,
                "bbox": "-123.09,49.04,-123.01,49.10",
                "datetime": f"{year}-01-01T00:00:00Z/{year}-12-31T23:59:59Z",
                "fields": "id,properties.datetime,properties.eo:cloud_cover,properties.proj:epsg,"
                          "properties.earthsearch:boa_offset_applied,assets.red,assets.nir,"
                          "assets.swir16,assets.swir22,assets.scl",
            })
            response.raise_for_status()
            path.write_bytes(response.content)
        catalogue = json.loads(path.read_bytes())
        scenes = catalogue["features"]
        if len(scenes) < catalogue["context"]["matched"]:
            raise ValueError(f"Incomplete catalogue for {year}")
        for month in range(1, 13):
            key = f"{year}-{month:02d}"
            candidates = [s for s in scenes if "_10UDV_" in s["id"]
                          and s["properties"]["datetime"].startswith(key)]
            yield min(candidates, key=lambda s: (s["properties"]["eo:cloud_cover"], s["id"]))


def window(scene, band, cache, offline):
    """Read only the TIFF header and the one block containing the grid."""
    asset = scene["assets"][band]
    url = asset["href"]
    name = cache / (scene["id"] + band)
    step = asset["proj:transform"][0]
    if (scene["properties"]["proj:epsg"] != 32610 or step not in (10, 20)
            or asset["proj:transform"][:6] != [step, 0, 399960, 0, -step, 5500020]):
        raise ValueError(f"Unexpected grid for {url}")

    def read(suffix, start, count):
        path = name.with_suffix("." + suffix)
        if not path.exists() and not offline:
            interval = f"{start}-{start + count - 1}"
            with requests.get(url, headers={"Range": "bytes=" + interval}, stream=True, timeout=40) as r:
                r.raise_for_status()
                if r.status_code != 206 or not r.headers["Content-Range"].startswith("bytes " + interval + "/"):
                    raise ValueError(f"Expected a byte range for {url}")
                if len(r.content) != count:
                    raise ValueError(f"Short read for {url}")
                path.write_bytes(r.content)
        return path.read_bytes()

    with tifffile.TiffFile(io.BytesIO(read("head", 0, 16384))) as tif:
        page = tif.pages[0]
        width = page.tilewidth
        pixels = SIZE * (20 // step)
        if width != page.tilelength or width % pixels:
            raise ValueError(f"Unexpected GeoTIFF block layout for {url}")
        col, left = divmod((WEST - 399960) // step, width)
        row, top = divmod((5500020 - NORTH) // step, width)
        index = row * ((page.imagewidth + width - 1) // width) + col
        block = read(str(index), page.dataoffsets[index], page.databytecounts[index])
        values = page.decode(block, index)[0].squeeze()[top:top + pixels, left:left + pixels]
    if band == "scl":
        return values
    meta = asset["raster:bands"][0]
    if meta["scale"] != 0.0001:
        raise ValueError(f"Unexpected reflectance scale for {url}")
    offset = 0 if scene["properties"]["earthsearch:boa_offset_applied"] else meta["offset"] * 10000
    values = values.astype("float32") + offset
    if step == 10:
        parts = values.reshape(SIZE, 2, SIZE, 2)
        return np.where(parts.min((1, 3)) > 0, parts.mean((1, 3)), 0)
    return values


def recompute(scenes, cache, offline):
    # UTM 10N, 5 x 5 one-kilometre cells. No farm outlines or field locations.
    indices = [(slice(y, y + 50), slice(x, x + 50))
               for y in range(20, 270, 50) for x in range(100, 350, 50)]
    sites = [[] for _ in indices]
    for scene in scenes:
        land = np.isin(window(scene, "scl", cache, offline), (4, 5))
        bands = None
        for site, cells in zip(sites, indices):
            clear = land[cells].copy()
            ratios = [None] * 3
            if clear.any():
                if bands is None:
                    bands = [window(scene, b, cache, offline) for b in BANDS]
                red, nir, b11, b12 = [b[cells] for b in bands]
                clear &= np.minimum.reduce([red, nir, b11, b12]) > 0
                if clear.mean() >= 0.6:
                    ratios = [
                        int(np.round(10000 * np.median((a[clear] - b[clear]) / (a[clear] + b[clear]))))
                        for a, b in [(nir, red), (nir, b12), (b11, b12)]
                    ]
            site.append([int(clear.sum()), *ratios])
    return {"ids": [s["id"] for s in scenes], "grid": sites}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, help="Directory for the five catalogues and compressed TIFF blocks")
    parser.add_argument("--offline", action="store_true", help="Use an existing cache without making requests")
    parser.add_argument("--output", type=Path, help="Write a new candidate file, refusing to overwrite existing files")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    result = recompute(list(monthly_scenes(args.cache, args.offline)), args.cache, args.offline)
    if args.output:
        with args.output.open("x") as stream:
            json.dump(result, stream, separators=(",", ":"))
            stream.write("\n")
    if result != json.loads(FIXTURE.read_bytes()):
        raise SystemExit("Catalogue selection or grid measurements changed. Review the candidate before updating.")
    print(f'Matched {len(result["grid"])} grid squares across {len(result["ids"])} months.')
