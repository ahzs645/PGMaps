"""Our products against FAIB's own files for one tile: the files' layout, the bare earth and CHM cell
by cell, the 60 metric bands and the treetops.

    python3 -I compare_products.py <our dir> <FAIB dir> <name> <out.json>

- **Layout**: each property a reader sees (CRS, size, transform, data type, tiling, compression,
  predictor, no-data, overviews, band names), ours beside FAIB's, and whether they match.
- **Bare earth and CHM**: on the cells both fill, the share within 0.5 cm ("identical": FAIB's
  heights are stored to the centimetre), 1, 5 and 10 cm; on all cells and on the interior (50 m in
  from the edge, where neighbours' returns do not reach), and the cells one fills and the other
  leaves empty.
- **Metrics**: each band within one rounding step (0.01 m, 0.001 for fractions, one return for
  `chm_all`; 0.1 % for the `qav` bands, which hold squares), FAIB's 0 for an empty cell, no-data only
  in the treetop bands. Counted on the cells the tile covers as FAIB's does (`chm_all` within 0.1 %:
  a tile read without its neighbours lacks returns in the cells its edge crosses, and in BC Albers
  that edge runs across the grid's rows), and on every cell one in from the grid's edge.
- **Treetops**: the share of FAIB's treetops in a 1 m cell where ours has one, and the reverse.
"""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio

EDGE_M = 50


def layout(path):
    with rasterio.open(path) as s:
        p = s.profile
        return {
            "crs": s.crs.to_wkt() if s.crs else None,
            "size": [s.width, s.height, s.count],
            "transform": [round(v, 6) for v in tuple(s.transform)[:6]],
            "dtype": p["dtype"],
            "tiled": bool(p.get("tiled")),
            "block": [p.get("blockxsize"), p.get("blockysize")],
            "compress": str(p.get("compress")),
            "predictor": p.get("predictor"),
            "nodata": "nan" if p.get("nodata") is not None and np.isnan(p["nodata"]) else p.get("nodata"),
            "interleave": p.get("interleave"),
            "overviews": s.overviews(1),
            "descriptions": list(s.descriptions),
            "bytes": Path(path).stat().st_size,
        }


def layout_match(ours, faib):
    out = {}
    for k in faib:
        if k == "bytes":
            out[k] = {"ours": ours[k], "faib": faib[k]}
        else:
            out[k] = ours[k] == faib[k] if k != "crs" else _same_crs(ours[k], faib[k])
    return out


def _same_crs(a, b):
    from pyproj import CRS

    return bool(a and b and CRS.from_wkt(a).equals(CRS.from_wkt(b)))


def surface(ours, faib, interior):
    both = ~np.isnan(ours) & ~np.isnan(faib)

    def stats(mask):
        a = np.abs(ours - faib)[mask]
        if a.size == 0:
            return {"cells": 0}
        return {"cells": int(mask.sum()), "identical": round(float((a < 0.005).mean()), 4), "within_1cm": round(float((a <= 0.01).mean()), 4),
                "within_5cm": round(float((a <= 0.05).mean()), 4), "within_10cm": round(float((a <= 0.10).mean()), 4),
                "bias_m": round(float((ours - faib)[mask].mean()), 4), "p99_abs_m": round(float(np.percentile(a, 99)), 3)}

    return {"all": stats(both), "interior": stats(both & interior), "ours_only": int((~np.isnan(ours) & np.isnan(faib)).sum()),
            "faib_only": int((np.isnan(ours) & ~np.isnan(faib)).sum())}


def step_for(band):
    if band in ("chm_all", "TTall"):
        return 1.0
    return 0.001 if band.startswith(("chm_b", "chm_vc")) or band.endswith("_gap") else 0.01


def metric_bands(ours_path, faib_path):
    with rasterio.open(ours_path) as o, rasterio.open(faib_path) as f:
        if (o.width, o.height) != (f.width, f.height) or tuple(o.transform) != tuple(f.transform):
            return {"error": "grids differ"}
        ob, fb = o.read().astype(np.float64), f.read().astype(np.float64)
        names = list(f.descriptions)
    inner = np.zeros(fb[0].shape, bool)
    inner[1:-1, 1:-1] = True
    ia = names.index("chm_all")
    full = inner & (np.abs(np.nan_to_num(ob[ia]) - fb[ia]) <= np.maximum(0.001 * fb[ia], 1.01))
    out = {"cells": {"inner": int(inner.sum()), "covered": int(full.sum())}}
    for i, band in enumerate(names):
        step = step_for(band)
        a_all, b_all = ob[i], fb[i]
        if not band.startswith("TT"):
            a_all = np.nan_to_num(a_all, nan=0.0)

        def share(mask):
            a, b = a_all[mask], b_all[mask]
            ok = (np.abs(a - b) <= step * 1.01) | (np.isnan(a) & np.isnan(b))
            if band.endswith("qav"):
                ok |= np.abs(a - b) <= 0.001 * np.abs(b)
            return round(float(ok.mean()), 4) if ok.size else None

        res = {"within_one_step": share(full), "within_one_step_inner": share(inner)}
        if band.startswith("TT"):
            res.update(cells_ours_only=int((~np.isnan(a_all) & np.isnan(b_all) & full).sum()), cells_faib_only=int((np.isnan(a_all) & ~np.isnan(b_all) & full).sum()))
        else:
            d = (a_all - b_all)[full]
            res.update(mae=float(f"{np.nanmean(np.abs(d)):.4g}") if d.size else None, bias=float(f"{np.nanmean(d):.4g}") if d.size else None)
        out[band] = res
    return out


def treetops(ours_shp, faib_shp, transform):
    import geopandas as gpd

    o, f = gpd.read_file(ours_shp), gpd.read_file(faib_shp)

    def cells(g):
        c = np.floor((g.geometry.x.to_numpy() - transform.c) / transform.a).astype(np.int64)
        r = np.floor((g.geometry.y.to_numpy() - transform.f) / transform.e).astype(np.int64)
        return set(zip(r.tolist(), c.tolist()))

    oc, fc = cells(o), cells(f)
    return {"ours": len(o), "faib": len(f), "faib_found": round(len(oc & fc) / max(len(fc), 1), 4), "ours_in_faib": round(len(oc & fc) / max(len(oc), 1), 4)}


def main():
    ours_dir, faib_dir, name, out = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
    find = lambda d, pat: next(iter(sorted(d.rglob(pat))), None)  # noqa: E731
    f_bc, f_csm, f_tt = find(faib_dir, "*bem_chm*.tif"), find(faib_dir, "*_csm_*.tif"), find(faib_dir, "*treetops*.shp")
    o_bc, o_csm, o_tt = ours_dir / f"{name}_bem_chm.tif", ours_dir / f"{name}_csm.tif", ours_dir / f"{name}_treetops.shp"
    result = {"layout": {}}
    result["layout"]["bem_chm"] = {"match": layout_match(layout(o_bc), layout(f_bc)), "faib": {k: v for k, v in layout(f_bc).items() if k != "crs"}}
    with rasterio.open(o_bc) as o, rasterio.open(f_bc) as f:
        ob, fb = o.read().astype(np.float64), f.read().astype(np.float64)
        same_grid = (o.width, o.height, tuple(o.transform)) == (f.width, f.height, tuple(f.transform))
        transform = f.transform
    if same_grid:
        h, w = fb.shape[1:]
        e = int(EDGE_M / transform.a)
        interior = np.zeros((h, w), bool)
        interior[e:-e, e:-e] = True
        fchm = fb[1][~np.isnan(fb[1])]
        result["faib_chm_on_cm_lattice"] = round(float(np.mean(np.abs(fchm * 100 - np.round(fchm * 100)) < 1e-3)), 4)
        result["bem"] = surface(ob[0], fb[0], interior)
        result["chm"] = surface(ob[1], fb[1], interior)
    else:
        result["error"] = "the 1 m grids differ"
    if o_csm.exists() and f_csm:
        result["layout"]["csm"] = {"match": layout_match(layout(o_csm), layout(f_csm))}
        result["metrics"] = metric_bands(o_csm, f_csm)
    if o_tt.exists() and f_tt:
        result["treetops"] = treetops(o_tt, f_tt, transform)
    out.write_text(json.dumps(result, indent=1))
    print(json.dumps({k: result[k] for k in ("chm", "bem", "treetops") if k in result}))


if __name__ == "__main__":
    main()
