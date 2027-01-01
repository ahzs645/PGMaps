"""`rs_tile`'s products written as FAIB writes its own: the two-band bare earth and CHM GeoTIFF, the
60-band canopy structure metrics GeoTIFF and the treetops shapefile.

    python3 -I products_to_tif.py <rs_tile out dir> <out dir> <name> [--like FAIB_bem_chm.tif [FAIB_csm.tif]]

The file layout (CRS, tiling, compression, predictor, no-data, overviews, band names) is read from
FAIB's own files when `--like` names them, else FAIB's layout as measured on 4 December 2026:
NAD83(CSRS) BC Albers with CGVD2013 heights as a compound CRS, float32, tiled 512 x 512, deflate,
NaN as no-data, overviews at 2 and 4 on the 1 m file. Writes `<name>_bem_chm.tif`,
`<name>_csm.tif` and `<name>_treetops.shp` (fields CHM, BEM and DSM; DSM here is BEM + CHM, which
FAIB's is not quite: its DSM comes from a surface its specification does not name).

The CHM is written to the centimetre, as FAIB's is: every one of its CHM cells sits on the
centimetre (heights from `lasheight -replace_z` on the LAS z lattice), while its bare earth does not.
Rounded, our file is 0.7-0.8 times the size of FAIB's on three tiles instead of 1.3-2.3 times; the bare earth is
written as computed.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin

FAIB_LAYOUT = {"blockxsize": 512, "blockysize": 512, "tiled": True, "compress": "deflate", "nodata": np.nan, "dtype": "float32"}
FAIB_OVERVIEWS = [2, 4]


def faib_crs():
    from pyproj import CRS
    from pyproj.crs import CompoundCRS

    return rasterio.crs.CRS.from_wkt(CompoundCRS("NAD83(CSRS) / BC Albers + CGVD2013(CGG2013) height", [CRS.from_epsg(3153), CRS.from_epsg(6647)]).to_wkt())


def layout_of(path):
    """The profile and overview levels of a FAIB file, as the writer takes them."""
    with rasterio.open(path) as src:
        p = src.profile
        levels = src.overviews(1)
        tags = {k: v for k, v in src.tags().items() if not k.startswith("TIFFTAG_DATETIME")}
    keep = {k: p[k] for k in ("blockxsize", "blockysize", "tiled", "compress", "nodata", "dtype", "interleave", "crs") if k in p}
    if "predictor" in p:
        keep["predictor"] = p["predictor"]
    return keep, levels, tags


def write(path, bands, names, x0, y1, res, layout, levels):
    h, w = bands[0].shape
    profile = {"driver": "GTiff", "width": w, "height": h, "count": len(bands), "transform": from_origin(x0, y1, res, res), **layout}
    with rasterio.open(path, "w", **profile) as d:
        for i, b in enumerate(bands, 1):
            d.write(b.astype(np.float32), i)
        d.descriptions = tuple(names)
        if levels:
            d.build_overviews(levels, Resampling.nearest)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("name")
    ap.add_argument("--like", nargs="*", default=[])
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    info = json.loads((a.src / "rs_tile.json").read_text())
    g = info["grid"]
    w, h = g["width"], g["height"]
    bem = np.fromfile(a.src / "bem.f32", dtype="<f4").reshape(h, w)
    chm = np.round(np.fromfile(a.src / "chm.f32", dtype="<f4").reshape(h, w).astype(np.float64), 2)
    if a.like:
        layout, levels, _ = layout_of(a.like[0])
    else:
        layout, levels = {**FAIB_LAYOUT, "crs": faib_crs()}, FAIB_OVERVIEWS
    write(a.out / f"{a.name}_bem_chm.tif", [bem, chm], ["BEM", "CHM"], g["x0"], g["y1"], g["res"], layout, levels)
    written = [f"{a.name}_bem_chm.tif"]

    m = info.get("metrics")
    if m:
        c = m["cells"]
        bands = np.fromfile(a.src / "csm.f32", dtype="<f4").reshape(60, c["height"], c["width"])
        if len(a.like) > 1:
            clayout, clevels, _ = layout_of(a.like[1])
        else:
            clayout, clevels = {**layout}, []
        write(a.out / f"{a.name}_csm.tif", list(bands), m["bands"], c["x0"], c["y1"], c["res"], clayout, clevels)
        written.append(f"{a.name}_csm.tif")
        tops = np.fromfile(a.src / "treetops.f64", dtype="<f8").reshape(-1, 4)
        import geopandas as gpd

        gdf = gpd.GeoDataFrame(
            {"CHM": tops[:, 2].round(2), "BEM": tops[:, 3].round(2), "DSM": (tops[:, 2] + tops[:, 3]).round(2)},
            geometry=gpd.points_from_xy(tops[:, 0], tops[:, 1]), crs=layout["crs"].to_wkt() if hasattr(layout["crs"], "to_wkt") else layout["crs"],
        )
        gdf.to_file(a.out / f"{a.name}_treetops.shp")
        written.append(f"{a.name}_treetops.shp")
    print(json.dumps({"written": written}))


if __name__ == "__main__":
    main()
