"""Give rs_tile's ground and height grids their map reference for FAIB or PGMaps.

python rs_to_tif.py <rs_tile out dir> <reference.tif or EPSG code> bem_chm.tif
python rs_to_tif.py <rs_tile out dir> <reference.tif or EPSG code> --split <folder>
"""

import argparse
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "source",
        type=Path,
        help="Directory containing rs_tile.json, bem.f32 and chm.f32",
    )
    parser.add_argument(
        "reference",
        help="CRS of the computed grid, as an EPSG code or reference GeoTIFF",
    )
    output = parser.add_mutually_exclusive_group(required=True)
    output.add_argument(
        "destination", type=Path, nargs="?", help="FAIB two-band GeoTIFF"
    )
    output.add_argument(
        "--split",
        type=Path,
        metavar="FOLDER",
        help="Write bare-earth.tif and canopy-height.tif for PGMaps",
    )
    args = parser.parse_args(argv)
    grid = json.loads((args.source / "rs_tile.json").read_text())["grid"]
    width, height = grid["width"], grid["height"]
    ref = args.reference
    if ref.lower().endswith((".tif", ".tiff")):
        with rasterio.open(ref) as raster:
            crs = raster.crs
        if crs is None:
            parser.error(
                "The reference raster has no CRS. Supply the grid's EPSG code."
            )
    else:
        crs = "EPSG:" + ref if ref.isdigit() else ref

    # Check both files before writing either result. Rust writes north-first rows.
    bands = {}
    for name in ("BEM", "CHM"):
        path = args.source / (name.lower() + ".f32")
        if path.stat().st_size != width * height * 4:
            parser.error(
                f"{path.name} does not match the {width} by {height} grid in rs_tile.json"
            )
        bands[name] = np.memmap(path, dtype="<f4", mode="r", shape=(height, width))

    def write(path, names):
        with rasterio.open(
            path,
            "w",
            driver="GTiff",
            width=width,
            height=height,
            count=len(names),
            dtype="float32",
            crs=crs,
            nodata=np.nan,
            compress="deflate",
            predictor=3,
            tiled=True,
            transform=from_origin(grid["x0"], grid["y1"], grid["res"], grid["res"]),
        ) as raster:
            for number, name in enumerate(names, 1):
                raster.write(bands[name], number)
                raster.set_band_description(number, name)
        print(path)

    if args.split:
        args.split.mkdir(parents=True, exist_ok=True)
        write(args.split / "bare-earth.tif", ("BEM",))
        write(args.split / "canopy-height.tif", ("CHM",))
    else:
        write(args.destination, ("BEM", "CHM"))


if __name__ == "__main__":
    main()
