import rasterio, numpy as np, sys
from rasterio.vrt import WarpedVRT
from rasterio.enums import Resampling
from rasterio.transform import from_origin
E0, E1, N0, N1, step = 485000, 545000, 5950000, 6005000, float(sys.argv[2])
W, H = int((E1 - E0) / step), int((N1 - N0) / step)
out = np.full((H, W), np.nan, np.float32)
for la in (53, 54):
    for lo in (123, 124):
        n = f'Copernicus_DSM_COG_10_N{la}_00_W{lo}_00_DEM'
        with rasterio.open(f'/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif') as src, WarpedVRT(src, crs='EPSG:32610', transform=from_origin(E0, N1, step, step), width=W, height=H, resampling=Resampling.bilinear, src_nodata=None, nodata=np.nan) as v:
            a = v.read(1).astype(np.float32); a[a == 0] = np.nan
            out = np.where(np.isnan(out), a, out)
gy, gx = np.gradient(out, step)
np.savez(sys.argv[1], dem=out, slope=np.degrees(np.arctan(np.hypot(gx, gy))), aspect=np.degrees(np.arctan2(-gx, gy)) % 360)
print(np.nanmin(out), np.nanmax(out), np.isnan(out).sum())
