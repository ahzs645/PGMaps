"""Runs on a CPU VM with `rs_tile` built: do tiles need their neighbours, and can an index replace the mosaic?

    python edge_job.py URLS.txt CENTRE NEIGHBOURS OUT [--threads 8]

CENTRE is a LidarBC tile id (`<sheet>_<q>_<q>_<q>`) and NEIGHBOURS the ids of the tiles round it, comma
separated, all with their URLs in URLS.txt; which tiles touch is checked from the LAZ headers. Every run is `rs_tile --albers` on the
tile's own extent on whole metres of BC Albers, so all tiles share one 1 m lattice.

- alone: each tile from its own returns (today's per-tile runs).
- buffered: each tile with the returns of the tiles next to it in the grid and a 20 m buffer (FAIB's).
- reference: the centre tile with all eight neighbours and a 200 m buffer, so no cell of it is near
  the edge of what was triangulated.

Measures, in OUT/edge.json:
- each way against the reference on the centre tile's grid, bare earth and CHM, by distance from
  the centre tile's own footprint (the cells its own returns triangulate);
- where two tiles' grids overlap, how far apart their values are (the step at a seam);
- the tiles written as COGs and joined by a GDAL VRT with NaN as no data: the time it takes, and
  whether any cell some tile has is empty in the VRT (the no-data lines the first mosaic had);
- slope classes (Horn, the block sheet's breaks) of each joined DEM against the reference near seams;
- the extra time of the buffered runs, and the share of a tile's returns its neighbours need.
"""

import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np

URLS, CENTRE, NEIGHBOURS, OUT = Path(sys.argv[1]), sys.argv[2], sys.argv[3].split(","), Path(sys.argv[4])
THREADS = sys.argv[sys.argv.index("--threads") + 1] if "--threads" in sys.argv else "8"
BIN = "/content/pipe/rs_tile/target/release/rs_tile"
WORK = Path("/content/edge")
WORK.mkdir(exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
SLOPE_BREAKS = [20, 30, 35, 40, 50, 60, 85, 95]


def sh(cmd):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"{cmd}\n{r.stdout[-1500:]}\n{r.stderr[-1500:]}")
    return r.stdout


def tile_id(url):
    name = url.rsplit("/", 1)[1]
    return "_".join(name.split("_")[1:5])


def main():
    import laspy

    urls = {tile_id(u): u.strip() for u in URLS.read_text().split() if u.strip()}
    cand = {t: urls[t] for t in [CENTRE, *NEIGHBOURS]}
    files = {}
    for t, u in cand.items():
        f = WORK / Path(u).name
        if not f.exists():
            sh(f"curl -fsS -o {f} {u}")
        files[t] = f
    boxes = {}
    for t, f in files.items():
        with laspy.open(f) as r:
            h = r.header
            boxes[t] = (h.mins[0], h.mins[1], h.maxs[0], h.maxs[1])

    def touches(a, b, m=25.0):
        A, B = boxes[a], boxes[b]
        return a != b and A[0] - m < B[2] and B[0] - m < A[2] and A[1] - m < B[3] and B[1] - m < A[3]

    block = [CENTRE] + sorted(t for t in files if touches(CENTRE, t))
    print("block", block, flush=True)
    for t in list(files):
        if t not in block:
            files[t].unlink()
            files.pop(t)

    def run(t, mode):
        o = WORK / f"{t}-{mode}"
        args = [BIN, str(files[t]), str(o), "--albers", "--threads", THREADS]
        if mode == "buffered":
            nb = [str(files[x]) for x in block if touches(t, x)]
            args += ["--neighbours", ",".join(nb)]
        if mode == "reference":
            args += ["--neighbours", ",".join(str(files[x]) for x in block if x != t), "--buffer", "200"]
        t0 = time.time()
        sh(" ".join(args) + f" > {o}.log 2>&1")
        wall = time.time() - t0
        info = json.loads((o / "rs_tile.json").read_text())
        g = info["grid"]
        bem = np.fromfile(o / "bem.f32", "<f4").reshape(g["height"], g["width"])
        chm = np.fromfile(o / "chm.f32", "<f4").reshape(g["height"], g["width"])
        return {"wall_s": round(wall, 2), "info": info, "bem": bem, "chm": chm, "dir": o}

    res = {"alone": {}, "buffered": {}}
    for mode in ("alone", "buffered"):
        for t in block:
            res[mode][t] = run(t, mode)
            print(mode, t, res[mode][t]["wall_s"], flush=True)
    ref = run(CENTRE, "reference")
    print("reference", ref["wall_s"], flush=True)

    rg = ref["info"]["grid"]
    rx0, ry1, rw, rh = rg["x0"], rg["y1"], rg["width"], rg["height"]

    def on_ref(r, key):
        """r's raster placed on the reference grid (same lattice), NaN outside it."""
        g = r["info"]["grid"]
        dst = np.full((rh, rw), np.nan, np.float32)
        c0, r0 = int(round(g["x0"] - rx0)), int(round(ry1 - g["y1"]))
        a = r[key]
        sr0, sc0 = max(0, -r0), max(0, -c0)
        dr0, dc0 = max(0, r0), max(0, c0)
        hh = min(a.shape[0] - sr0, rh - dr0)
        ww = min(a.shape[1] - sc0, rw - dc0)
        if hh > 0 and ww > 0:
            dst[dr0:dr0 + hh, dc0:dc0 + ww] = a[sr0:sr0 + hh, sc0:sc0 + ww]
        return dst

    def joined(mode, key, how):
        """the block's tiles joined on the reference grid: first finite value (DEM) or highest (CHM)."""
        out = np.full((rh, rw), np.nan, np.float32)
        for t in block:
            a = on_ref(res[mode][t], key)
            if how == "max":
                out = np.fmax(out, a)
            else:
                take = np.isnan(out) & ~np.isnan(a)
                out[take] = a[take]
        return out

    from scipy import ndimage

    own = ~np.isnan(on_ref(res["alone"][CENTRE], "bem"))
    # distance in metres from the centre tile's own footprint edge, inside it
    dist_in = ndimage.distance_transform_edt(own)
    bins = [(0, 1), (1, 5), (5, 20), (20, 50), (50, 1e9)]

    def against_ref(a, b, mask):
        both = mask & ~np.isnan(a) & ~np.isnan(b)
        d = np.abs(a[both] - b[both])
        missing = int((mask & np.isnan(a) & ~np.isnan(b)).sum())
        if d.size == 0:
            return {"cells": 0, "missing_vs_ref": missing}
        return {"cells": int(d.size), "same_1mm": round(float((d <= 0.001).mean()), 5),
                "within_1cm": round(float((d <= 0.01).mean()), 5), "p95_m": round(float(np.percentile(d, 95)), 4),
                "max_m": round(float(d.max()), 3), "missing_vs_ref": missing}

    summary = {"block": block, "grid_ref": rg, "threads": THREADS, "by_distance_from_own_edge": {}, "seams": {}}
    for mode in ("alone", "buffered"):
        for key in ("bem", "chm"):
            a = on_ref(res[mode][CENTRE], key)
            row = {}
            for lo, hi in bins:
                row[f"{lo}-{hi if hi < 1e9 else 'in'}m"] = against_ref(a, ref[key], own & (dist_in > lo) & (dist_in <= hi))
            summary["by_distance_from_own_edge"][f"{mode}_{key}"] = row
            # the corners of the grid outside the tile's own footprint
            summary["by_distance_from_own_edge"][f"{mode}_{key}"]["outside_own"] = against_ref(a, ref[key], ~own)
        for key, how in (("bem", "first"), ("chm", "max")):
            summary["by_distance_from_own_edge"][f"{mode}_joined_{key}"] = against_ref(joined(mode, key, how), ref[key], np.ones_like(own))

    # seams: every pair of tiles whose grids overlap, on the cells both have
    for mode in ("alone", "buffered"):
        rows = []
        for i, a in enumerate(block):
            for b in block[i + 1:]:
                ga, gb = res[mode][a]["info"]["grid"], res[mode][b]["info"]["grid"]
                x0, x1 = max(ga["x0"], gb["x0"]), min(ga["x0"] + ga["width"], gb["x0"] + gb["width"])
                y1, y0 = min(ga["y1"], gb["y1"]), max(ga["y1"] - ga["height"], gb["y1"] - gb["height"])
                if x1 <= x0 or y1 <= y0:
                    continue

                def win(r, g):
                    c0, r0 = int(round(x0 - g["x0"])), int(round(g["y1"] - y1))
                    return r["bem"][r0:r0 + int(y1 - y0), c0:c0 + int(x1 - x0)], r["chm"][r0:r0 + int(y1 - y0), c0:c0 + int(x1 - x0)]

                ba, ca = win(res[mode][a], ga)
                bb, cb = win(res[mode][b], gb)
                both = ~np.isnan(ba) & ~np.isnan(bb)
                cboth = ~np.isnan(ca) & ~np.isnan(cb)
                if both.sum() == 0 and cboth.sum() == 0:
                    continue
                d = np.abs(ba[both] - bb[both])
                dc = np.abs(ca[cboth] - cb[cboth])
                rows.append({"pair": [a, b], "bem_cells": int(both.sum()),
                             "bem_same_1mm": round(float((d <= 0.001).mean()), 5) if d.size else None,
                             "bem_p95_m": round(float(np.percentile(d, 95)), 4) if d.size else None,
                             "bem_max_m": round(float(d.max()), 3) if d.size else None,
                             "chm_cells": int(cboth.sum()), "chm_same": round(float((dc <= 0.001).mean()), 5) if dc.size else None,
                             "chm_p95_m": round(float(np.percentile(dc, 95)), 3) if dc.size else None})
        summary["seams"][mode] = rows

    # COGs and a VRT index of the buffered tiles; then whether the VRT leaves empty any cell a tile has
    import rasterio
    from rasterio.transform import from_origin

    vrt_rows = {}
    for mode in ("alone", "buffered"):
        cogs = []
        t0 = time.time()
        for t in block:
            r = res[mode][t]
            g = r["info"]["grid"]
            p = WORK / f"{t}-{mode}.tif"
            with rasterio.open(p, "w", driver="COG", width=g["width"], height=g["height"], count=1, dtype="float32",
                               crs="EPSG:3153", transform=from_origin(g["x0"], g["y1"], 1, 1), nodata=np.nan,
                               compress="deflate", predictor=3, blocksize=512) as d:
                d.write(r["bem"], 1)
            cogs.append(str(p))
        cog_s = time.time() - t0
        vrt = WORK / f"{mode}.vrt"
        t0 = time.time()
        from osgeo import gdal
        gdal.BuildVRT(str(vrt), cogs, srcNodata="nan", VRTNodata="nan").FlushCache()
        vrt_s = time.time() - t0
        with rasterio.open(vrt) as v:
            win = rasterio.windows.from_bounds(rx0, ry1 - rh, rx0 + rw, ry1, v.transform)
            a = v.read(1, window=win, boundless=True, fill_value=np.nan)[:rh, :rw]
        anyone = ~np.isnan(joined(mode, "bem", "first"))
        vrt_rows[mode] = {"cog_write_s": round(cog_s, 2), "gdalbuildvrt_s": round(vrt_s, 3),
                          "cells_some_tile_has_empty_in_vrt": int((anyone & np.isnan(a)).sum()),
                          "vrt_vs_ref": against_ref(a, ref["bem"], np.ones_like(own)),
                          "gaps_inside_block_hull": None}
        # gaps: empty cells of the joined DEM that the reference has (the reference sees across seams)
        vrt_rows[mode]["gaps_inside_block_hull"] = int((np.isnan(a) & ~np.isnan(ref["bem"])).sum())
    summary["vrt"] = vrt_rows

    # slope classes near seams: joined DEM against the reference's, within 10 m of any tile's footprint edge
    def slope_class(dem):
        z = np.where(np.isnan(dem), np.nan, dem).astype(np.float64)
        p = np.pad(z, 1, mode="edge")
        a, b, c = p[:-2, :-2], p[:-2, 1:-1], p[:-2, 2:]
        d_, f = p[1:-1, :-2], p[1:-1, 2:]
        g_, h_, i_ = p[2:, :-2], p[2:, 1:-1], p[2:, 2:]
        dzdx = ((c + 2 * f + i_) - (a + 2 * d_ + g_)) / 8
        dzdy = ((g_ + 2 * h_ + i_) - (a + 2 * b + c)) / 8
        s = np.hypot(dzdx, dzdy) * 100
        cls = np.digitize(s, SLOPE_BREAKS) + 1
        cls[np.isnan(s)] = 0
        return cls

    edges = np.zeros_like(own)
    for t in block:
        m = ~np.isnan(on_ref(res["alone"][t], "bem"))
        edges |= m & (ndimage.distance_transform_edt(m) <= 10)
    edges &= ~np.isnan(ref["bem"])
    ref_cls = slope_class(ref["bem"])
    summary["slope_class_within_10m_of_a_tile_edge"] = {}
    for mode in ("alone", "buffered"):
        cls = slope_class(joined(mode, "bem", "first"))
        m = edges & (ref_cls > 0)
        summary["slope_class_within_10m_of_a_tile_edge"][mode] = {
            "cells": int(m.sum()), "same_class": round(float((cls[m] == ref_cls[m]).mean()), 4),
            "no_class": round(float((cls[m] == 0).mean()), 4)}

    # cost of the buffered runs, and what share of returns the neighbours lend
    alone_s = sum(res["alone"][t]["wall_s"] for t in block)
    buf_s = sum(res["buffered"][t]["wall_s"] for t in block)
    c = res["buffered"][CENTRE]["info"]
    summary["cost"] = {"alone_total_s": round(alone_s, 1), "buffered_total_s": round(buf_s, 1),
                       "buffered_over_alone": round(buf_s / alone_s, 3),
                       "centre_own_returns": c["returns_kept"], "centre_neighbour_returns": c["neighbour_returns"],
                       "neighbour_share_of_own": round(c["neighbour_returns"] / c["returns_kept"], 4),
                       "per_tile": {t: {"alone_s": res["alone"][t]["wall_s"], "buffered_s": res["buffered"][t]["wall_s"],
                                        "alone_timings": res["alone"][t]["info"]["timings_s"],
                                        "buffered_timings": res["buffered"][t]["info"]["timings_s"]} for t in block},
                       "reference_s": ref["wall_s"]}
    (OUT / "edge.json").write_text(json.dumps(summary, indent=1))
    print("RESULT", json.dumps(summary)[:3000], flush=True)
    print("EDGE DONE", flush=True)


if __name__ == "__main__":
    main()
