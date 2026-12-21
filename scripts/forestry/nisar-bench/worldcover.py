"""Warp WorldCover (COG, range reads) onto the 20 m UTM 10N box grid."""
import rasterio, numpy as np, sys
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_origin
E0, E1, N0, N1, step = 485000, 545000, 5950000, 6005000, float(sys.argv[2])
W, H = int((E1 - E0) / step), int((N1 - N0) / step)
out = np.zeros((H, W), np.uint8)
for t in ['N51W126', 'N51W123', 'N54W126', 'N54W123']:
    url = f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{t}_Map.tif'
    with rasterio.open(url) as src, WarpedVRT(src, crs='EPSG:32610', transform=from_origin(E0, N1, step, step), width=W, height=H, resampling=Resampling.mode) as v:
        a = v.read(1); out = np.where(out == 0, a, out)
np.save(sys.argv[1], out)
print({int(k): int(c) for k, c in zip(*np.unique(out, return_counts=True))})
