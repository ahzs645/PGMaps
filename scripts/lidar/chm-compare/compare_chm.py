"""Compare canopy height models on one LidarBC tile, on a Colab VM.

Reads the lidR CHMs written by `chm_lidr.R`, puts every other canopy height source the same tile has
on the LiDAR's own 1 m grid (nearest, never blended), and measures each against the LiDAR at the
scale the source is made for. Run by `run_on_colab.sh`; nothing here runs on a person's computer.

    python compare_chm.py <lidr_out_dir> <site.json> <out_dir>

`site.json`: {"id", "label", "laz_url", "year", "faib_zip" (optional)}.

Sources (each read by byte range, the way PGMaps' own readers do):
  - FAIB provincial CHM (`bem_chm`, band 2), 1 m BC Albers, from the FAIB product ZIP when the tile
    is `faib_complete` in the Provincial Lidar Forest Information Product Index
  - Meta CHM v2 (Source Cooperative copy), zoom-10 quadkey COGs, uint8 m, about 0.7 m
  - Meta CHM v1, zoom-9 quadkey COGs on AWS, float, about 1 m
  - ETH Global Canopy Height 2020 (Lang et al.), Esri Living Atlas LERC tiles, level 13
  - SCANFI v2 forest height (NRCan), 30 m, the years either side of the flight
  - ECHOSAT (Pauls et al. 2026), 10 m, the band of the flight year (2018–2024), one BigTIFF per
    Sentinel-2 grid zone on echosat.uni-muenster.de, centimetres
  - UMD/GLAD forest height 2020 (Potapov et al. 2022), 30 m, 10° tiles, metres, 0 where not forest
  - NTEMS Forest Canopy Height 2022 (NRCan; Matasci et al. 2018), 30 m, the 95th percentile of first
    returns, read from NFIS's 10 GB ZIP: downloaded to the VM once and kept in `NTEMS_CACHE`

Measures (`summary.json`):
  - methods: each lidR CHM against `p2r_1m` (the FAIB method), with its empty share and pit share
  - sources: each source against the LiDAR at 1 m (only sources finer than 2 m), and at 10, 20 and
    30 m blocks against the LiDAR block's max, 95th percentile and mean, by LiDAR height class, and
    canopy cover (share of cells >= 2 m and >= 5 m) per 30 m block.
"""

from __future__ import annotations

import io
import json
import math
import sys
import time
import zipfile
from pathlib import Path

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import reproject, transform_bounds
from scipy import ndimage

HEIGHT_CLASSES = [(0, 2), (2, 5), (5, 15), (15, 25), (25, 80)]
BLOCKS_M = [10, 20, 30]
META_V2 = "https://data.source.coop/tge-labs/meta-chm-v2/chm/{quadkey}.tif"
META_V1 = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{quadkey}.tif"
ETH = "https://tiledimageservices.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/10m_Tree_Canopy_Height/ImageServer"
SCANFI = "https://ftp.maps.canada.ca/pub/nrcan_rncan/Forests_Foret/SCANFI/v2/SCANFI_att_height_{year}_v2_20260119.tif"
ECHOSAT = "https://echosat.uni-muenster.de/ECHOSAT_T{zone:02d}{band}.tif"
ECHOSAT_YEARS = (2018, 2024)  # band 1 is 2018
GLAD_2020 = "https://gladxfer.umd.edu/users/Potapov/GLCLUC2020/Forest_height_2020/2020_{lat}_{lon}.tif"
NTEMS_ZIP = "https://opendata.nfis.org/downloads/forest_change/CA_canopy_height_2022.zip"
NTEMS_TIF = "CA_canopy_height_2022.tif"
NTEMS_CACHE = Path("/content/chm/cache")
SCANFI_YEARS = [1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025]
GDAL_ENV = dict(
    GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
    CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
    GDAL_HTTP_MULTIRANGE="YES",
    GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES",
    VSI_CACHE="TRUE",
)


# ---------------------------------------------------------------- grids


class Grid:
    def __init__(self, path: Path):
        with rasterio.open(path) as src:
            self.crs, self.transform, self.width, self.height = src.crs, src.transform, src.width, src.height
            self.lidar = src.read(1, masked=True).filled(np.nan).astype("float32")
        north, east, south, west = (rasterio.transform.array_bounds(self.height, self.width, self.transform)[i]
                                    for i in (3, 2, 1, 0))
        self.lonlat = transform_bounds(self.crs, "EPSG:4326", west, south, east, north)

    def warp_dataset(self, src, band=1, nodata=None) -> np.ndarray:
        """A dataset's cells on this grid, nearest."""
        with WarpedVRT(src, crs=self.crs, transform=self.transform, width=self.width, height=self.height,
                       resampling=Resampling.nearest, src_nodata=nodata if nodata is not None else src.nodata,
                       nodata=np.nan, dtype="float32") as vrt:
            return vrt.read(band).astype("float32")

    def warp_array(self, data, transform, crs, nodata=None) -> np.ndarray:
        out = np.full((self.height, self.width), np.nan, "float32")
        reproject(data.astype("float32"), out, src_transform=transform, src_crs=crs, src_nodata=nodata,
                  dst_transform=self.transform, dst_crs=self.crs, dst_nodata=np.nan, resampling=Resampling.nearest)
        return out


def merge(parts: list[np.ndarray]) -> np.ndarray:
    out = parts[0].copy()
    for p in parts[1:]:
        fill = np.isnan(out)
        out[fill] = p[fill]
    return out


# ---------------------------------------------------------------- sources


def quadkey(x: int, y: int, z: int) -> str:
    return "".join(str(((x >> i) & 1) | (((y >> i) & 1) << 1)) for i in range(z - 1, -1, -1))


def mercator_tile(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 2**z
    x = int((lon + 180) / 360 * n)
    s = math.sin(math.radians(lat))
    y = int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n)
    return x, y


def quadkeys(lonlat, z):
    w, s, e, n = lonlat
    x0, y0 = mercator_tile(w, n, z)
    x1, y1 = mercator_tile(e, s, z)
    return [quadkey(x, y, z) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]


def read_quadkey_cogs(grid: Grid, template: str, z: int, nodata=None) -> np.ndarray:
    parts = []
    for key in quadkeys(grid.lonlat, z):
        with rasterio.Env(**GDAL_ENV), rasterio.open("/vsicurl/" + template.format(quadkey=key)) as src:
            parts.append(grid.warp_dataset(src, nodata=nodata))
    return merge(parts)


def read_eth(grid: Grid) -> np.ndarray:
    """ETH 2020 at level 13 (1/12000°): 256 px LERC tiles on a lon/lat grid from 180° W, 84° N."""
    import lerc

    cell = 1 / 12000
    w, s, e, n = grid.lonlat
    c0, c1 = int((w + 180) / cell) // 256, int((e + 180) / cell) // 256
    r0, r1 = int((84 - n) / cell) // 256, int((84 - s) / cell) // 256
    mosaic = np.full(((r1 - r0 + 1) * 256, (c1 - c0 + 1) * 256), np.nan, "float32")
    for r in range(r0, r1 + 1):
        for c in range(c0, c1 + 1):
            res = requests.get(f"{ETH}/tile/13/{r}/{c}", timeout=60)
            if res.status_code == 404:
                continue
            res.raise_for_status()
            err, data, valid = lerc.decode(res.content)[:3]
            if err:
                raise RuntimeError(f"LERC decode failed on tile {r}/{c}: {err}")
            tile = np.asarray(data, "float32").reshape(256, 256)
            if valid is not None:
                tile[np.asarray(valid).reshape(256, 256) == 0] = np.nan
            mosaic[(r - r0) * 256:(r - r0 + 1) * 256, (c - c0) * 256:(c - c0 + 1) * 256] = tile
    transform = from_origin(-180 + c0 * 256 * cell, 84 - r0 * 256 * cell, cell, cell)
    return grid.warp_array(mosaic, transform, "EPSG:4326", nodata=np.nan)


def corners(lonlat):
    w, s, e, n = lonlat
    return [(w, s), (w, n), (e, s), (e, n)]


def read_echosat(grid: Grid, year: int, notes: list) -> np.ndarray:
    """The flight year's band from every Sentinel-2 grid zone the tile touches, in metres."""
    band = min(max(year, ECHOSAT_YEARS[0]), ECHOSAT_YEARS[1]) - ECHOSAT_YEARS[0] + 1
    letters = "CDEFGHJKLMNPQRSTUVWX"
    cells = sorted({(int((lon + 180) // 6) + 1, letters[int((lat + 80) // 8)]) for lon, lat in corners(grid.lonlat)})
    parts = []
    for zone, letter in cells:
        url = ECHOSAT.format(zone=zone, band=letter)
        with rasterio.Env(**GDAL_ENV), rasterio.open("/vsicurl/" + url) as src:
            scale = src.scales[band - 1]
            notes.append(f"echosat: {url.rsplit('/', 1)[1]} band {band} ({ECHOSAT_YEARS[0] + band - 1}), "
                         f"{src.dtypes[band - 1]}, nodata {src.nodata}, scale {scale}, {src.crs}, "
                         f"cell {src.res[0]:.6g} x {src.res[1]:.6g}")
            data = grid.warp_dataset(src, band=band)
        # The files store centimetres with no scale in the header; a stated scale is used as given.
        parts.append(data * (scale if scale not in (None, 1) else 0.01))
    return merge(parts)


def read_glad_2020(grid: Grid, notes: list) -> np.ndarray:
    """GLAD's 2020 forest height, 10° tiles named by their north-west corner."""
    tiles = set()
    for lon, lat in corners(grid.lonlat):
        top, left = math.ceil(lat / 10) * 10, math.floor(lon / 10) * 10
        tiles.add((f"{abs(top):02d}{'N' if top >= 0 else 'S'}", f"{abs(left):03d}{'E' if left >= 0 else 'W'}"))
    parts = []
    for lat, lon in sorted(tiles):
        url = GLAD_2020.format(lat=lat, lon=lon)
        with rasterio.Env(**GDAL_ENV), rasterio.open("/vsicurl/" + url) as src:
            notes.append(f"glad_2020: {url.rsplit('/', 1)[1]}, {src.dtypes[0]}, nodata {src.nodata}")
            data = grid.warp_dataset(src)
        codes = np.isfinite(data) & (data > 100)
        if codes.any():  # GLAD's height maps keep codes above 100 for water and no data
            notes.append(f"glad_2020: {int(codes.sum())} cells held codes above 100, left missing: "
                         f"{sorted(set(np.unique(data[codes]).astype(int).tolist()))[:10]}")
            data[codes] = np.nan
        parts.append(data)
    return merge(parts)


def ntems_tif() -> Path:
    """NTEMS 2022's GeoTIFF, unpacked once on the VM from NFIS's ZIP (deflated, so no range reads)."""
    tif = NTEMS_CACHE / NTEMS_TIF
    if tif.exists():
        return tif
    NTEMS_CACHE.mkdir(parents=True, exist_ok=True)
    zpath = NTEMS_CACHE / "ntems.zip"
    import shutil
    import subprocess

    subprocess.run(["curl", "-fsS", "--retry", "5", "-C", "-", "-o", str(zpath), NTEMS_ZIP], check=True)
    with zipfile.ZipFile(zpath) as z:
        for name in (NTEMS_TIF, NTEMS_TIF + ".aux.xml", NTEMS_TIF.replace(".tif", ".tfw")):
            if name in z.namelist():
                with z.open(name) as src, open(NTEMS_CACHE / (name + ".part"), "wb") as dst:
                    shutil.copyfileobj(src, dst, 1 << 24)
                (NTEMS_CACHE / (name + ".part")).rename(NTEMS_CACHE / name)
    zpath.unlink()
    return tif


def read_ntems_2022(grid: Grid, notes: list) -> np.ndarray:
    with rasterio.open(ntems_tif()) as src:
        notes.append(f"ntems_2022: {src.dtypes[0]}, nodata {src.nodata}, {src.crs.to_string()[:60]}, "
                     f"cell {src.res[0]:.6g}")
        data = grid.warp_dataset(src)
    data[data < 0] = np.nan
    return data


def read_faib(grid: Grid, url: str, work: Path) -> tuple[np.ndarray, np.ndarray]:
    zpath = work / "faib.zip"
    if not zpath.exists():
        with requests.get(url, stream=True, timeout=600) as res:
            res.raise_for_status()
            with open(zpath, "wb") as f:
                for chunk in res.iter_content(1 << 20):
                    f.write(chunk)
    with zipfile.ZipFile(zpath) as z:
        name = next(n for n in z.namelist() if "_bem_chm_" in n)
        z.extract(name, work)
    with rasterio.open(work / name) as src:
        return grid.warp_dataset(src, band=2), grid.warp_dataset(src, band=1)


def scanfi_years(flight_year: int) -> list[int]:
    before = max([y for y in SCANFI_YEARS if y <= flight_year], default=SCANFI_YEARS[0])
    after = min([y for y in SCANFI_YEARS if y >= flight_year], default=SCANFI_YEARS[-1])
    return sorted({before, after})


# ---------------------------------------------------------------- measures


def stats(product: np.ndarray, lidar: np.ndarray) -> dict:
    ok = np.isfinite(product) & np.isfinite(lidar)
    a, b = product[ok].astype("float64"), lidar[ok].astype("float64")
    if a.size < 10:
        return {"n": int(a.size)}
    d = a - b
    out = {
        "n": int(a.size),
        "bias_m": round(float(d.mean()), 3),
        "median_m": round(float(np.median(d)), 3),
        "mae_m": round(float(np.abs(d).mean()), 3),
        "rmse_m": round(float(np.sqrt((d**2).mean())), 3),
        "r": round(float(np.corrcoef(a, b)[0, 1]), 4) if a.std() > 0 and b.std() > 0 else None,
    }
    if a.std() > 0:
        slope, intercept = np.polyfit(a, b, 1)  # lidar ≈ intercept + slope × product
        out["lidar_from_product"] = {"intercept": round(float(intercept), 3), "slope": round(float(slope), 4)}
    out["by_lidar_class"] = {}
    for lo, hi in HEIGHT_CLASSES:
        m = (b >= lo) & (b < hi)
        if m.sum() >= 10:
            out["by_lidar_class"][f"{lo}-{hi}"] = {
                "n": int(m.sum()), "bias_m": round(float(d[m].mean()), 3),
                "rmse_m": round(float(np.sqrt((d[m] ** 2).mean())), 3)}
    return out


def blocks(a: np.ndarray, size: int, how: str) -> np.ndarray:
    h, w = (a.shape[0] // size) * size, (a.shape[1] // size) * size
    v = a[:h, :w].reshape(h // size, size, w // size, size).transpose(0, 2, 1, 3).reshape(h // size, w // size, -1)
    full = np.isfinite(v).mean(axis=2) >= 0.9  # a block counts when 90 % of its cells hold data
    with np.errstate(all="ignore"):
        if how == "max":
            r = np.nanmax(v, axis=2)
        elif how == "p95":
            r = np.nanpercentile(v, 95, axis=2)
        elif how == "mean":
            r = np.nanmean(v, axis=2)
        elif how.startswith("cover"):
            t = float(how[5:])
            r = np.nanmean(np.where(np.isfinite(v), v >= t, np.nan), axis=2)
    r[~full] = np.nan
    return r.astype("float32")


def pit_share(chm: np.ndarray) -> float:
    canopy = np.isfinite(chm) & (chm > 5)
    med = ndimage.median_filter(np.nan_to_num(chm, nan=0), size=3)
    return round(float((canopy & (chm < med - 2)).sum() / max(canopy.sum(), 1)), 4)


def to_1m(path: Path, grid: Grid) -> np.ndarray:
    """A 0.5 m (or 20 m) lidR CHM on the 1 m grid: max over the finer cells, nearest for coarser."""
    with rasterio.open(path) as src:
        if abs(src.res[0] - 0.5) < 1e-6:
            dst = np.full((grid.height, grid.width), np.nan, "float32")
            reproject(src.read(1, masked=True).filled(np.nan).astype("float32"), dst,
                      src_transform=src.transform, src_crs=src.crs, src_nodata=np.nan,
                      dst_transform=grid.transform, dst_crs=grid.crs, dst_nodata=np.nan, resampling=Resampling.max)
            return dst
        return grid.warp_dataset(src)


def write_cog(path: Path, data: np.ndarray, grid: Grid, transform=None):
    profile = dict(driver="COG", dtype="float32", count=1, crs=grid.crs, transform=transform or grid.transform,
                   width=data.shape[1], height=data.shape[0], nodata=np.nan, compress="DEFLATE", predictor=3,
                   overview_resampling="nearest")
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(data.astype("float32"), 1)


# ---------------------------------------------------------------- main


def main(lidr_dir: Path, site_path: Path, out: Path):
    site = json.loads(site_path.read_text())
    out.mkdir(parents=True, exist_ok=True)
    (out / "layers").mkdir(exist_ok=True)
    grid = Grid(lidr_dir / "p2r_1m.tif")
    lidar = grid.lidar
    lidr = json.loads((lidr_dir / "lidr.json").read_text())
    started = time.time()
    summary = {
        "speed": json.loads((lidr_dir / "speed.json").read_text()) if (lidr_dir / "speed.json").exists() else {},
        "site": site, "grid": {"crs": grid.crs.to_string(), "cell_m": 1, "width": grid.width, "height": grid.height,
                               "lonlat": [round(v, 6) for v in grid.lonlat]},
        "lidr": lidr, "methods": {}, "sources": {}, "unread": {}, "notes": [],
    }

    # LiDAR methods against p2r_1m (FAIB's method)
    for path in sorted(lidr_dir.glob("*.tif")):
        name = path.stem
        if name in ("dtm_1m",):
            continue
        with rasterio.open(path) as src:
            native = src.read(1, masked=True).filled(np.nan).astype("float32")
            res = src.res[0]
        entry = {"cell_m": res, "empty_share": round(float(np.isnan(native).mean()), 4),
                 "mean_m": round(float(np.nanmean(native)), 3), "pit_share": pit_share(native) if res < 2 else None,
                 "seconds": lidr.get("timings_s", {}).get(name)}
        if name != "p2r_1m" and res < 2:
            entry["vs_p2r_1m"] = stats(to_1m(path, grid), lidar)
        summary["methods"][name] = entry
        with rasterio.open(path) as src:
            write_cog(out / "layers" / f"lidar_{name}.tif", native, grid, transform=src.transform)

    # Other sources on the 1 m grid
    readers = {
        "meta_chm_v2": lambda: read_quadkey_cogs(grid, META_V2, 10),
        "meta_chm_v1": lambda: read_quadkey_cogs(grid, META_V1, 9),
        "eth_2020": lambda: read_eth(grid),
        f"echosat_{min(max(int(site['year']), ECHOSAT_YEARS[0]), ECHOSAT_YEARS[1])}":
            lambda: read_echosat(grid, int(site["year"]), summary["notes"]),
        "glad_2020": lambda: read_glad_2020(grid, summary["notes"]),
        "ntems_2022": lambda: read_ntems_2022(grid, summary["notes"]),
    }
    def scanfi(year):
        with rasterio.Env(**GDAL_ENV), rasterio.open("/vsicurl/" + SCANFI.format(year=year)) as src:
            data = grid.warp_dataset(src)
        data[data < 0] = np.nan
        return data

    for y in scanfi_years(int(site["year"])):
        readers[f"scanfi_{y}"] = lambda y=y: scanfi(y)
    if site.get("faib_zip"):
        def faib():
            chm, bem = read_faib(grid, site["faib_zip"], out)
            with rasterio.open(lidr_dir / "dtm_1m.tif") as src:
                dtm = grid.warp_dataset(src)
            summary["faib_bem_vs_lidr_dtm"] = stats(bem, dtm)
            return chm
        readers["faib_chm"] = faib

    cell = {"faib_chm": 1, "meta_chm_v2": 0.7, "meta_chm_v1": 1, "eth_2020": 10}
    cell.update({name: 10 for name in readers if name.startswith("echosat_")})
    for name, read in readers.items():
        t0 = time.time()
        try:
            data = read()
        except Exception as error:  # a source that cannot be read is named, never counted as zero
            summary["unread"][name] = f"{type(error).__name__}: {error}"[:400]
            continue
        size = cell.get(name, 30)
        entry = {"cell_m": size, "seconds": round(time.time() - t0, 1),
                 "covered_share": round(float(np.isfinite(data).mean()), 4)}
        if size < 2:
            entry["at_1m"] = stats(data, lidar)
        for b in BLOCKS_M:
            if b < size:
                continue
            prod = blocks(data, b, "mean")
            entry[f"at_{b}m"] = {how: stats(prod, blocks(lidar, b, how)) for how in ("max", "p95", "mean")}
            entry[f"cover_{b}m"] = {
                f">={t}m": stats(blocks(data, b, f"cover{t}"), blocks(lidar, b, f"cover{t}")) for t in (2, 5)}
        summary["sources"][name] = entry
        np.save(out / f"{name}.npy", data)  # for the quicklook; not published

    summary["speed"]["compare_s"] = round(time.time() - started, 1)
    (out / "summary.json").write_text(json.dumps(summary, indent=1))
    quicklook(out, lidar, summary)


def quicklook(out: Path, lidar: np.ndarray, summary: dict):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    panels = [("LiDAR p2r 1 m (FAIB method)", lidar)]
    for name in summary["sources"]:
        panels.append((name, np.load(out / f"{name}.npy")))
    cols = 3
    rows = math.ceil(len(panels) / cols)
    fig, axes = plt.subplots(rows, cols, figsize=(5 * cols, 5 * rows), squeeze=False)
    for ax in axes.flat:
        ax.axis("off")
    for ax, (title, data) in zip(axes.flat, panels):
        im = ax.imshow(data, vmin=0, vmax=40, cmap="viridis", interpolation="nearest")
        ax.set_title(title, fontsize=10)
    fig.colorbar(im, ax=axes, shrink=0.6, label="Canopy height (m)")
    fig.savefig(out / "quicklook.png", dpi=90, bbox_inches="tight")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
