"""1 m bare earth and CHM by the Rust engine for every LidarBC tile under a polygon (an operating area,
a watershed, a block), with FAIB's method and the engine's current defaults, and one mosaic of each
clipped to the polygon. Runs on a GPU VM with `rs_tile` built with `--features gpu`.

    python3 area_products_job.py OUT --shp AREA.shp --field NAME --value VALUE
        [--buffer-m 100] [--streams 6] [--ahead 12] [--cpu] [--limit N]

1. **The area**: the shapefile's features where FIELD == VALUE, joined, in BC Albers (EPSG:3153).
   No polygon, name or tile list is written anywhere but OUT.
2. **The tiles**: LidarBC's index (`area_rs_job.INDEX`) read for the polygon's box, kept where a
   tile's footprint comes within `--buffer-m` + 25 m of the polygon (so edge cells have their
   neighbours' ground), and one file per map tile: the latest acquisition.
3. **Each tile's grid**: its footprint's box in BC Albers on whole metres, 3 m wider each way (the
   index footprint is approximate). Whole metres are FAIB's lattice, so cells line up with FAIB's.
4. **Products**: `area_rs_job`'s three overlapping stages (download, `--read-only` decode with the
   20 m border for each neighbour, products with the neighbours' borders as ground). The first tile
   runs `--gpu-check`, so the GPU and CPU paths are compared on this data. Each tile is written as
   FAIB's two-band GeoTIFF (BEM, CHM; float32, NaN empty) to OUT/tiles/.
5. **Mosaics**: OUT/bem.tif and OUT/chm.tif, Cloud Optimized GeoTIFFs over the polygon grown by
   `--buffer-m`, NaN outside it. A CHM cell is the highest of the tiles' values (a cell on a seam
   holds returns of both); a bare earth cell comes from the tile whose centre is nearest (the tile
   it lies in), else any tile that has it.
6. OUT/tiles.csv (one row per tile), OUT/run.json (settings, machine, timings, the GPU check) and
   OUT/README.txt (what the files are).
"""

from __future__ import annotations

import argparse
import concurrent.futures as cf
import csv
import json
import math
import os
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import area_rs_job as ar

BIN = os.environ.get("RS_TILE_BIN", ar.BIN)
WORK = Path("/content/area_products")
PAD_M = 3.0
COMMON = "--albers"  # the exact formula, as the FAIB-match tests ran


def area_polygon(shp: str, field: str, value: str):
    os.environ.setdefault("SHAPE_RESTORE_SHX", "YES")  # shared without its .shx
    import geopandas as gpd

    g = gpd.read_file(shp)
    sel = g[g[field].astype(str) == value]
    if sel.empty:
        raise SystemExit(f"no feature with {field} == {value!r}")
    return sel.to_crs(3153).union_all()


def index_tiles(poly, reach_m: float) -> list[dict]:
    """LidarBC's files whose footprints come within `reach_m` of the polygon, one per map tile."""
    from pyproj import Transformer
    from shapely.geometry import Polygon
    from shapely.ops import transform

    to_ll = Transformer.from_crs(3153, 4326, always_xy=True)
    to_alb = Transformer.from_crs(4326, 3153, always_xy=True)
    grown = poly.buffer(reach_m)
    lon0, lat0, lon1, lat1 = transform(to_ll.transform, grown).bounds
    rows, offset = [], 0
    while True:
        data = {"f": "json", "where": "1=1", "outFields": "filename,maptile,year,s3Url", "returnGeometry": "true", "outSR": "4326",
                "geometry": f"{lon0},{lat0},{lon1},{lat1}", "geometryType": "esriGeometryEnvelope", "inSR": "4326",
                "spatialRel": "esriSpatialRelIntersects", "resultOffset": offset, "resultRecordCount": 1000, "orderByFields": "OBJECTID"}
        for attempt in range(6):
            try:
                with urllib.request.urlopen(urllib.request.Request(ar.INDEX, data=urllib.parse.urlencode(data).encode()), timeout=300) as r:
                    feats = json.load(r).get("features", [])
                break
            except OSError:
                if attempt == 5:
                    raise
                time.sleep(10 * (attempt + 1))
        for f in feats:
            fp = transform(to_alb.transform, Polygon(f["geometry"]["rings"][0]))
            if fp.intersects(grown):
                rows.append({**f["attributes"], "footprint": fp})
        if len(feats) < 1000:
            break
        offset += 1000
    latest: dict[str, dict] = {}
    for r in rows:
        dates = re.findall(r"_(\d{8})_(\d{8})\.laz$", r["filename"])
        r["dates"] = "_".join(dates[0]) if dates else ""
        k = r["maptile"]
        if k not in latest or (r["year"], r["dates"]) > (latest[k]["year"], latest[k]["dates"]):
            latest[k] = r
    tiles = []
    for k, r in sorted(latest.items()):
        x0, y0, x1, y1 = r["footprint"].bounds
        gx0, gy1 = math.floor(x0 - PAD_M), math.ceil(y1 + PAD_M)
        grid = (gx0, gy1, math.ceil(x1 + PAD_M) - gx0, gy1 - math.floor(y0 - PAD_M))
        c = r["footprint"].centroid
        tiles.append({"sheet": k, "laz": r["s3Url"], "filename": r["filename"], "year": r["year"], "dates": r["dates"],
                      "grid": grid, "centre": (c.x, c.y), "inside": r["footprint"].intersects(poly)})
    return tiles, len(rows)


def write_tile_tif(out_dir: Path, dst: Path):
    import rasterio
    from rasterio.transform import from_origin

    info = json.loads((out_dir / "rs_tile.json").read_text())
    g = info["grid"]
    w, h = g["width"], g["height"]
    bem = np.fromfile(out_dir / "bem.f32", "<f4").reshape(h, w)
    chm = np.fromfile(out_dir / "chm.f32", "<f4").reshape(h, w)
    with rasterio.open(dst, "w", driver="GTiff", width=w, height=h, count=2, dtype="float32", crs="EPSG:3153",
                       transform=from_origin(g["x0"], g["y1"], g["res"], g["res"]), nodata=np.nan, compress="deflate",
                       predictor=3, tiled=True) as d:
        d.write(bem, 1)
        d.write(chm, 2)
        d.descriptions = ("BEM", "CHM")
    for p in out_dir.glob("*.f32"):
        p.unlink()


def mosaic(tiles: list[dict], tif_dir: Path, poly, buffer_m: float, out: Path) -> dict:
    import rasterio
    from rasterio.features import geometry_mask
    from rasterio.transform import from_origin

    area = poly.buffer(buffer_m)
    x0, y0, x1, y1 = area.bounds
    x0, y1 = math.floor(x0), math.ceil(y1)
    w, h = math.ceil(x1) - x0, y1 - math.floor(y0)
    tr = from_origin(x0, y1, 1.0, 1.0)
    bem = np.full((h, w), np.nan, np.float32)
    chm = np.full((h, w), np.nan, np.float32)
    best = np.full((h, w), np.inf, np.float32)  # squared distance to the bare earth cell's tile centre
    for t in tiles:
        p = tif_dir / f"{t['sheet']}_bem_chm.tif"
        if not p.exists():
            continue
        with rasterio.open(p) as d:
            tb, tc = d.read(1), d.read(2)
            tx0, ty1 = d.transform.c, d.transform.f
        # the tile's window in the mosaic, clipped
        c0, r0 = round(tx0 - x0), round(y1 - ty1)
        rs, cs = max(r0, 0), max(c0, 0)
        re_, ce = min(r0 + tb.shape[0], h), min(c0 + tb.shape[1], w)
        if rs >= re_ or cs >= ce:
            continue
        sb, sc = tb[rs - r0:re_ - r0, cs - c0:ce - c0], tc[rs - r0:re_ - r0, cs - c0:ce - c0]
        cx, cy = t["centre"]
        xs = x0 + np.arange(cs, ce) + 0.5
        ys = y1 - np.arange(rs, re_) - 0.5
        d2 = ((xs[None, :] - cx) ** 2 + (ys[:, None] - cy) ** 2).astype(np.float32)
        mb, mc, mbest = bem[rs:re_, cs:ce], chm[rs:re_, cs:ce], best[rs:re_, cs:ce]
        take = np.isfinite(sb) & ((d2 < mbest) | np.isnan(mb))
        mb[take] = sb[take]
        mbest[take & (d2 < mbest)] = d2[take & (d2 < mbest)]
        np.fmax(mc, sc, out=mc)
    outside = geometry_mask([area.__geo_interface__], out_shape=(h, w), transform=tr)
    bem[outside] = np.nan
    chm[outside] = np.nan
    del best
    stats = {"width": w, "height": h, "x0": x0, "y1": y1, "cells_in_area": int((~outside).sum()),
             "bem_filled": int(np.isfinite(bem).sum()), "chm_filled": int(np.isfinite(chm).sum())}
    for name, arr, rs_ in (("bem", bem, "average"), ("chm", chm, "average")):
        with rasterio.open(out / f"{name}.tif", "w", driver="COG", width=w, height=h, count=1, dtype="float32", crs="EPSG:3153",
                           transform=tr, nodata=np.nan, compress="DEFLATE", predictor="YES", blocksize=512,
                           overview_resampling=rs_, bigtiff="IF_SAFER") as d:
            d.write(arr, 1)
            d.descriptions = ({"bem": "Bare earth elevation (m, CGVD2013)", "chm": "Canopy height (m)"}[name],)
    return stats


def keep(src: Path, out: Path, sub: str = "") -> bool:
    """Copy a finished file into OUT; a Drive folder only once Drive is mounted (until then it stays local:
    a folder made under the mount point before the mount would stop the mount)."""
    import shutil

    if str(out).startswith("/content/drive") and not os.path.ismount("/content/drive"):
        return False
    d = out / sub if sub else out
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / (src.name + ".part")
    shutil.copyfile(src, tmp)
    tmp.rename(d / src.name)
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path, help="where the products go (a Drive folder is fine: tiles wait locally until it is mounted)")
    ap.add_argument("--shp", required=True)
    ap.add_argument("--field", required=True)
    ap.add_argument("--value", required=True)
    ap.add_argument("--buffer-m", type=float, default=100.0)
    ap.add_argument("--streams", type=int, default=6)
    ap.add_argument("--ahead", type=int, default=12)
    ap.add_argument("--cpu", action="store_true", help="products on the CPU path (default: --gpu)")
    ap.add_argument("--limit", type=int, default=0, help="only the first N tiles in raster order (a trial)")
    ap.add_argument("--part", default="1/1", help="I/N: this machine's share of the tiles, a band in raster order")
    ap.add_argument("--only", default="", help="a file of tile sheets, one a line: make only these (to share a slow part's last tiles)")
    ap.add_argument("--label", default="", help="names this machine's tiles_part*.csv and run_part*.json (default: the part's I)")
    ap.add_argument("--mosaic-only", action="store_true", help="every part done: mosaic OUT/tiles and write the summary")
    a = ap.parse_args()
    local = WORK / "out"
    (local / "tiles").mkdir(parents=True, exist_ok=True)
    poly = area_polygon(a.shp, a.field, a.value)
    tiles, listed = index_tiles(poly, a.buffer_m + 25.0)
    order = sorted(tiles, key=lambda t: (-round(t["grid"][1] / 500), t["grid"][0]))
    if a.limit:
        keep_ = {t["sheet"] for t in order[: a.limit]}
        order = [t for t in order if t["sheet"] in keep_]
        tiles = order
    print("area_ha", round(poly.area / 1e4), "files listed", listed, "tiles", len(tiles), flush=True)
    if a.mosaic_only:
        return finish(a, order, poly, listed)
    by = {t["sheet"]: t for t in tiles}
    for t in tiles:
        t["dir"] = WORK / t["sheet"]
        t["dir"].mkdir(exist_ok=True)
        t["neighbours"] = [u["sheet"] for u in tiles if u is not t and ar.touches(t["grid"], u["grid"])]
    # this part's band of tiles, less those already in OUT/tiles; its neighbours outside are read for their borders only
    i_part, n_part = (int(v) for v in a.part.split("/"))
    band = order[(i_part - 1) * len(order) // n_part: i_part * len(order) // n_part]
    have = {p.name.split("_bem_chm")[0] for p in (a.out / "tiles").glob("*_bem_chm.tif")} if (a.out / "tiles").exists() else set()
    todo = [t for t in band if t["sheet"] not in have]
    if a.only:
        only = set(Path(a.only).read_text().split())
        todo = [t for t in todo if t["sheet"] in only]
    label = a.label or str(i_part)
    todo_set = {t["sheet"] for t in todo}
    needed_set = todo_set | {s for t in todo for s in t["neighbours"]}
    needed = [t for t in order if t["sheet"] in needed_set]
    print("part", a.part, "band", len(band), "already done", len(band) - len(todo), "to make", len(todo), "read for borders only", len(needed) - len(todo), flush=True)
    pos = {t["sheet"]: i for i, t in enumerate(needed)}
    need = max([max([pos[s] for s in t["neighbours"] if s in pos] + [pos[t["sheet"]]]) - pos[t["sheet"]] for t in todo] + [0]) + 2
    a.ahead = max(a.ahead, need)
    machine = ar.sh("nproc; nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null || true; free -g | awk '/Mem/{print $2}'").split()
    run = {"part": a.part + (f" ({label})" if a.label else ""), "tiles_made": 0, "files_listed": listed, "area_ha": round(poly.area / 1e4, 1), "buffer_m": a.buffer_m,
           "reader_ahead": a.ahead, "products": "cpu" if a.cpu else "gpu", "rs_tile_flags": COMMON,
           "env": {k: v for k, v in os.environ.items() if k in ("QUANTIZE", "DROP_OVERLAP", "CELL_EDGE", "NEIGHBOUR_CHM", "EXACT", "KILL_M",
                                                                "BEM_KILL_M", "ALBERS_SHIFT", "TM", "WGPU_BACKEND")},
           "machine": {"vcpus": int(machine[0]), "gpu": " ".join(machine[1:-1]), "ram_gb": int(machine[-1])}}

    t_start = time.time()
    events = {t["sheet"]: threading.Event() for t in needed}
    done: set[str] = set()
    lock = threading.Lock()
    sem = threading.Semaphore(a.ahead)
    failed: list[dict] = []

    def download(t):
        sem.acquire()
        laz = t["dir"] / t["filename"]
        td = time.time()
        try:
            t["bytes"] = ar.fetch(t["laz"], laz)
        except Exception as e:  # noqa: BLE001
            t["error"] = f"download: {e}"
        t["download_s"] = round(time.time() - td, 2)
        return t

    def reader():
        with cf.ThreadPoolExecutor(a.streams) as ex:
            for t in ex.map(download, needed):
                laz = t["dir"] / t["filename"]
                mine = t["sheet"] in todo_set
                if "error" not in t:
                    g = ",".join(str(v) for v in t["grid"])
                    dump = f"--dump-returns {t['dir']}/r.ret" if mine else ""
                    try:
                        border = f"--border-out {t['dir']}/b.border --border-boxes {ar.border_boxes(t, by)}" if t["neighbours"] else ""
                        t["read"] = json.loads(ar.sh(f"{BIN} {laz} {t['dir']}/read {COMMON} --grid {g} {border} {dump} --read-only").strip().splitlines()[-1])
                    except Exception as e:  # noqa: BLE001
                        t["error"] = f"read: {e}"
                laz.unlink(missing_ok=True)
                if not mine:
                    sem.release()
                    with lock:
                        done.add(t["sheet"])
                events[t["sheet"]].set()

    def deliver(t, row):
        dst = local / "tiles" / f"{t['sheet']}_bem_chm.tif"
        write_tile_tif(t["dir"] / "out", dst)
        with open(local / f"tiles_part{label}.csv", "a", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(row))
            if f.tell() == 0:
                w.writeheader()
            w.writerow(row)
        sync()

    def sync():
        # everything finished so far, to OUT once it is mounted (a tile is deleted locally once there)
        with lock:
            for p in sorted((local / "tiles").glob("*.tif")):
                if keep(p, a.out, "tiles"):
                    p.unlink()
            for p in local.glob("tiles_part*.csv"):
                keep(p, a.out)

    rt = threading.Thread(target=reader)
    rt.start()
    writer = cf.ThreadPoolExecutor(2)
    pending = []
    rows = []
    for i, t in enumerate(todo):
        for s in [t["sheet"], *t["neighbours"]]:
            if s in events:
                events[s].wait()
        if "error" in t:
            failed.append({"sheet": t["sheet"], "error": t["error"]})
            sem.release()
            with lock:
                done.add(t["sheet"])
            print("tile FAILED", t["sheet"], t["error"], flush=True)
            continue
        g = ",".join(str(v) for v in t["grid"])
        nb = ",".join(str(by[s]["dir"] / "b.border") for s in t["neighbours"] if (by[s]["dir"] / "b.border").exists())
        mode = "" if a.cpu else ("--gpu-check" if i == 0 else "--gpu")
        tw = time.time()
        try:
            j = json.loads(ar.sh(f"{BIN} x {t['dir']}/out --returns {t['dir']}/r.ret --grid {g} {mode} "
                                 + (f"--neighbours {nb}" if nb else "")).strip().splitlines()[-1])
        except Exception as e:  # noqa: BLE001
            failed.append({"sheet": t["sheet"], "error": f"products: {e}"})
            j = None
        work_s = time.time() - tw
        (t["dir"] / "r.ret").unlink(missing_ok=True)
        sem.release()
        with lock:
            done.add(t["sheet"])
            for s in [t["sheet"], *t["neighbours"]]:
                if s in by and all(n in done or n not in needed_set for n in [s, *by[s]["neighbours"]]):
                    (by[s]["dir"] / "b.border").unlink(missing_ok=True)
        if j is None:
            print("tile FAILED", t["sheet"], flush=True)
            continue
        if i == 0 and not a.cpu:
            run["gpu_check"] = {k: v for k, v in j.get("gpu_check", {}).items() if k != "traced"}
        row = {"tile": t["sheet"], "file": t["filename"], "flown": t["dates"], "in_area": t["inside"], "returns": t["read"]["returns_kept"],
               "neighbours": len(t["neighbours"]), "neighbour_returns": j["neighbour_returns"], "download_s": t["download_s"],
               "read_s": t["read"]["timings_s"]["total_s"], "products_s": round(work_s, 2), "done_at_s": round(time.time() - t_start, 1),
               "machine": f"{run['machine']['vcpus']} vCPUs {run['machine']['gpu']}".strip(), "part": run["part"]}
        pending.append(writer.submit(deliver, t, row))
        rows.append(row)
        print("tile", json.dumps(row), flush=True)
    rt.join()
    for p in pending:
        p.result()
    run["tiles_made"] = len(rows)
    run["wall_s"] = round(time.time() - t_start, 1)
    run["returns"] = sum(r["returns"] for r in rows)
    run["failed"] = failed
    (local / f"run_part{label}.json").write_text(json.dumps(run, indent=1))
    keep(local / f"run_part{label}.json", a.out)
    sync()
    left = list((local / "tiles").glob("*.tif"))
    print("PART DONE", json.dumps({k: v for k, v in run.items() if k != "failed"} | {"failed": len(failed), "waiting_for_drive": len(left)}), flush=True)


def finish(a, order: list[dict], poly, listed: int):
    """Every part done: the mosaics, one tiles.csv and run.json, and the README, written to OUT."""
    tif_dir = a.out / "tiles"
    have = {p.name.split("_bem_chm")[0] for p in tif_dir.glob("*_bem_chm.tif")}
    missing = [t["sheet"] for t in order if t["sheet"] not in have]
    rows = []
    parts = []
    for p in sorted(a.out.glob("tiles_part*.csv")):
        with open(p) as f:
            mine = list(csv.DictReader(f))
        rows += mine
        summary = p.with_name(p.name.replace("tiles_part", "run_part").replace(".csv", ".json"))
        if summary.exists():
            parts.append(json.loads(summary.read_text()))
        elif mine:
            # a machine stopped before writing its summary (its last tiles taken by others): read it from its rows
            vcpus, _, gpu = mine[0]["machine"].partition(" vCPUs")
            parts.append({"part": mine[0]["part"] + ", stopped once the others had its last tiles", "tiles_made": len(mine),
                          "wall_s": max(float(r["done_at_s"]) for r in mine), "machine": {"vcpus": int(vcpus), "gpu": gpu.strip()}})
    run = {"tiles": len(order), "tiles_made": len(have), "missing": missing, "files_listed": listed, "area_ha": round(poly.area / 1e4, 1),
           "buffer_m": a.buffer_m, "rs_tile_flags": COMMON, "parts": parts,
           "machine_s": round(sum(float(r["products_s"]) + float(r["read_s"]) for r in rows), 1)}
    # a tile two machines both made (one sharing a slow part's tiles) counts once; its processor time stays in machine_s
    seen = set()
    once = [r for r in rows if not (r["tile"] in seen or seen.add(r["tile"]))]
    run["made_twice"] = len(rows) - len(once)
    rows = once
    run["returns"] = sum(int(r["returns"]) for r in rows)
    with open(WORK / "tiles.csv", "w", newline="") as f:
        if rows:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
    tm = time.time()
    out = WORK / "mosaic"
    out.mkdir(parents=True, exist_ok=True)
    run["mosaic"] = mosaic(order, tif_dir, poly, a.buffer_m, out)
    run["mosaic"]["seconds"] = round(time.time() - tm, 1)
    (WORK / "run.json").write_text(json.dumps(run, indent=1))
    (WORK / "README.txt").write_text(readme(run, a))
    for p in [out / "bem.tif", out / "chm.tif", WORK / "tiles.csv", WORK / "run.json", WORK / "README.txt"]:
        if not keep(p, a.out):
            raise SystemExit(f"{a.out} is not mounted")
    print("AREA PRODUCTS DONE", json.dumps({k: v for k, v in run.items() if k != "parts"}), flush=True)


def readme(run: dict, a) -> str:
    m = run["mosaic"]
    machines = "; ".join(f"part {p['part']}: {p['tiles_made']} tiles on {p['machine']['vcpus']} vCPUs"
                         f"{' and ' + p['machine']['gpu'] if p['machine']['gpu'] else ''} in {p['wall_s'] / 60:.0f} min" for p in run["parts"])
    missing = f"\nNOT MADE ({len(run['missing'])} tiles): {', '.join(run['missing'])}\n" if run["missing"] else ""
    return f"""1 m bare earth and canopy height model from LidarBC point clouds
==================================================================

Made {time.strftime('%Y-%m-%d')} from {run['tiles_made']} of {run['tiles']} LidarBC tiles ({run['returns'] / 1e9:.2f} billion returns).
Machines, working side by side: {machines}.
Processor time over all tiles (decode + products): {run['machine_s'] / 3600:.1f} hours; the mosaics took {m['seconds'] / 60:.0f} min.
{missing}
bem.tif   Bare earth elevation, metres above CGVD2013, 1 m cells, BC Albers (EPSG:3153).
chm.tif   Canopy height model, metres above the bare earth, 1 m cells, same grid.
          Both are Cloud Optimized GeoTIFFs over the area grown by {a.buffer_m:g} m, empty (NaN) outside it.
          {m['width']} x {m['height']} cells; {m['cells_in_area']:,} in the area.
tiles/    The same two layers per LidarBC tile, as FAIB's two-band bem_chm GeoTIFF (band 1 BEM, band 2 CHM).
tiles.csv One row per tile: the LidarBC file, flight dates, returns, and seconds to download, decode
          (read_s) and make the products (products_s), and the machine that made it.
run.json  Settings, each machine and its timings, and the mosaics.

Method: FAIB's (Forest Analysis and Inventory Branch) provincial LiDAR forest product method, read
exactly: a TIN of the ground returns (class 2); the bare earth is the TIN at each 1 m cell centre;
each return's height is the TIN at the return (as LAStools lasheight does), heights below 0 set to 0,
above 80 m dropped; the CHM is the highest return in each cell (lasgrid -highest). Noise (7, 18),
withheld and overlap returns are left out of the CHM; positions and heights are rounded to the
centimetre, as FAIB's products are. Each tile reads 20 m of its neighbours' ground, so cells at a
tile's edge see the next tile's ground. Cells sit on whole metres of BC Albers, FAIB's lattice.

Measured against FAIB's own products on 21 finished tiles elsewhere in BC, the median tile has
98.9 % of its CHM cells identical to FAIB's to the centimetre; most of the rest differ by 1 cm.

Known difference from FAIB: FAIB leaves lakes, the sea and most wetlands empty in its CHM (it
appears to mask them with a water layer). These rasters keep water, where the CHM reads near 0 m.

A CHM cell on a seam between two tiles is the higher of the two tiles' values; a bare earth cell
comes from the tile it lies in.
"""


if __name__ == "__main__":
    main()
