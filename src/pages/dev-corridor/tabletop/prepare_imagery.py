"""Prepare optional 10 m Sentinel-2 true-colour comparisons after prepare.py.

Run python3 prepare_imagery.py PRIVATE_CACHE with GDAL, Pillow and NumPy.
Items were selected via the Earth Search sentinel-2-l2a collection.
Contains modified Copernicus Sentinel data 2019, 2024 and 2025.
"""

import json
from pathlib import Path
import sys

import numpy as np
from osgeo import gdal
from PIL import Image

GRIDS = Path(__file__).resolve().parents[4] / "vendor/bcdatamapper/datascrapers/corridor/output/tabletop/grids"
COGS = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/"
SCENES = {
    "gibraltar": ["S2B_10UED_20190809_1_L2A", "S2A_10UED_20240807_0_L2A"],
    "highland": ["S2B_10UFA_20190806_1_L2A", "S2B_10UFA_20250824_0_L2A"],
    "fording": ["S2A_11UPR_20190805_1_L2A", "S2C_11UPR_20250823_0_L2A"],
    "milligan": ["S2A_10UDG_20190810_1_L2A", "S2C_10UDG_20250828_0_L2A"],
    "willow": ["S2B_10UEG_20190723_0_L2A", "S2C_10UEG_20250825_0_L2A"],
}


def crop(grid, scene, band, cache):
    """Reproject the scene onto the same half-cell margins as the plate UVs."""
    tile, date = scene.split("_")[1:3]
    url = (COGS + f"{tile[:2]}/{tile[2]}/{tile[3:]}/{date[:4]}/{int(date[4:6])}/{scene}/"
           + ("TCI.tif" if band == "visual" else "SCL.tif"))
    step = grid["step"]
    w, h = grid["columns"] * step, grid["rows"] * step
    west, north = grid["west"] - step / 2, grid["north"] + step / 2
    px = 10 if band == "visual" else 20
    width, height = round(w / px), round(h / px)
    path = cache / f"{scene}-{grid['site']}-{band}-{grid['epsg']}-{west}-{north}-{w}-{h}.npy"
    if not path.exists():
        ds = gdal.Open("/vsicurl/" + url)
        if ds.GetGeoTransform()[1] != px or ds.GetSpatialRef().GetAuthorityCode(None) != "326" + tile[:2]:
            raise ValueError(f"Unexpected source projection or cell size in {scene}")
        out = gdal.Warp("", ds, format="MEM", dstSRS=f"EPSG:{grid['epsg']}",
                        outputBounds=[west, north-h, west+w, north], width=width, height=height,
                        resampleAlg="bilinear" if px == 10 else "near", dstNodata=0)
        np.save(path, out.ReadAsArray())
    data = np.load(path)
    expected = (3, height, width) if band == "visual" else (height, width)
    if data.shape != expected or data.dtype != np.uint8:
        raise ValueError(f"Unexpected {band} raster for {scene}")
    return data


def build(cache):
    for site, ids in SCENES.items():
        grid = json.loads((GRIDS / (site + ".json")).read_text())
        for scene in ids:
            scl = crop(grid, scene, "scl", cache)
            obscured = np.mean((scl == 3) | (scl >= 8))  # cloud shadow, cloud, cirrus or snow
            if np.min(scl) < 2 or obscured > .01:
                raise ValueError(f"Check coverage of {scene}")
            rgb = crop(grid, scene, "visual", cache)
            if np.any((rgb == 0).all(axis=0)):
                raise ValueError(f"Missing data in {scene}")
            image = Image.fromarray(np.moveaxis(rgb, 0, -1))
            image.save(GRIDS / f"photo-{scene}.jpg", quality=92, optimize=True)
            print(site, scene, image.size, f"{obscured:.3%} potentially obscured")
    (Path(__file__).with_name("grids") / "scenes.json").write_text(json.dumps(SCENES, indent=2) + "\n")


if __name__ == "__main__":
    gdal.UseExceptions()
    settings = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="45",
                    GDAL_HTTP_MULTIRANGE="SERIAL", CPL_VSIL_CURL_USE_HEAD="NO",
                    CPL_VSIL_CURL_CHUNK_SIZE="65536", GDAL_HTTP_MAX_RETRY="1")
    for key, value in settings.items():
        gdal.SetConfigOption(key, value)
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    build(folder)
