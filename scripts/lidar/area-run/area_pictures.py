"""Pictures of a whole area from the 8 m previews `mosaic.py` writes, in the colours of the
"LiDAR canopy compared" page (its canopy ramp, magenta where a cell has no value) and PGMaps' block
sheet classes (slope, canopy). Needs numpy, rasterio and Pillow; nothing else is read.

    python3 area_pictures.py PREVIEWS OUT

Writes OUT/area_{dem,slope_class,chm,chm_class}.jpg and OUT/area_images.json (the pictures' bounds in
the tiles' CRS, their size, and the DEM range the tint spans). Where PREVIEWS also holds the median
tile's 1 m crops (`preview_tile_*_1m.tif`, `preview_tile.json`), it draws
OUT/tile_{chm_cont,chm,bem,slope}.jpg and puts that tile's figures in area_images.json's `sample`.
"""
import json
import os
import sys

import numpy as np
import rasterio
from PIL import Image

P = sys.argv[1]  # folder with preview_*_8m.tif
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)
STOPS = [(0, (239, 233, 216)), (.06, (220, 228, 170)), (.2, (150, 196, 108)), (.42, (66, 145, 80)), (.68, (29, 94, 69)), (1, (10, 40, 46))]
NOVAL = (209, 37, 143)
CLEAR = (244, 244, 240)
SLOPE = [None, "#ffff73", "#a3ff73", "#73dfff", "#df73ff", "#ffaa00", "#ff7f7f", "#e81515", "#000000"]
SLOPE_BREAKS = [20, 30, 35, 40, 50, 60, 85, 95]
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


def tile_pictures():
    """The median tile at 1 m, cut from the mosaic, so its slope reads the neighbouring tiles."""
    meta = json.load(open(f"{P}/preview_tile.json"))

    def one(name):
        with rasterio.open(f"{P}/preview_tile_{name}_1m.tif") as s:
            a = s.read(1).astype(float)
            if s.nodata is not None:
                a[a == s.nodata] = np.nan
            return a, s.bounds

    chm, b = one("chm")
    bem, _ = one("dem")
    slope, _ = one("slope")
    hs = np.nan_to_num(one("hillshade")[0], nan=180) / 255
    have = np.isfinite(bem)
    base = (0.25 + 0.75 * hs)[..., None] * np.array([236, 236, 232])

    def classed(v, classes, alpha):
        img = base.copy()
        for lo_, hi_, c in classes:
            m = (v > lo_) & (v <= hi_)
            img[m] = (1 - alpha) * img[m] + alpha * np.array(hexrgb(c))
        return img

    def put(rgb, name):
        img = np.where(have[..., None], rgb, 255).clip(0, 255).astype(np.uint8)
        Image.fromarray(img).save(f"{OUT}/tile_{name}.jpg", quality=86, optimize=True)

    canopy = [(5 * i, 5 * i + 5, CHMC[i]) for i in range(1, 8)] + [(40, 999, CHMC[8])]
    slopes = list(zip(SLOPE_BREAKS[:-1], SLOPE_BREAKS[1:], SLOPE[1:]))
    put(classed(chm, canopy, 0.85), "chm")
    s2 = classed(slope, slopes, 216 / 255)
    s2[slope > SLOPE_BREAKS[-1]] = 0
    put(s2, "slope")
    lo_, hi_ = np.nanpercentile(bem, [1, 99])
    t = np.clip((bem - lo_) / (hi_ - lo_), 0, 1)[..., None]
    put(((1 - t) * np.array([92, 140, 96]) + t * np.array([214, 196, 150])) * (0.35 + 0.75 * hs)[..., None], "bem")
    cc = ramp(np.nan_to_num(chm, nan=0) / 40) * (0.55 + 0.45 * hs)[..., None]
    cc[~np.isfinite(chm) & have] = NOVAL
    put(cc, "chm_cont")

    valid = np.isfinite(chm)

    def shares(v, classes, under):
        n = max(int(valid.sum()), 1)
        rows = [{"label": f"< {under}", "pct": round(float(((v <= under) & valid).sum() / n * 100), 1)}]
        for lo2, hi2, c in classes:
            rows.append({"label": f"{lo2} – {hi2}" if hi2 < 900 else f"{lo2} +", "color": c,
                         "pct": round(float(((v > lo2) & (v <= hi2) & valid).sum() / n * 100), 1)})
        return rows

    return {"tile": meta["tile"], "returns": meta.get("returns"), "w": int(chm.shape[1]), "h": int(chm.shape[0]),
            "bounds": [b.left, b.bottom, b.right, b.top],
            "chm": shares(chm, canopy, 5), "slope": shares(slope, slopes + [(SLOPE_BREAKS[-1], 1e9, SLOPE[-1])], 20),
            "chm_p95": round(float(np.nanpercentile(chm, 95)), 1), "chm_max": round(float(np.nanmax(chm)), 1),
            "cover2": round(float((chm[valid] >= 2).mean() * 100), 1),
            "bem_min": round(float(np.nanmin(bem)), 1), "bem_max": round(float(np.nanmax(bem)), 1),
            "slope_median": round(float(np.nanmedian(slope)), 1)}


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

info = {"bounds": bounds, "w": int(dem.shape[1]), "h": int(dem.shape[0]),
        "dem_lo": round(float(lo), 1), "dem_hi": round(float(hi), 1)}
if os.path.exists(f"{P}/preview_tile.json"):
    info["sample"] = tile_pictures()
json.dump(info, open(f"{OUT}/area_images.json", "w"))
print(dem.shape, bounds, "and the median tile" if "sample" in info else "")
