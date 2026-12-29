"""`rs_tile`'s raw bare earth and CHM as FAIB's two-band GeoTIFF, on the grid and CRS of a reference raster.

    python rs_to_tif.py <rs_tile out dir> <reference.tif or EPSG code> <bem_chm.tif>
"""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin

src, ref, dst = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
info = json.loads((src / "rs_tile.json").read_text())
g = info["grid"]
w, h = g["width"], g["height"]
bem = np.fromfile(src / "bem.f32", dtype="<f4").reshape(h, w)
chm = np.fromfile(src / "chm.f32", dtype="<f4").reshape(h, w)
if ref.endswith(".tif"):
    with rasterio.open(ref) as r:
        crs = r.crs
else:
    crs = ref
with rasterio.open(dst, "w", driver="GTiff", width=w, height=h, count=2, dtype="float32", crs=crs,
                   transform=from_origin(g["x0"], g["y1"], g["res"], g["res"]), nodata=np.nan, compress="deflate",
                   predictor=3, tiled=True) as d:
    d.write(bem, 1)
    d.write(chm, 2)
    d.descriptions = ("BEM", "CHM")
print(dst)
