"""Join native soil inventory polygons and hydrologic groups at the original anchors."""

import json
from pathlib import Path
from time import perf_counter

import numpy as np
import pandas as pd
import rasterio as rio
import shapely as sh
from pyproj import Transformer

from context4 import jobs, records
from prepare import t

URL = "https://data.naturalcapitalalliance.stanford.edu/download/global/HYSOGs250m/HYSOGs250m_Soil_Groups_reclassified.tif"


def groups(xs, ys):
    cache = Path("inputs/hsg.npz")
    if not cache.exists():
        with (
            rio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=3),
            rio.open("/vsicurl/" + URL) as src,
        ):
            assert src.crs.to_epsg() == 4326 and src.count == 1
            rows, cols = rio.transform.rowcol(src.transform, xs, ys)
            u, v = cols.min(), rows.min()
            window = rio.windows.Window(u, v, cols.max() - u + 1, rows.max() - v + 1)
            assert window.width * window.height < 4000000
            arr = src.read(1, window=window, masked=True).filled(255)
            np.savez_compressed(
                cache, data=arr, west=u, north=v, transform=tuple(src.transform)[:6]
            )
    with np.load(cache) as saved:
        rows, cols = rio.transform.rowcol(rio.Affine(*saved["transform"]), xs, ys)
        return saved["data"][rows - saved["north"], cols - saved["west"]]


if __name__ == "__main__":
    start = perf_counter()
    df = pd.DataFrame(
        [
            {
                "key": key,
                "site": i,
                "id": p.get("STREAM_SAMPLE_SITE_ID", p.get("k")),
                "x": p["x"],
                "y": p["y"],
            }
            for key, i, box, pad, rows in jobs()
            for p in rows
        ]
    )
    xs, ys = Transformer.from_crs(3153, 4326, always_xy=True).transform(
        df.x.values, df.y.values
    )
    sites = sh.points(xs, ys)
    data = records("soil")
    polygons = sh.make_valid(sh.from_geojson([json.dumps(f["geometry"]) for f in data]))
    pairs = sh.STRtree(polygons).query(sites, predicate="intersects").T
    # In overlaps use the smallest covering polygon, then a stable identifier.
    props = [f["properties"] for f in data]
    sizes = sh.area(polygons)
    choices = {}
    for j, k in sorted(pairs, key=lambda p: (sizes[p[1]], props[p[1]]["OBJECTID"])):
        choices.setdefault(j, k)
    for attr in ("DRAIN_1", "MDEP_1", "COFRAG_1", "TEXTURE_1"):
        df[attr] = [props[choices[j]][attr] if j in choices else None for j in df.index]
    joined = perf_counter()
    print("polygon_s", joined - start, "covered", len(choices), flush=True)
    df["hsg"] = groups(xs, ys)
    end = perf_counter()
    df.to_csv("soils4.csv", index=False)
    t.save(
        Path("soil-timing.json"), {"polygons": joined - start, "group_s": end - joined}
    )
    for flag, part in df.groupby(df.key.str.contains("-")):
        print(
            flag,
            len(part),
            part.DRAIN_1.notna().sum(),
            part.MDEP_1.notna().sum(),
            part.hsg.value_counts().to_dict(),
            flush=True,
        )
