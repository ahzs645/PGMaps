"""Pictures of a whole area from the 8 m previews `mosaic.py` writes, in the colours of the
"LiDAR canopy compared" page (its canopy ramp, magenta where a cell has no value) and PGMaps' block
sheet classes (slope, canopy). Needs numpy, rasterio and Pillow; nothing else is read.

    python3 area_pictures.py PREVIEWS OUT

Writes OUT/area_{dem,slope_class,chm,chm_class}.jpg and OUT/area_images.json (the pictures' bounds in
the tiles' CRS, their size, and the DEM range the tint spans).
"""
import json
import sys

import numpy as np
import rasterio
from PIL import Image

P = sys.argv[1]  # folder with preview_*_8m.tif
OUT = sys.argv[2]
STOPS = [(0, (239, 233, 216)), (.06, (220, 228, 170)), (.2, (150, 196, 108)), (.42, (66, 145, 80)), (.68, (29, 94, 69)), (1, (10, 40, 46))]
NOVAL = (209, 37, 143)
CLEAR = (244, 244, 240)
SLOPE = [None, "#ffff73", "#a3ff73", "#73dfff", "#df73ff", "#ffaa00", "#ff7f7f", "#e81515", "#000000"]
CHMC = [None, "#ff7f7f", "#4ce600", "#267300", "#beffe8", "#00a9e6", "#e8beff", "#a900e6", "#000000"]


def read(name):
    with rasterio.open(f"{P}/preview_{name}_8m.tif") as s:
        a = s.read(1)
        nd = s.nodata
        b = s.bounds
    return a, nd, [b.left, b.bottom, b.right, b.top]


def ramp(t):
    t = np.clip(t, 0, 1)
    xs = [s[0] for s in STOPS]
    return np.stack([np.interp(t, xs, [s[1][k] for s in STOPS]) for k in range(3)], -1)


def hillshade(dem, res=8.0, az=315, alt=45):
    z = np.nan_to_num(dem, nan=np.nanmean(dem))
    p = np.pad(z, 1, mode="edge")
    dzdx = ((p[:-2, 2:] + 2 * p[1:-1, 2:] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[1:-1, :-2] + p[2:, :-2])) / (8 * res)
    dzdy = ((p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) - (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:])) / (8 * res)
    slope = np.arctan(np.hypot(dzdx, dzdy))
    aspect = np.arctan2(dzdy, -dzdx)
    zen, azr = np.radians(90 - alt), np.radians(360 - az + 90)
    hs = np.cos(zen) * np.cos(slope) + np.sin(zen) * np.sin(slope) * np.cos(azr - aspect)
    return np.clip(hs, 0, 1)


def hexrgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def save(rgb, valid, name, q=84):
    img = np.where(valid[..., None], rgb, 255).clip(0, 255).astype(np.uint8)
    Image.fromarray(img).save(f"{OUT}/area_{name}.jpg", quality=q, optimize=True, progressive=True)


dem, _, bounds = read("dem")
valid = np.isfinite(dem)
hs = hillshade(dem)
lo, hi = np.nanpercentile(dem, 1), np.nanpercentile(dem, 99)
tint = ramp((dem - lo) / (hi - lo) * 0.55)  # pale end of the canopy ramp for low to mid ground
dem_rgb = tint * (0.45 + 0.55 * hs)[..., None]
save(dem_rgb, valid, "dem")

chm, _, _ = read("chm")
cv = np.isfinite(chm)
chm_rgb = ramp(np.nan_to_num(chm, nan=0) / 40)
chm_rgb[~cv & valid] = NOVAL
save(chm_rgb, valid, "chm")

for name, pal in (("slope_class", SLOPE), ("chm_class", CHMC)):
    c, nd, _ = read(name)
    lut = np.array([[255, 255, 255]] + [hexrgb(h) if h else list(CLEAR) for h in pal], float)
    rgb = lut[np.clip(c, 0, 9)]
    if name == "slope_class":
        # the block sheet draws the classes at 216/255 over a hillshade; flat ground under 20 % stays clear
        shade = (0.55 + 0.45 * hs)[..., None]
        base = np.array(CLEAR, float) * shade
        a = np.where((c >= 2)[..., None], 216 / 255, 0)
        rgb = rgb * a + base * (1 - a)
    save(rgb, valid & (c > 0), name)

json.dump({"bounds": bounds, "w": int(dem.shape[1]), "h": int(dem.shape[0]),
           "dem_lo": round(float(lo), 1), "dem_hi": round(float(hi), 1)}, open(f"{OUT}/area_images.json", "w"))
print(dem.shape, bounds)
