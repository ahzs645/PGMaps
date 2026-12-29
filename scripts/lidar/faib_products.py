"""Write experimental FAIB-style mapsheets without touching production products."""

import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np
import rasterio
import shapefile
from pyproj import CRS
from rasterio.features import geometry_mask, shapes
from rasterio.transform import from_origin
from scipy import ndimage as ndi
import shapely
from shapely.geometry import shape
from shapely.ops import unary_union

from audit_faib import steep_buffer
from crown_grid import METHODS, inventory
from regional_cover import resolve_device, cover_layers
from faib_sources import OUTPUTS, SOUTH, PANEL, POINT, BUFFER, region
from faib_metrics import NAMES, CELL, tree_metrics, grouped


def crowns(bem, chm):
    valid = np.isfinite(chm)
    support = ndi.uniform_filter(valid.astype(float), 3, mode="constant")
    smooth = ndi.uniform_filter(
        np.nan_to_num(chm).astype(float), 3, mode="constant"
    ) / np.maximum(support, 1e-8)
    smooth[~valid] = -np.inf
    # Equal adjacent maxima are unresolved. Use one strict winner or none.
    neighbours = np.ones((3, 3), bool)
    neighbours[1, 1] = False
    peak = (
        (chm >= 4)
        & np.isfinite(bem)
        & (smooth > ndi.maximum_filter(smooth, footprint=neighbours))
    )
    dy, dx = np.gradient(bem)
    steep = steep_buffer(np.degrees(np.arctan(np.hypot(dx, dy))))
    return peak, steep


def transmission(path):
    data = json.loads(path.read_text())
    if data.get("type") != "FeatureCollection" or data.get("numberMatched") != len(
        data["features"]
    ):
        raise ValueError("Incomplete transmission line query")
    if not data["features"]:
        return None
    if not data["crs"]["properties"]["name"].endswith(":3153"):
        raise ValueError("Transmission lines need EPSG:3153")
    return unary_union([shape(f["geometry"]) for f in data["features"]])


def write_grid(path, stack, names, transform):
    if len(stack) != len(names):
        raise ValueError("Band list mismatch")
    # Separate terrain and canopy blocks for independent single-band reads.
    # Retain the original predictor on the 60-band metrics and other products.
    layout = (
        dict(
            tiled=True,
            blockxsize=256,
            blockysize=256,
            interleave="band",
            predictor=1,
            zlevel=6,
        )
        if tuple(names) == ("BEM", "CHM")
        else dict(predictor=3)
    )
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        crs="EPSG:3153",
        transform=transform,
        dtype="float32",
        height=stack.shape[1],
        width=stack.shape[2],
        count=len(names),
        compress="deflate",
        nodata=np.nan,
        **layout,
    ) as ds:
        ds.write(stack)
        ds.descriptions = tuple(names)
        ds.update_tags(
            status="PGMaps experimental",
            height_datum="CGVD2013",
            source_grid="NAD83(CSRS) BC Albers",
        )
        if len(names) == 60:
            ds.update_tags(gap_rule="fraction below 1.37 m", max_return_m=90)


def write_trees(path, x, y, h, ground):
    with shapefile.Writer(str(path), shapeType=shapefile.POINT) as out:
        for field in ("CHM", "BEM", "DSM"):
            out.field(field, "N", size=16, decimal=3)
        for a, b, c, g in zip(x, y, h, ground):
            out.point(a, b)
            out.record(c, g, c + g)
    path.with_suffix(".prj").write_text(CRS.from_epsg(3153).to_wkt("WKT1_ESRI"))
    path.with_suffix(".cpg").write_text("UTF-8")


def crop(stack, resolution, left, top, polygon):
    west, south, east, north = polygon.bounds
    low = np.floor([(west - left) / resolution, (top - north) / resolution]).astype(int)
    high = np.ceil([(east - left) / resolution, (top - south) / resolution]).astype(int)
    x, y = low
    result = stack[:, y : high[1], x : high[0]].copy()
    transform = from_origin(
        left + x * resolution, top - y * resolution, resolution, resolution
    )
    mask = geometry_mask([polygon], result.shape[1:], transform, invert=True)
    result[:, ~mask] = np.nan
    return result, transform


def ground_only(stage, i, j):
    """Class 2 observations without another retained class in the same cell."""
    seen = np.zeros((2, PANEL, PANEL), dtype=bool)
    for src in stage.glob(f"*/{i}_{j}.bin"):
        p = np.memmap(src, dtype=POINT, mode="r")
        x = p["x"] // 1000 - i * PANEL
        y = (j + 1) * PANEL - 1 - p["y"] // 1000
        seen[(p["cls"] != 2).astype("u1"), y, x] = True
    return seen[0] & ~seen[1]


def archive_zeros(stack):
    # Only observed cells without a qualifying return get zeros. Treetop
    # bands stay missing where there is no treetop.
    below = (stack[17] > 0) & np.isnan(stack[18]) & (stack[26] == 1)
    for section in (slice(18, 25), slice(27, 44), slice(56, 60)):
        stack[section, below] = 0


def terrain_review(dest, bem, steep, left, top, polygon, observed_ground):
    """Slope and three hillshades computed before clipping to sheet centres."""
    down, east = np.gradient(bem)
    slope = np.degrees(np.arctan(np.hypot(down, east)))
    norm = np.sqrt(2 * (1 + down**2 + east**2))
    # 45 degree light elevation. Image rows increase to the south.
    layers = [slope]
    names = ["slope_deg"]
    for azimuth in (45, 225, 315):
        a = np.deg2rad(azimuth)
        light = (1 + down * np.cos(a) - east * np.sin(a)) / norm
        layers.append(100 * np.clip(light, 0, 1))
        names.append(f"hillshade_{azimuth}")
    layers.append(np.where(np.isfinite(bem), observed_ground, np.nan))
    names.append("ground_only")
    data, transform = crop(np.stack(layers), 1, left, top, polygon)
    # 255 denotes missing support. Rounding is for visual QA only.
    with rasterio.open(
        dest / "terrain_review.tif",
        "w",
        driver="GTiff",
        crs="EPSG:3153",
        width=data.shape[2],
        height=data.shape[1],
        transform=transform,
        count=len(data),
        dtype="uint8",
        photometric="minisblack",
        nodata=255,
        compress="deflate",
    ) as ds:
        ds.write(np.nan_to_num(np.rint(data), nan=255).astype("u1"))
        ds.descriptions = tuple(names)
    flag, _ = crop(steep[None].astype("f4"), 1, left, top, polygon)
    mask = flag[0] == 1
    path = dest / "steep_review.shp"
    with shapefile.Writer(str(path), shapeType=shapefile.POLYGON) as out:
        out.field("area_m2", "N", size=12)
        for geom, _ in shapes(mask.astype("u1"), mask=mask, transform=transform):
            poly = shape(geom)
            out.shape(shapely.orient_polygons(poly, exterior_cw=True))
            out.record(round(poly.area))
    path.with_suffix(".prj").write_text(CRS.from_epsg(3153).to_wkt("WKT1_ESRI"))


def assemble(
    key,
    work,
    info,
    lines,
    output,
    strict_nodata=False,
    device="cpu",
    inventory_mode="none",
):
    polygon = shape(info[key]["geometry"])
    west, south, east, north = polygon.bounds
    x0, y0 = np.floor([(west - BUFFER) / PANEL, (south - BUFFER) / PANEL]).astype(int)
    x1, y1 = np.ceil([(east + BUFFER) / PANEL, (north + BUFFER) / PANEL]).astype(int)
    left, top = int(x0 * PANEL), int(y1 * PANEL)
    height, width = int((y1 - y0) * PANEL), int((x1 - x0) * PANEL)
    surfaces = np.full((2, height, width), np.nan, dtype="f4")
    observed_ground = np.zeros((height, width), dtype=bool)
    stack = np.full((60, height // CELL, width // CELL), np.nan, dtype="f4")
    alternatives = np.full((4, *stack.shape[1:]), np.nan, dtype="f4")
    for src in sorted((work / "terrain").glob("*/*.npz")):
        i, j = map(int, src.stem.split("_"))
        if not (x0 <= i < x1 and y0 <= j < y1):
            continue
        col, row = (i - x0) * PANEL, (y1 - 1 - j) * PANEL
        with np.load(src) as grid:
            surfaces[:, row : row + PANEL, col : col + PANEL] = np.stack(
                [grid["bem"], grid["chm"]]
            )
            observed_ground[row : row + PANEL, col : col + PANEL] = (
                grid["ground_only"]
                if "ground_only" in grid
                else ground_only(work / "stage", i, j)
            )
        r, c = row // CELL, col // CELL
        size = PANEL // CELL
        with np.load(work / "metrics" / src.name) as metrics:
            stack[:, r : r + size, c : c + size] = metrics["stack"]
            alternatives[:, r : r + size, c : c + size] = metrics["alternatives"]
    np.round(surfaces, 2, out=surfaces)
    bem, chm = surfaces
    if not strict_nodata:
        chm[observed_ground & np.isfinite(bem)] = 0
        archive_zeros(stack)
    peak, steep = crowns(bem, chm)
    row, col = np.where(peak)
    x, y = left + col + 0.5, top - row - 0.5
    near = (
        np.zeros(len(row), dtype=bool)
        if lines is None
        else shapely.dwithin(shapely.points(x, y), lines, 20)
    )
    inside = shapely.contains_xy(polygon, x, y)
    keep = ~(steep[row, col] | near)
    tree_height = chm[row, col]
    # Compute metrics before clipping. Cells crossing a sheet line use tops
    # from both neighbouring sheets, with only one output cell owner.
    cell_ids = (row[keep] // CELL) * stack.shape[2] + col[keep] // CELL
    selected = tree_height[keep]
    for index, ids in grouped(cell_ids):
        a, b = divmod(index, stack.shape[2])
        stack[44:56, a, b] = tree_metrics(selected[ids])
    dest = output / key
    dest.mkdir()
    terrain_review(dest, bem, steep, left, top, polygon, observed_ground)
    chosen = inside & keep
    write_trees(
        dest / "treetops.shp",
        x[chosen],
        y[chosen],
        tree_height[chosen],
        bem[row[chosen], col[chosen]],
    )
    for name, values, res, names in [
        ("bem_chm", surfaces, 1, ["BEM", "CHM"]),
        ("csm", stack, CELL, NAMES),
        (
            "cover",
            cover_layers(chm, device),
            1,
            ["cover_above_2m_pct", "cover_above_5m_pct"],
        ),
        (
            "cutoff_check",
            alternatives,
            CELL,
            [
                "first_above_130cm",
                "all_above_130cm",
                "first_below_130cm",
                "all_below_130cm",
            ],
        ),
    ]:
        clipped, t = crop(values, res, left, top, polygon)
        write_grid(dest / (name + ".tif"), clipped, names, t)
    methods = (
        METHODS
        if inventory_mode == "all"
        else [] if inventory_mode == "none" else [inventory_mode]
    )
    counts = {
        name: inventory(name, chm, row[keep], col[keep], left, top, polygon, dest, crop)
        for name in methods
    }
    # Report the footprint for which full buffer context is present.
    available = unary_union([shape(obj["geometry"]) for obj in info.values()])
    return dict(
        sheet=key,
        strict_nodata=strict_nodata,
        cover_device=device,
        candidates=int(chosen.sum()),
        inventory=counts,
        steep_removed=int((inside & steep[row, col]).sum()),
        transmission_exposed=int((inside & near).sum()),
        max_height_m=float(
            np.nanmax(
                chm[
                    geometry_mask(
                        [polygon], chm.shape, from_origin(left, top, 1, 1), invert=True
                    )
                ]
            )
        ),
        full_context_area_percent=round(
            100 * polygon.intersection(available.buffer(-BUFFER)).area / polygon.area, 3
        ),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument(
        "--lines",
        type=Path,
        required=True,
        help="Directory of projected GeoBC line queries",
    )
    parser.add_argument(
        "--strict-nodata",
        action="store_true",
        help="Initial comparison with ground-only CHM and sub-cutoff statistics left missing",
    )
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto")
    parser.add_argument(
        "--inventory", choices=["none", "all", *METHODS], default="none"
    )
    args = parser.parse_args()
    device = resolve_device(args.device)
    start = perf_counter()
    info = {
        k: json.loads((args.work / "stage" / k / "source.json").read_text())
        for k in region(args.work / "stage")
    }
    for folder in ("terrain", "metrics"):
        summary = json.loads((args.work / folder / "completed.json").read_text())
        if summary["panels"] != len(list((args.work / folder).rglob("*.npz"))):
            raise ValueError("Missing panels")
    args.output.mkdir(parents=True, exist_ok=False)
    results = []
    for key in ([SOUTH] if SOUTH in info else OUTPUTS):
        lines = transmission(
            args.lines
            / (
                "lines-south.json"
                if key == SOUTH
                else "lines-1207.json" if key.startswith("093G") else "lines-1210.json"
            )
        )
        result = assemble(
            key,
            args.work,
            info,
            lines,
            args.output,
            args.strict_nodata,
            device,
            args.inventory,
        )
        print(json.dumps(result), flush=True)
        results.append(result)
    (args.output / "summary.json").write_text(
        json.dumps(
            dict(seconds=round(perf_counter() - start, 2), sheets=results), indent=2
        )
    )
