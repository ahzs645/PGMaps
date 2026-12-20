"""Ecofish GRA Map 1. Compare native D8 to a colour mask of the printed boundary."""

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import rasterio
import shapely as sh
from pypdf import PdfReader
from pyproj import Transformer
from rasterio.features import shapes
from rasterio.merge import merge
from scipy import ndimage as nd

from catalogue import digest, fetch, write_rows
from examples import feature, write_geo

# Of six combinations checked for Map 1 (047, 056 and 057 in 2018 and 2019),
# only these have any supported pixels in the analysis window. Newer values win.
TILES = {
    "bc_092f057_xl1m_utm10_2019.tif": "3486cf929acaacb2313d189ad4a64f974037e54dd5e18f293454bb7d326cb4e9",
    "bc_092f056_xl1m_utm10_2018.tif": "e9081da9b99480fb8964023e2da36ff5caec730d4c89d3f94e38109fed7632fa",
    "bc_092f057_xl1m_utm10_2018.tif": "eeb8fdc5b64cd30022561be7d4392a3b175b724365af23e68ae0ab850771fb88",
}
BOUNDS = (369400, 5484900, 374100, 5489200)
OUTLET = [373360, 5485710]  # approximate from 1 km grid ticks, ~100 m downstream
NEIGHBOURS = np.ones((3, 3), bool)


def largest(mask):
    labels, n = nd.label(mask, NEIGHBOURS)
    if not n:
        raise ValueError("No connected component")
    return labels == np.bincount(labels.ravel())[1:].argmax() + 1


def printed_mask(pdf):
    if digest(pdf) != "1037dcf5460ade6a8a48d55c930f6e214c1731b54b316645ddae50be01f6e65d":
        raise ValueError("Use the 17-page January 2024 memo")
    rgb = np.array(PdfReader(pdf).pages[16].images[0].image, dtype=np.int16)
    if rgb.shape != (2420, 3740, 3):
        raise ValueError("Map 1 changed")
    r, g, b = rgb.transpose(2, 0, 1)
    water = largest((b - r > 80) & (g - r > 60) & (r > 65) & (r < 160) & (b > 210))
    yellow = (r - b > 40) & (r - g > 5) & (g - b > 15) & (r > 160)
    # Exclude legend, locator, borders and unrelated coastline. Close narrow linework gaps.
    yellow[:155] = False
    yellow[1925:] = False
    yellow[:1190, 1950:] = False
    yellow[:, 2225:] = False
    extent = nd.binary_fill_holes(largest(nd.binary_closing(yellow | water, iterations=6)))
    # Pixel centres read at six easting and four northing ticks (NAD83 UTM 10).
    x = np.polyfit(np.arange(370000, 376000, 1000), [441, 950.5, 1460.5, 1969.5, 2479, 2988.5], 1)
    y = np.polyfit(np.arange(5488000, 5484000, -1000), [587, 1097.5, 1606.5, 2116], 1)
    cols = np.rint(np.polyval(x, np.arange(BOUNDS[0], BOUNDS[2]) + 0.5)).astype(int)
    rows = np.rint(np.polyval(y, np.arange(BOUNDS[3], BOUNDS[1], -1) - 0.5)).astype(int)
    # The DEM extends beyond the neatline. No reference polygon exists in the margins.
    if extent[0].any() or extent[-1].any() or extent[:, 0].any() or extent[:, -1].any():
        raise ValueError("Unexpected reference mask on image edge")
    return extent[np.ix_(rows.clip(0, rgb.shape[0] - 1), cols.clip(0, rgb.shape[1] - 1))]


def mosaic(folder, download):
    files = []
    for name, sha in TILES.items():
        file = folder / name
        if download and not file.exists():
            year = name[-8:-4]
            fetch(f"https://nrs.objectstore.gov.bc.ca/gdwuts/092/092f/{year}/dem/{name}", file)
        if digest(file) != sha:
            raise ValueError(f"Unexpected tile revision {name}")
        with rasterio.open(file) as dataset:
            if dataset.crs.to_epsg() != 3157 or dataset.res != (1, 1) or dataset.nodata != -9999:
                raise ValueError("Unexpected grid")
        files.append(file)
    values, affine = merge(files, bounds=BOUNDS, nodata=np.nan, dtype="float32", res=1, method="first")
    return values[0], affine


def run(folder, output, temp, download):
    z, affine = mosaic(folder, download)
    height, width = z.shape
    z.astype("<f4").tofile(temp / "dem.f32")
    grid = {"width": width, "height": height, "origin": affine * (0.5, 0.5), "xy": OUTLET}
    (temp / "grid.json").write_text(json.dumps(grid))
    subprocess.run(["node", "--import", "tsx", str(Path(__file__).with_suffix(".ts")), str(temp)], check=True)
    reference = printed_mask(folder / "GRA.pdf")
    # Hydro-flattened pixels include 33.6499 m. Use the precision printed on p. 3.
    lake = largest(np.abs(z - 33.65) < 0.005)
    rows, selected = [], None
    missing = nd.binary_dilation(np.isnan(z), NEIGHBOURS, border_value=1)
    for snap in json.loads((temp / "snap.json").read_text()):
        radius = snap["radius"]
        basin = np.fromfile(temp / f"basin-{radius}.u8", "u1").reshape(z.shape).astype(bool)
        overlap = int((basin & lake).sum())
        area = (int(basin.sum()) - overlap) / 1e6
        iou = (basin & reference).sum() / (basin | reference).sum()
        edge = bool((missing & basin).any())
        rows.append(
            {
                "radius_m": radius,
                "easting": snap["xy"][0],
                "northing": snap["xy"][1],
                "offset_m": round(snap["distance"], 2),
                "gross_m2": snap["area"],
                "lake_inside_m2": overlap,
                "lake_total_m2": int(lake.sum()),
                "touches_edge_or_gap": edge,
                "land_km2": area,
                "report_land_km2": 2.38,
                "map_iou": round(float(iou), 5),
            }
        )
        # Inclusion criterion independent of the reported land area. Retain smaller failures too.
        if selected is None and not edge and overlap == lake.sum():
            selected = basin, snap
    write_rows(output / "graham-sensitivity.csv", rows)
    if selected is None:
        raise ValueError("No complete lake catchment")
    basin, snap = selected
    # Preserve source resolution in the multi-band raster. 255 means missing support.
    stream = np.fromfile(temp / "streams.u8", "u1").reshape(z.shape).astype(bool)
    with rasterio.open(
        output / "graham.tif",
        "w",
        driver="GTiff",
        height=height,
        width=width,
        count=4,
        dtype="uint8",
        crs="EPSG:3157",
        transform=affine,
        nodata=255,
        compress="deflate",
    ) as dst:
        for i, (name, mask) in enumerate(
            [
                ("D8 basin", basin),
                ("Lake", lake),
                ("Map 1 colour mask", reference),
                ("HU 20000 upstream cells in basin", stream & basin & ~lake),
            ],
            1,
        ):
            dst.write(np.where(np.isnan(z), 255, mask).astype("u1"), i)
            dst.set_band_description(i, name)

    to_wgs = Transformer.from_crs(3157, 4326, always_xy=True).transform
    features = []
    for name, mask in [("catchment", basin), ("lake", lake), ("paper", reference)]:
        parts = [sh.geometry.shape(g) for g, _ in shapes(mask.astype("u1"), mask=mask, transform=affine)]
        geometry = sh.union_all([sh.make_valid(g) for g in parts])
        if abs(geometry.area - mask.sum()) > 0.01:
            raise ValueError("Polygonization changed area")
        # One metre simplification for display only. Use grid counts in the CSV.
        features.append(
            feature(
                name,
                sh.transform(geometry.simplify(1), to_wgs, interleaved=False),
                grid_area_m2=int(mask.sum()),
            )
        )
    features.append(feature("outlet", sh.Point(to_wgs(*snap["xy"])), radius_m=snap["radius"]))
    write_geo(
        output / "graham.geojson",
        features,
        "LiDARBC 2018–19, Province of BC. Reference mask estimated from Ecofish Map 1, 2024.",
    )
    print(rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--download", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output) as work:
        run(args.folder, args.output, Path(work), args.download)
