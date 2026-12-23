"""Joins an area's per-tile rasters into whole-area mosaics, on a Colab VM with the area's Drive folder mounted.

    python mosaic.py SRC OUT NAME AREA.geojson

SRC holds the per-tile `<tile>_bem_1m.tif` and `<tile>_chm_1m.tif` that `area_job.py` wrote. Writes to OUT:

- `<NAME>_dem_1m.tif`: the bare earth, tile by tile on the tiles' own 1 m grid (no resampling).
- `<NAME>_chm_1m.tif`: the canopy height model, likewise.
- `<NAME>_hillshade_1m.tif`: the DEM shaded from the north-west, 45° up (PGMaps' block sheet preset).
- `<NAME>_slope_class_1m.tif`: Horn's slope of the joined DEM in percent, so tile edges read their
  neighbours, classed as PGMaps' block sheet: 1 < 20 %, 2 20–30, 3 30–35, 4 35–40, 5 40–50, 6 50–60,
  7 60–85, 8 85–95, 9 95 + (0 no data), with the sheet's colours in the file's colour table.
- `<NAME>_chm_class_1m.tif`: the CHM in the block sheet's 5 m canopy classes, 1 < 5 m … 9 40 m +.
- `.qml` styles for QGIS beside the DEM and CHM, and `<NAME>_mosaic.json` with each class's share of
  the area inside AREA.geojson (polygons in the tiles' CRS) and the DEM's range there.
- `preview_*_8m.tif` for drawing pictures of the whole area (DEM mean, CHM highest, class modes), and
  `preview_tile_*_1m.tif` with `preview_tile.json`: the median tile's own window of each product.
  `run_mosaic_on_colab.py` brings these home and deletes them from OUT.

All tiles must share one CRS (LidarBC's UTM zone); an area across two zones is joined zone by zone.

Each tile's cells are copied as they are. Where two tiles overlap, the DEM keeps the first tile's cell
and the CHM the higher of the two (the highest return of both tiles), and `<NAME>_mosaic.json`
reports how far the two disagreed. Gaps between tiles' ground models no wider than 40 m are filled in the DEM (GDAL's inverse-distance fill, no smoothing) before slope and
hillshade, so a seam is never classed as flat; the CHM keeps its gaps as no data. A cell outside every
tile is no data.
"""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage
from osgeo import gdal, osr

gdal.UseExceptions()
W = Path("/content/mosaic")  # working folder; `area_products_job.py` imports the helpers below with its own

COG = ["-of", "COG", "-co", "COMPRESS=DEFLATE", "-co", "BLOCKSIZE=512", "-co", "BIGTIFF=YES", "-co", "NUM_THREADS=ALL_CPUS"]
SLOPE_BREAKS = [20, 30, 35, 40, 50, 60, 85, 95]
SLOPE_COLOURS = [None, "#ffff73", "#a3ff73", "#73dfff", "#df73ff", "#ffaa00", "#ff7f7f", "#e81515", "#000000"]
SLOPE_LABELS = ["< 20", "20 – 30", "30 – 35", "35 – 40", "40 – 50", "50 – 60", "60 – 85", "85 – 95", "95 +"]
CHM_BREAKS = [5, 10, 15, 20, 25, 30, 35, 40]
CHM_COLOURS = [None, "#ff7f7f", "#4ce600", "#267300", "#beffe8", "#00a9e6", "#e8beff", "#a900e6", "#000000"]
CHM_LABELS = ["< 5", "5 – 10", "10 – 15", "15 – 20", "20 – 25", "25 – 30", "30 – 35", "35 – 40", "40 +"]
# The canopy ramp of the "LiDAR canopy compared" page, 0 to 40 m.
CHM_STOPS = [(0, (239, 233, 216)), (.06, (220, 228, 170)), (.2, (150, 196, 108)), (.42, (66, 145, 80)), (.68, (29, 94, 69)), (1, (10, 40, 46))]


SEAM_MAX_HALF_WIDTH_M = 20


def crs_label(srs):
    """Report the mosaic's actual projected CRS and any recorded vertical datum."""
    authority = srs.GetAuthorityName("PROJCS")
    code = srs.GetAuthorityCode("PROJCS")
    horizontal = f"{authority}:{code}" if authority and code else srs.GetAttrValue("PROJCS")
    if not horizontal:
        return srs.GetName()
    vertical = srs.GetAttrValue("VERT_CS")
    return f"{horizontal} + {vertical}" if vertical else horizontal


def union_grid(files):
    """The 1 m grid holding every tile: each tile is already on whole metres, so no cell moves."""
    xs0, ys0, xs1, ys1 = [], [], [], []
    crs = crs_tile = None
    for f in files:
        ds = gdal.Open(str(f))
        gt = ds.GetGeoTransform()
        assert gt[1] == 1 and gt[5] == -1 and gt[0] == int(gt[0]) and gt[3] == int(gt[3]), f
        xs0.append(gt[0])
        ys1.append(gt[3])
        xs1.append(gt[0] + ds.RasterXSize)
        ys0.append(gt[3] - ds.RasterYSize)
        proj = ds.GetProjection()
        here = osr.SpatialReference(wkt=proj)
        if crs is None:
            crs, crs_tile = here, f.name
        elif not crs.IsSame(here):
            sys.exit(f"{f.name} is not in the same CRS as {crs_tile}: split the area by UTM zone and join each part")
    x0, y1 = min(xs0), max(ys1)
    return {"x0": x0, "y1": y1, "w": int(max(xs1) - x0), "h": int(y1 - min(ys0)), "proj": proj}


def merge(files, grid, keep="first"):
    """Every tile's own cells into one array: a cell takes the first tile with a value there, and a tile's
    empty cells never hide its neighbour's. Reports where two tiles both have a value and how far apart."""
    out = np.full((grid["h"], grid["w"]), np.nan, np.float32)
    both, diffs = 0, []
    for f in files:
        ds = gdal.Open(str(f))
        gt = ds.GetGeoTransform()
        a = ds.GetRasterBand(1).ReadAsArray().astype(np.float32)
        c, r = int(gt[0] - grid["x0"]), int(grid["y1"] - gt[3])
        sub = out[r:r + a.shape[0], c:c + a.shape[1]]
        have, new = np.isfinite(sub), np.isfinite(a)
        o = have & new
        if o.any():
            both += int(o.sum())
            diffs.append(np.abs(sub[o] - a[o]))
        sub[~have & new] = a[~have & new]
        if keep == "max" and o.any():  # the highest return in a cell is the highest of both tiles' returns
            sub[o] = np.maximum(sub[o], a[o])
    d = np.concatenate(diffs) if diffs else np.zeros(0, np.float32)
    rep = {"tiles": len(files), "overlap_cells": both,
           "overlap_abs_diff_m": {"median": round(float(np.median(d)), 3) if d.size else None,
                                  "p95": round(float(np.percentile(d, 95)), 3) if d.size else None,
                                  "max": round(float(d.max()), 3) if d.size else None},
           "no_value_inside_coverage_ha": None}
    return out, rep


def fill_seams(a, hull, half_width):
    """Fills, in place, the gaps inside the coverage no wider than 2 x half_width m (seams between two
    tiles' ground models), from the values round them. Larger holes and the outer edge stay empty."""
    gaps = ~np.isfinite(a) & hull
    if not gaps.any():
        return gaps
    lab, n = ndimage.label(gaps)
    depth = ndimage.distance_transform_edt(gaps)
    deepest = ndimage.maximum(depth, lab, index=np.arange(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = np.asarray(deepest) <= half_width
    seams = keep[lab]
    mem = gdal.GetDriverByName("MEM").Create("", a.shape[1], a.shape[0], 1, gdal.GDT_Float32)
    b = mem.GetRasterBand(1)
    b.SetNoDataValue(float("nan"))
    b.WriteArray(a)
    gdal.FillNodata(b, None, maxSearchDist=half_width * 2, smoothingIterations=0)
    f = b.ReadAsArray()
    a[seams] = f[seams]
    return seams & np.isfinite(a)


def write_gtiff(a, grid, dest):
    ds = gdal.GetDriverByName("GTiff").Create(str(dest), grid["w"], grid["h"], 1, gdal.GDT_Float32,
                                              ["COMPRESS=DEFLATE", "PREDICTOR=3", "TILED=YES", "BIGTIFF=YES", "NUM_THREADS=ALL_CPUS"])
    ds.SetGeoTransform((grid["x0"], 1, 0, grid["y1"], 0, -1))
    ds.SetProjection(grid["proj"])
    b = ds.GetRasterBand(1)
    b.SetNoDataValue(float("nan"))
    b.WriteArray(np.round(a, 2))
    ds = None


def write_cog(a, grid, dest, resampling):
    tmp = W / (dest.stem + "_tmp.tif")
    write_gtiff(a, grid, tmp)
    run("gdal_translate", tmp, dest, *COG, "-co", "PREDICTOR=YES", "-co", f"RESAMPLING={resampling}")
    tmp.unlink()


def run(*cmd, makes=None):
    if makes is not None and Path(makes).exists():
        print("have", Path(makes).name, flush=True)
        return
    print("+", " ".join(map(str, cmd))[:200], flush=True)
    subprocess.run([str(c) for c in cmd], check=True)


def hexrgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def classify(src: Path, dest: Path, breaks, colours, labels):
    """Class k + 1 for values in (breaks[k-1], breaks[k]], as the block sheet: a value on a break is in the class below."""
    if dest.exists():
        print("have", dest.name, flush=True)
        return
    ds = gdal.Open(str(src))
    b = ds.GetRasterBand(1)
    nd = b.GetNoDataValue()
    tmp = W / (dest.stem + "_tmp.tif")
    out = gdal.GetDriverByName("GTiff").Create(str(tmp), ds.RasterXSize, ds.RasterYSize, 1, gdal.GDT_Byte,
                                               ["COMPRESS=DEFLATE", "TILED=YES", "BIGTIFF=YES"])
    out.SetGeoTransform(ds.GetGeoTransform())
    out.SetProjection(ds.GetProjection())
    ob = out.GetRasterBand(1)
    ob.SetNoDataValue(0)
    ct = gdal.ColorTable()
    ct.SetColorEntry(0, (0, 0, 0, 0))
    for k, c in enumerate(colours, start=1):
        ct.SetColorEntry(k, (*hexrgb(c), 255) if c else (0, 0, 0, 0))
    ob.SetRasterColorTable(ct)
    ob.SetRasterColorInterpretation(gdal.GCI_PaletteIndex)
    ob.SetCategoryNames(["no data", *labels])
    step = 2048
    for y in range(0, ds.RasterYSize, step):
        h = min(step, ds.RasterYSize - y)
        a = b.ReadAsArray(0, y, ds.RasterXSize, h)
        cls = np.searchsorted(np.asarray(breaks, dtype=np.float32), a, side="left").astype(np.uint8) + 1
        bad = ~np.isfinite(a)
        if nd is not None and np.isfinite(nd):
            bad |= a == nd  # gdaldem writes -9999 where it has no slope
        cls[bad] = 0
        ob.WriteArray(cls, 0, y)
    out = None
    run("gdal_translate", tmp, dest, *COG, "-co", "RESAMPLING=MODE")
    tmp.unlink()


def area_shares(cls_path: Path, mask_path: Path, n: int):
    cd, md = gdal.Open(str(cls_path)), gdal.Open(str(mask_path))  # kept open: a band outlives nothing
    c, m = cd.GetRasterBand(1), md.GetRasterBand(1)
    counts = np.zeros(n + 1, np.int64)
    xs, ys = c.XSize, c.YSize
    for y in range(0, ys, 2048):
        h = min(2048, ys - y)
        a, k = c.ReadAsArray(0, y, xs, h), m.ReadAsArray(0, y, xs, h).astype(bool)
        counts += np.bincount(a[k], minlength=n + 1)[: n + 1]
    return counts


def dem_range(dem_path: Path, mask_path: Path):
    dd, md = gdal.Open(str(dem_path)), gdal.Open(str(mask_path))
    d, m = dd.GetRasterBand(1), md.GetRasterBand(1)
    lo, hi, s, n = np.inf, -np.inf, 0.0, 0
    for y in range(0, d.YSize, 2048):
        h = min(2048, d.YSize - y)
        a = d.ReadAsArray(0, y, d.XSize, h)[m.ReadAsArray(0, y, d.XSize, h).astype(bool)]
        a = a[np.isfinite(a)]
        if a.size:
            lo, hi, s, n = min(lo, a.min()), max(hi, a.max()), s + float(a.sum(dtype=np.float64)), n + a.size
    return {"min_m": round(float(lo), 2), "max_m": round(float(hi), 2), "mean_m": round(s / n, 2)}


def qml_ramp(path: Path, stops, lo, hi, label):
    items = "".join(f'<item value="{lo + t * (hi - lo):.2f}" color="#{r:02x}{g:02x}{b:02x}" alpha="255" label="{lo + t * (hi - lo):.0f}"/>'
                    for t, (r, g, b) in stops)
    path.write_text(f"""<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>
<qgis version="3.34">
 <pipe>
  <rasterrenderer type="singlebandpseudocolor" band="1" opacity="1" classificationMin="{lo}" classificationMax="{hi}">
   <rastershader><colorrampshader colorRampType="INTERPOLATED" classificationMode="1" clip="0" minimumValue="{lo}" maximumValue="{hi}" labelPrecision="0">{items}</colorrampshader></rastershader>
  </rasterrenderer>
 </pipe>
 <!-- {label} -->
</qgis>
""")


def edge_report(tiles) -> dict:
    """Which tiles' ground was made without all their neighbours' borders: the DEM may step at those
    tiles' edges by metres. A tile made before `edges.py` (December 2026) has no record of its neighbours."""
    alone, short = [], {}
    for t in tiles:
        p = SRC / f"{t}.json"
        info = json.loads(p.read_text()) if p.exists() else {}
        if "neighbours" not in info:
            alone.append(t)
        elif info["neighbours_missing"]:
            short[t] = info["neighbours_missing"]
    if alone or short:
        print(f"WARNING {len(alone)} tiles made without their neighbours' ground and {len(short)} missing some: "
              "expect steps in the DEM at their edges; make them again for joined ground", flush=True)
    return {"tiles": len(tiles), "made_without_neighbours": alone, "missing_some_neighbours": short}


def main():
    global SRC, OUT, NAME, AREA
    SRC, OUT, NAME, AREA = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
    W.mkdir(exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    # Local copies: GDAL reads the Drive mount slowly in small pieces.
    local = W / "src"
    local.mkdir(exist_ok=True)
    for kind in ("bem", "chm"):
        for f in sorted(SRC.glob(f"*_{kind}_1m.tif")):
            if not (local / f.name).exists():
                shutil.copyfile(f, local / f.name)
    files = {k: sorted(local.glob(f"*_{k}_1m.tif")) for k in ("bem", "chm")}
    edges = edge_report([f.name.removesuffix("_bem_1m.tif") for f in files["bem"]])
    grid = union_grid(files["bem"] + files["chm"])
    dem, chm = W / f"{NAME}_dem_1m.tif", W / f"{NAME}_chm_1m.tif"
    bem, bem_report = merge(files["bem"], grid)
    hull = ndimage.binary_fill_holes(np.isfinite(bem))
    filled = fill_seams(bem, hull, SEAM_MAX_HALF_WIDTH_M)
    bem_report["seams_filled_ha"] = round(int(filled.sum()) / 1e4, 2)
    write_cog(bem, grid, dem, "AVERAGE")
    chm_arr, chm_report = merge(files["chm"], grid, keep="max")
    chm_report["no_value_inside_coverage_ha"] = round(int((~np.isfinite(chm_arr) & hull).sum()) / 1e4, 2)
    write_cog(chm_arr, grid, chm, "AVERAGE")
    del chm_arr, hull, filled
    print("MERGE " + json.dumps({"dem": bem_report, "chm": chm_report}), flush=True)
    dem_gtiff = W / "dem_filled.tif"
    write_gtiff(bem, grid, dem_gtiff)
    del bem
    hs = W / f"{NAME}_hillshade_1m.tif"
    run("gdaldem", "hillshade", dem_gtiff, W / "hs.tif", "-az", "315", "-alt", "45", "-compute_edges", "-co", "COMPRESS=DEFLATE", "-co", "TILED=YES", "-co", "BIGTIFF=YES")
    run("gdal_translate", W / "hs.tif", hs, *COG, "-co", "RESAMPLING=AVERAGE")
    slope = W / "slope.tif"
    run("gdaldem", "slope", dem_gtiff, slope, "-p", "-compute_edges", "-co", "COMPRESS=DEFLATE", "-co", "TILED=YES", "-co", "BIGTIFF=YES")
    slope_cls, chm_cls = W / f"{NAME}_slope_class_1m.tif", W / f"{NAME}_chm_class_1m.tif"
    classify(slope, slope_cls, SLOPE_BREAKS, SLOPE_COLOURS, SLOPE_LABELS)
    classify(chm, chm_cls, CHM_BREAKS, CHM_COLOURS, CHM_LABELS)

    # The area's mask on the same grid, for the shares.
    ds = gdal.Open(str(dem))
    gt = ds.GetGeoTransform()
    te = [gt[0], gt[3] + gt[5] * ds.RasterYSize, gt[0] + gt[1] * ds.RasterXSize, gt[3]]
    mask = W / "mask.tif"
    run("gdal_rasterize", "-burn", "1", "-ot", "Byte", "-init", "0", "-te", *te, "-tr", "1", "1", "-co", "COMPRESS=DEFLATE", "-co", "TILED=YES", AREA, mask, makes=mask)
    sc, cc = area_shares(slope_cls, mask, 9), area_shares(chm_cls, mask, 9)
    summary = {
        "grid": {"origin": [gt[0], gt[3]], "cell_m": 1, "width": ds.RasterXSize, "height": ds.RasterYSize,
                 "crs": crs_label(ds.GetSpatialRef())},
        "inside_with_data_ha": round(int(sc[1:].sum()) / 1e4, 1),
        "inside_without_data_ha": round(int(sc[0]) / 1e4, 1),
        "dem": dem_range(dem, mask),
        "slope": [{"label": lab, "color": c, "ha": round(int(n) / 1e4, 1)} for lab, c, n in zip(SLOPE_LABELS, SLOPE_COLOURS, sc[1:])],
        "chm": [{"label": lab, "color": c, "ha": round(int(n) / 1e4, 1)} for lab, c, n in zip(CHM_LABELS, CHM_COLOURS, cc[1:])],
        "chm_no_data_ha": round(int(cc[0]) / 1e4, 1),
        "merge": {"dem": bem_report, "chm": chm_report},
        "edges": edges,
        "seam_fill": f"DEM gaps between tiles up to {2 * SEAM_MAX_HALF_WIDTH_M} m wide filled by GDAL's inverse-distance fill; the CHM is not filled",
    }
    (W / f"{NAME}_mosaic.json").write_text(json.dumps(summary, indent=1))
    print("SUMMARY " + json.dumps(summary), flush=True)

    qml_ramp(W / f"{NAME}_chm_1m.qml", CHM_STOPS, 0, 40, "canopy ramp of the LiDAR canopy compared page")
    lo, hi = summary["dem"]["min_m"], summary["dem"]["max_m"]
    qml_ramp(W / f"{NAME}_dem_1m.qml", [(0, (239, 233, 216)), (.35, (196, 206, 160)), (.7, (122, 150, 110)), (1, (38, 66, 52))], lo, hi, "elevation")

    for src, name, r in ((dem, "dem", "average"), (chm, "chm", "max"), (slope_cls, "slope_class", "mode"), (chm_cls, "chm_class", "mode")):
        run("gdalwarp", "-overwrite", "-tr", "8", "8", "-r", r, src, W / f"preview_{name}_8m.tif")

    # The area's median tile by returns, at 1 m, for a close look: its own window of each product.
    tiles = [json.loads(p.read_text()) for p in SRC.glob("*.json") if p.stem not in ("vm", "failed")]
    tiles = sorted((t for t in tiles if "returns" in t), key=lambda t: t["returns"])
    if tiles:
        med = tiles[len(tiles) // 2]
        tds = gdal.Open(str(local / f"{med['tile']}_bem_1m.tif"))
        tgt = tds.GetGeoTransform()
        win = [str(int(tgt[0] - gt[0])), str(int(gt[3] - tgt[3])), str(tds.RasterXSize), str(tds.RasterYSize)]
        for src, name in ((dem, "dem"), (chm, "chm"), (slope, "slope"), (slope_cls, "slope_class"), (chm_cls, "chm_class"), (hs, "hillshade")):
            run("gdal_translate", "-srcwin", *win, "-co", "COMPRESS=DEFLATE", src, W / f"preview_tile_{name}_1m.tif")
        (W / "preview_tile.json").write_text(json.dumps({"tile": med["tile"], "returns": med["returns"], "box": med.get("box")}))

    for f in sorted(W.glob(f"{NAME}_*")) + sorted(W.glob("preview_*")):
        shutil.copyfile(f, OUT / f"{f.name}.part")
        (OUT / f"{f.name}.part").rename(OUT / f.name)
        print("WROTE", f.name, f.stat().st_size, flush=True)
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
