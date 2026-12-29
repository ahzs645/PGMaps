"""The CHM summarised to the VRI polygons of a tile (test 5): the step that updates leading-species
height (`PROJ_HEIGHT_1`) in FAIB's Tier 1, measured for every candidate statistic, from our CHM and
from FAIB's own.

    python3 -I vri_summary.py <our bem_chm.tif> <FAIB bem_chm.tif> <our treetops.shp> <out dir>

FAIB's delivery specification (Lidar Enhanced Forest Inventory Product Delivery Specifications,
v2.1.4, June 2025) says only that leading-species height is taken from the CHM and written to
`PROJ_HT1`, by "generalization statistics" or rules using crown closure, age and cover pattern. It
names no statistic, so each is made and set beside the inventory's own `PROJ_HEIGHT_1`:

- the mean, 75th, 90th, 95th and 99th percentile of the CHM over the polygon's cells of 2 m or more;
- the mean and 75th percentile of the treetops' heights in the polygon.

The VRI (rank 1 layer, `WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY`) is read live from DataBC's
WFS for the tile's box, with only the fields used. A polygon is kept when it is treed (BCLCS level 2
`T`), has a projected height, and lies 80 % or more inside the tile. Writes `polygons.csv` (one row
per polygon: id, area, inventory height, age, each statistic from our CHM and from FAIB's) and
`vri_summary.json` (agreement of each statistic with the inventory height, the difference our CHM
makes against FAIB's, and the time the summary takes).
"""

import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from rasterio import features

WFS = "https://openmaps.gov.bc.ca/geo/pub/wfs"
FIELDS = "FEATURE_ID,PROJ_HEIGHT_1,PROJ_AGE_1,SPECIES_CD_1,CROWN_CLOSURE,BCLCS_LEVEL_2,PROJECTED_DATE,GEOMETRY"
STATS = ["mean", "p75", "p90", "p95", "p99", "tt_mean", "tt_p75"]


def read_vri(bounds):
    x0, y0, x1, y1 = bounds
    params = {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "outputFormat": "application/json",
              "typeNames": "pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY", "srsName": "EPSG:3005", "propertyName": FIELDS,
              "CQL_FILTER": f"BBOX(GEOMETRY,{x0},{y0},{x1},{y1},'EPSG:3005')", "count": "10000"}
    with urllib.request.urlopen(f"{WFS}?{urllib.parse.urlencode(params)}", timeout=300) as r:
        return gpd.read_file(r)


def polygon_stats(chm, ids, n, tt_ids, tt_h):
    """Each statistic for polygons 1..n, from the CHM cells of 2 m or more and the treetops."""
    keep = (ids > 0) & ~np.isnan(chm) & (chm >= 2.0)
    pid, v = ids[keep], chm[keep]
    order = np.lexsort((v, pid))
    pid, v = pid[order], v[order]
    bounds = np.searchsorted(pid, np.arange(1, n + 2))
    out = {k: np.full(n, np.nan) for k in STATS}
    tord = np.lexsort((tt_h, tt_ids))
    tid, th = tt_ids[tord], tt_h[tord]
    tb = np.searchsorted(tid, np.arange(1, n + 2))
    for i in range(n):
        seg = v[bounds[i]:bounds[i + 1]]
        if seg.size:
            out["mean"][i] = seg.mean()
            for q in (75, 90, 95, 99):
                out[f"p{q}"][i] = np.percentile(seg, q)
        ts = th[tb[i]:tb[i + 1]]
        if ts.size:
            out["tt_mean"][i] = ts.mean()
            out["tt_p75"][i] = np.percentile(ts, 75)
    return out


def agree(a, b):
    ok = ~np.isnan(a) & ~np.isnan(b)
    if ok.sum() < 3:
        return {"polygons": int(ok.sum())}
    d = a[ok] - b[ok]
    return {"polygons": int(ok.sum()), "bias_m": round(float(d.mean()), 2), "mae_m": round(float(np.abs(d).mean()), 2),
            "r": round(float(np.corrcoef(a[ok], b[ok])[0, 1]), 3)}


def main():
    ours_path, faib_path, tt_path, out = sys.argv[1], sys.argv[2], sys.argv[3], Path(sys.argv[4])
    out.mkdir(parents=True, exist_ok=True)
    t = {}
    with rasterio.open(ours_path) as s:
        ours = s.read(2).astype(np.float64)
        transform, shape, bounds = s.transform, (s.height, s.width), s.bounds
    with rasterio.open(faib_path) as s:
        faib = s.read(2).astype(np.float64)
    t0 = time.time()
    vri = read_vri(bounds)
    t["vri_read_s"] = round(time.time() - t0, 2)
    t0 = time.time()
    from shapely.geometry import box

    tile = box(*bounds)
    vri = vri[(vri.BCLCS_LEVEL_2 == "T") & vri.PROJ_HEIGHT_1.notna()].copy()
    vri["area_ha"] = vri.geometry.area / 1e4
    vri["inside"] = vri.geometry.intersection(tile).area / vri.geometry.area
    vri = vri[vri.inside >= 0.8].reset_index(drop=True)
    n = len(vri)
    ids = features.rasterize(((g, i + 1) for i, g in enumerate(vri.geometry)), out_shape=shape, transform=transform, fill=0, dtype="int32")
    tt = gpd.read_file(tt_path)
    rows = np.floor((tt.geometry.y.to_numpy() - transform.f) / transform.e).astype(int)
    cols = np.floor((tt.geometry.x.to_numpy() - transform.c) / transform.a).astype(int)
    inside = (rows >= 0) & (rows < shape[0]) & (cols >= 0) & (cols < shape[1])
    tt_ids = np.zeros(len(tt), np.int32)
    tt_ids[inside] = ids[rows[inside], cols[inside]]
    tt_h = tt.CHM.to_numpy().astype(np.float64)
    ours_s = polygon_stats(ours, ids, n, tt_ids, tt_h)
    t["summary_s"] = round(time.time() - t0, 2)
    faib_s = polygon_stats(faib, ids, n, tt_ids, tt_h)
    inv = vri.PROJ_HEIGHT_1.to_numpy().astype(np.float64)
    table = vri[["FEATURE_ID", "area_ha", "PROJ_HEIGHT_1", "PROJ_AGE_1", "SPECIES_CD_1", "CROWN_CLOSURE", "PROJECTED_DATE"]].copy()
    for k in STATS:
        table[f"ours_{k}"] = ours_s[k].round(2)
        table[f"faib_{k}"] = faib_s[k].round(2)
    table.to_csv(out / "polygons.csv", index=False)
    result = {
        "polygons": n, "treed_area_ha": round(float(vri.area_ha.sum()), 1),
        "projected_dates": sorted({str(d)[:10] for d in vri.PROJECTED_DATE.dropna()})[-3:],
        "ours_vs_inventory": {k: agree(ours_s[k], inv) for k in STATS},
        "ours_vs_faib_chm": {k: agree(ours_s[k], faib_s[k]) for k in STATS},
        "timings_s": t,
    }
    (out / "vri_summary.json").write_text(json.dumps(result, indent=1))
    print(json.dumps(result))


if __name__ == "__main__":
    main()
