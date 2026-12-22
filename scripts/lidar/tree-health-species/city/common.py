"""Shared by the City scripts: the work folder, the tile index and one-file downloads from the City's public photo and LiDAR folder.

Everything is read from and written to the folder named by TREE_WORK, which must be outside the Git checkout.
"""

import contextlib
import json
import os
import shutil
import subprocess
import time
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
if "TREE_WORK" not in os.environ:
    raise SystemExit("Set TREE_WORK to a work folder outside the Git checkout.")
WORK = Path(os.environ["TREE_WORK"]).resolve()
if WORK.is_relative_to(HERE.parents[3]):
    raise SystemExit("TREE_WORK is inside the Git checkout. Use a folder outside it.")
for sub in ("downloads", "forest", "chips", "models"):
    (WORK / sub).mkdir(parents=True, exist_ok=True)
FOREST, CHIPS = WORK / "forest", WORK / "chips"

SERVICES = "https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services"
SHARE = "https://princegeorgeca-my.sharepoint.com/:f:/g/personal/gisinfo_princegeorge_ca/IgDJSHK12LmORZ-lJ_8mpSpmAcaplko3VwBtLOqfxfKHUHM?e=Iydw81"
FILES = (
    "https://princegeorgeca-my.sharepoint.com/personal/gisinfo_princegeorge_ca/Documents/Public%20Files/OrthoOriginals"
)
PHOTO_YEARS = (2018, 2020, 2023, 2026)
LIDAR_YEARS = (2018, 2023, 2026)
PIXEL = 0.075  # photo pixel, m
TILE = 750  # tile side, m
WINDOW = 300  # forest window in the middle of a tile, m
MARGIN = 8  # extra photo round the forest window, m, so it can be shifted on to the LiDAR
COOKIE = WORK / "city-session.txt"  # a session cookie from the public link: keep it out of Git


def get_json(url, body=None):
    headers = {"Content-Type": "application/json"} if body else {}
    data = json.dumps(body).encode() if body else None
    request = urllib.request.Request(url, data, headers)
    return json.load(urllib.request.urlopen(request, timeout=60))


def bounds(tile):
    """xmin, ymin, xmax, ymax of a 750 m City tile, EPSG:26910."""
    if not hasattr(bounds, "index"):
        rows = json.load(open(WORK / "index.json"))
        bounds.index = {str(f["attributes"]["IndexNumber"]): np.array(f["geometry"]["rings"][0]) for f in rows}
    ring = bounds.index[tile]
    return (*ring.min(0), *ring.max(0))


def window(tile):
    """Left and top edge of the 300 m forest window in the middle of a tile."""
    x0, y0, _, _ = bounds(tile)
    return x0 + (TILE - WINDOW) / 2, y0 + (TILE + WINDOW) / 2


def open_session():
    """Opening the public link gives the cookie its files need. No account or password."""
    subprocess.run(
        ["curl", "-sS", "-m", "60", "-L", "-A", "Mozilla/5.0", "-c", COOKIE, "-b", COOKIE, "-o", os.devnull, SHARE],
        check=True,
    )


def city_url(kind, year, tile):
    if kind == "photo":
        return f"{FILES}/{year}/Ortho/{tile}.zip"
    return f"{FILES}/{year}/LAS/{tile}{'_all_classes' if year == 2023 else ''}.zip"


@contextlib.contextmanager
def city_file(kind, year, tile):
    """Download and unpack one photo ("photo") or point cloud ("lidar"); it is deleted on leaving the block."""
    folder = WORK / "downloads" / f"{kind}{year}_{tile}_{os.getpid()}"
    folder.mkdir()
    archive = folder / "file.zip"
    try:
        for attempt in range(4):
            if attempt or not COOKIE.exists():
                time.sleep(4 * attempt)
                open_session()
            code = subprocess.run(
                [
                    "curl",
                    "-sS",
                    "-m",
                    "300",
                    "-A",
                    "Mozilla/5.0",
                    "-b",
                    COOKIE,
                    "-o",
                    archive,
                    "-w",
                    "%{http_code}",
                    city_url(kind, year, tile),
                ],
                capture_output=True,
                text=True,
            ).stdout
            if code == "200" and zipfile.is_zipfile(archive):
                break
        else:
            raise RuntimeError(f"{kind} {year} {tile}: http {code}")
        with zipfile.ZipFile(archive) as z:  # LZMA zips: Info-ZIP's unzip refuses them, Python reads them
            name = next(n for n in z.namelist() if n.lower().endswith(".tif" if kind == "photo" else ".las"))
            path = z.extract(name, folder)
        archive.unlink()
        yield path
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def ground_heights(i, j, z, ground, shape, smooth):
    """Height of each point above a gridded ground: lowest ground return per cell, gaps filled, smoothed."""
    from scipy.ndimage import distance_transform_edt, gaussian_filter

    g = np.full(shape, np.inf)
    np.minimum.at(g, (i[ground], j[ground]), z[ground])
    nearest = distance_transform_edt(~np.isfinite(g), return_distances=False, return_indices=True)
    return z - gaussian_filter(g[tuple(nearest)], smooth)[i, j]


def shifts():
    """{(tile, year): four quarters of [match, east m, south m, next best]} from align_photos.py."""
    return {(r["t"], r["y"]): r["q"] for r in json.load(open(FOREST / "shifts.json"))}


def quarter(cx, cy):
    """Which quarter of the 600 x 600 cell window a crown centre falls in."""
    return (2 if cy >= 300 else 0) + (1 if cx >= 300 else 0)
