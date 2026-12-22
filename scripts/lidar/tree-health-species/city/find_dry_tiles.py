"""Rank the forested City tiles by how dry their canopy looks to Sentinel-2 (NDMI, shortwave infrared).

    python find_dry_tiles.py SPECIES_MAP.tif [--summer 2020] [--dry 0.35]

SPECIES_MAP is the federal 30 m leading-species map (CA_Forest_Tree_Species_2022.tif, Open Government Licence -
Canada, https://opendata.nfis.org); it only decides which tiles are forest. The 0.35 cut-off was picked on 31
Prince George field plots, so treat the ranking as "look here first".
"""

import argparse
import json
import os

os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4")
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.windows import from_bounds

from common import WORK, bounds, get_json

STAC = "https://earth-search.aws.element84.com/v1/search"
BANDS = ("nir08", "swir16", "red", "nir", "scl")

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("species_map")
    p.add_argument("--summer", type=int, default=2020)
    p.add_argument("--dry", type=float, default=0.35)
    a = p.parse_args()
    tiles = [str(f["attributes"]["IndexNumber"]) for f in json.load(open(WORK / "index.json"))]
    boxes = np.array([bounds(t) for t in tiles])
    b = (*boxes[:, :2].min(0), *boxes[:, 2:].max(0))
    scenes = get_json(
        STAC,
        {
            "collections": ["sentinel-2-l2a"],
            "limit": 20,
            "query": {"eo:cloud_cover": {"lt": 15}},
            "intersects": {"type": "Point", "coordinates": [-122.8, 53.9]},
            "datetime": f"{a.summer}-07-01T00:00:00Z/{a.summer}-08-31T23:59:59Z",
        },
    )["features"]
    scene = min(scenes, key=lambda f: f["properties"]["eo:cloud_cover"])
    print("scene", scene["id"])

    def read(band):
        with rasterio.open(scene["assets"][band]["href"]) as s:
            assert s.crs.to_epsg() == 32610, "scene is not in UTM zone 10"  # EPSG:26910 to within 2 m
            w = from_bounds(*b, s.transform).round_offsets().round_lengths()
            shape = (int((b[3] - b[1]) / 20), int((b[2] - b[0]) / 20))
            return s.read(1, window=w, boundless=True, out_shape=shape).astype(float)

    with ThreadPoolExecutor(5) as pool:
        r = dict(zip(BANDS, pool.map(read, BANDS)))
    props = scene["properties"]
    if not props.get("earthsearch:boa_offset_applied") and float(props.get("s2:processing_baseline", "0")) >= 4:
        r = {k: v - (1000 if k != "scl" else 0) for k, v in r.items()}
    ndmi = (r["nir08"] - r["swir16"]) / (r["nir08"] + r["swir16"])
    ndvi = (r["nir"] - r["red"]) / (r["nir"] + r["red"])

    out = []
    with rasterio.open(a.species_map) as s:
        to_map = Transformer.from_crs(26910, s.crs, always_xy=True)
        for t, (x0, y0, x1, y1) in zip(tiles, boxes):
            x, y = np.meshgrid(np.arange(x0 + 15, x1, 30), np.arange(y0 + 15, y1, 30))
            u, v = to_map.transform(x.ravel(), y.ravel())
            c, q = ~s.transform * (u, v)
            w = ((int(q.min()) - 1, int(q.max()) + 2), (int(c.min()) - 1, int(c.max()) + 2))
            kind = s.read(1, window=w)[q.astype(int) - w[0][0], c.astype(int) - w[1][0]]
            box = (
                slice(int((b[3] - y1) / 20), int((b[3] - y0) / 20)),
                slice(int((x0 - b[0]) / 20), int((x1 - b[0]) / 20)),
            )
            scl = r["scl"][box]
            green = (scl == 4) & (ndvi[box] > 0.6)
            if (kind > 0).mean() < 0.9 or np.isin(scl, (3, 8, 9, 10)).mean() > 0.02 or green.mean() < 0.93:
                continue  # not forest, cloudy, or partly cleared
            m = ndmi[box][green]
            out.append(dict(tile=t, ndmi=float(np.median(m)), dry=float((m < a.dry).mean())))
    out.sort(key=lambda q: -q["dry"])
    json.dump(out, open(WORK / "forest_tiles.json", "w"))
    print(len(out), "forest tiles; driest and wettest:")
    for q in out[:12] + out[-6:]:
        print(f"{q['tile']}  {q['dry']:.0%} of canopy under {a.dry}, median NDMI {q['ndmi']:.2f}")
