"""What sets apart the cells FAIB's CHM leaves empty that ours fills (README.md, "Closer to FAIB",
water). Runs on a VM with `rs_tile` built; only figures come back.

    python3 water_probe.py OUT --centres 092L072444,092O073423,093B062211

For each centre sheet: FAIB's ZIP and the LidarBC file (as `closer_job.py` fetches them), the
engine's CHM with its defaults, then every return of the file put in FAIB's 1 m cells. For the cells
only ours fills (inside the tile), the cells both fill within 30 m of them (the shore) and the cells
both fill further away, it reports each cell measure's spread (returns, ground returns, classes,
intensity, single returns, flags, scan angle, flight lines) and, for each measure, the threshold that
best tells "only ours" from "shore": how many of each it gets right. Also how many of each kind lie
in the Freshwater Atlas's lakes, rivers and wetlands, and whether FAIB's bare earth is filled there.
Writes OUT/<centre>_water.json.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(1, str(HERE.parent))
import area_rs_job as ar  # noqa: E402
import closer_job as cj  # noqa: E402
from reproject import to_bc_albers  # noqa: E402

WORK = Path("/content/water")
FWA = ("WHSE_BASEMAPPING.FWA_LAKES_POLY", "WHSE_BASEMAPPING.FWA_RIVERS_POLY", "WHSE_BASEMAPPING.FWA_WETLANDS_POLY")


def fwa_masks(tr, h, w) -> dict:
    from rasterio.features import rasterize
    from shapely.geometry import shape

    x0, y1 = tr.c, tr.f
    out = {}
    for layer in FWA:
        q = {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeName": layer, "outputFormat": "json",
             "srsName": "EPSG:3005", "propertyName": "GEOMETRY",
             "CQL_FILTER": f"BBOX(GEOMETRY,{x0},{y1 - h},{x0 + w},{y1},'EPSG:3005')"}
        try:
            js = json.load(urllib.request.urlopen("https://openmaps.gov.bc.ca/geo/pub/wfs?" + urllib.parse.urlencode(q), timeout=180))
            geoms = [shape(f["geometry"]) for f in js["features"]]
            out[layer.split(".")[1]] = rasterize([(g, 1) for g in geoms], out_shape=(h, w), transform=tr, fill=0).astype(bool) if geoms else np.zeros((h, w), bool)
        except Exception as e:  # a failed layer is not read, never empty
            print(layer, "not read", e, flush=True)
    return out


def cell_measures(laz: Path, tr, h, w) -> dict:
    import laspy

    zone = int(re.search(r"utm(\d+)_", laz.name).group(1))
    las = laspy.read(laz)
    x, y = to_bc_albers(np, np.asarray(las.x), np.asarray(las.y), zone)
    col = np.floor(x - tr.c).astype(np.int64)
    row = np.floor(tr.f - y).astype(np.int64)
    ok = (col >= 0) & (col < w) & (row >= 0) & (row < h)
    cls = np.asarray(las.classification)
    noise = (cls == 7) | (cls == 18)
    ok &= ~noise
    idx = row[ok] * w + col[ok]
    n = h * w

    def count(sel=None):
        return np.bincount(idx if sel is None else idx[sel[ok]], minlength=n).astype(np.float64)

    def mean(v):
        s = np.bincount(idx, weights=np.asarray(v, np.float64)[ok], minlength=n)
        with np.errstate(invalid="ignore", divide="ignore"):
            return s / count()

    m = {"returns": count(), "ground": count(cls == 2), "unclassified": count(cls == 1)}
    for k in sorted(set(np.unique(cls[ok]).tolist()) - {1, 2}):
        m[f"class_{k}"] = count(cls == k)
    m["intensity"] = mean(las.intensity)
    rn, nr = np.asarray(las.return_number), np.asarray(las.number_of_returns)
    m["single"] = count(nr == 1)
    m["last_of_many"] = count((rn == nr) & (nr > 1))
    for flag in ("synthetic", "key_point", "withheld", "overlap"):
        try:
            m[flag] = count(np.asarray(getattr(las, flag)).astype(bool))
        except Exception:
            pass
    try:
        m["scan_angle"] = mean(np.abs(np.asarray(las.scan_angle, np.float64)))
    except Exception:
        m["scan_angle"] = mean(np.abs(np.asarray(las.scan_angle_rank, np.float64)))
    ps = np.asarray(las.point_source_id)[ok]
    pairs = np.unique(idx.astype(np.int64) * 65536 + ps)
    m["flight_lines"] = np.bincount((pairs // 65536).astype(np.int64), minlength=n).astype(np.float64)
    ret = m["returns"]
    with np.errstate(invalid="ignore", divide="ignore"):
        m["ground_share"] = m["ground"] / ret
        m["single_share"] = m["single"] / ret
    return {k: v.reshape(h, w) for k, v in m.items()}


def spread(v: np.ndarray) -> dict:
    v = v[np.isfinite(v)]
    if not v.size:
        return {}
    return {"n": int(v.size), **{f"p{q}": round(float(np.percentile(v, q)), 3) for q in (5, 25, 50, 75, 95)}, "mean": round(float(v.mean()), 3)}


def best_threshold(a: np.ndarray, b: np.ndarray) -> dict:
    """The one threshold on a measure that best tells set a (only ours) from set b (shore)."""
    a, b = a[np.isfinite(a)], b[np.isfinite(b)]
    if not a.size or not b.size:
        return {}
    cuts = np.unique(np.percentile(np.concatenate([a, b]), np.linspace(0, 100, 201)))
    best = None
    for c in cuts:
        for side in ("below", "above"):
            ra = (a <= c).mean() if side == "below" else (a > c).mean()
            rb = (b > c).mean() if side == "below" else (b <= c).mean()
            score = (ra + rb) / 2
            if best is None or score > best["balanced"]:
                best = {"cut": round(float(c), 3), "only_ours_when": side, "only_ours_right": round(float(ra), 4), "shore_right": round(float(rb), 4), "balanced": round(float(score), 4)}
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    ap.add_argument("--centres", required=True)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(exist_ok=True)
    ar.WORK = WORK
    import rasterio
    from scipy import ndimage

    for centre in a.centres.split(","):
        tiles = ar.choose(1, centre)
        if not tiles or tiles[0]["sheet"] != centre:
            print(centre, "not found", flush=True)
            continue
        t = tiles[0]
        d = WORK / centre
        d.mkdir(exist_ok=True)
        ar.fetch(t["zip"], d / "faib.zip")
        with zipfile.ZipFile(d / "faib.zip") as zf:
            name = next(n for n in zf.namelist() if "bem_chm" in n and n.endswith(".tif"))
            zf.extract(name, d)
        ref = str(d / name)
        laz = d / Path(t["laz"]).name
        ar.fetch(t["laz"], laz)
        g = ",".join(str(v) for v in ar.grid_of(ref))
        cj.run(f"{cj.BIN} {laz} {d / 'now'} {cj.COMMON} --grid {g}", {"NOW": "1"})
        with rasterio.open(ref) as s:
            fbem, fchm = s.read().astype(np.float64)
            h, w, tr = s.height, s.width, s.transform
        inside = cj.footprint(laz, tr, (h, w))
        ours = np.fromfile(d / "now" / "chm.f32", "<f4").reshape(h, w)
        o_has, f_has = ~np.isnan(ours), ~np.isnan(fchm)
        only = o_has & ~f_has & inside
        near = ndimage.binary_dilation(only, iterations=30)
        shore = o_has & f_has & inside & near
        away = o_has & f_has & inside & ~near
        sets = {"only_ours": only, "shore": shore, "away": away}
        meas = cell_measures(laz, tr, h, w)
        meas["our_chm"] = ours.astype(np.float64)
        res = {"centre": centre, "cells": {k: int(v.sum()) for k, v in sets.items()},
               "faib_bem_filled_share": {k: round(float((v & ~np.isnan(fbem)).sum() / max(v.sum(), 1)), 4) for k, v in sets.items()},
               "measures": {k: {s: spread(v[m]) for s, m in sets.items()} for k, v in meas.items()},
               "separates": {k: best_threshold(v[only], v[shore]) for k, v in meas.items()}}
        fwa = fwa_masks(tr, h, w)
        res["fwa"] = {layer: {s: int((m & mk).sum()) for s, m in sets.items()} | {"faib_filled": int((mk & f_has & inside).sum()), "cells": int((mk & inside).sum())}
                      for layer, mk in fwa.items()}
        (a.out / f"{centre}_water.json").write_text(json.dumps(res, indent=1))
        top = sorted(res["separates"].items(), key=lambda kv: -kv[1].get("balanced", 0))[:6]
        print(centre, res["cells"], json.dumps(top), flush=True)
        laz.unlink(missing_ok=True)
    print("WATER DONE", flush=True)


if __name__ == "__main__":
    os.environ.setdefault("PYTHONUNBUFFERED", "1")
    main()
