"""Chooses the tiles for the FAIB-standard and speed tests (README.md), on the VM: nothing comes back
but counts and the chosen sheets.

    python3 pick_tiles.py OUT_DIR [--sample 3000] [--densest 2500] [--faib 24] [--workers 48]

1. Reads every LidarBC point-cloud file in LidarBC's public index (attributes only).
2. Reads the LAS header (375 bytes by range request) of a random sample of the newest file on each
   sheet, for the province's spread of returns a tile, and of the densest files by the index's
   `density`, where the largest tiles are. Writes `largest.csv` (the 40 largest found, with their
   URLs) and `sizes.json` (the sample's percentiles and the share of tiles above each size).
3. Reads FAIB's Provincial Lidar Forest Information Product Index (only `map_tile`, `status`, `file`
   and the per-tile summary columns: the index also names staff, and those fields are never read),
   joins each `faib_complete` sheet to its LidarBC file by sheet and flight dates, and picks
   `--faib` sheets spread over flight year, the index's density, the tile's mean canopy height and
   its BEC zone (the BEC map at the sheet's centre, from DataBC's WFS). Writes `faib_pick.csv`
   (sheet, LidarBC URL, FAIB ZIP URL, year, density, points, canopy height, BEC zone).

The sheets are public LidarBC sheets; keep OUT_DIR outside the repository all the same.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import io
import json
import random
import re
import struct
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd

INDEX = "https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/4/query"
FIELDS = "OBJECTID,filename,maptile,year,density,s3Url"
FAIB = "https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution"
FAIB_INDEX = f"{FAIB}/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip"
# the only index columns read: never the processing or QA staff fields
FAIB_COLUMNS = ["map_tile", "status", "file", "chmavg_mu", "chmmax_mu", "covgap_mu"]
BEC_WFS = "https://openmaps.gov.bc.ca/geo/pub/wfs"


def every_tile() -> pd.DataFrame:
    rows, offset = [], 0
    while True:
        data = {"f": "json", "where": "1=1", "outFields": FIELDS, "returnGeometry": "false",
                "resultOffset": offset, "resultRecordCount": 1000, "orderByFields": "OBJECTID"}
        req = urllib.request.Request(INDEX, data=urllib.parse.urlencode(data).encode())
        with urllib.request.urlopen(req, timeout=300) as r:
            feats = json.load(r).get("features", [])
        rows.extend(f["attributes"] for f in feats)
        if len(feats) < 1000:
            break
        offset += 1000
    return pd.DataFrame(rows).drop_duplicates("OBJECTID")


def header(url: str) -> dict:
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=60) as r:
                size = int(r.headers.get("Content-Length", -1))
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Range": "bytes=0-374"}), timeout=60) as r:
                head = r.read()
            if head[:4] != b"LASF":
                return {}
            legacy = struct.unpack_from("<I", head, 107)[0]
            points = struct.unpack_from("<Q", head, 247)[0] if head[25] >= 4 else legacy
            return {"bytes": size, "points": points or legacy, "format": head[104] & 0x3F}
        except Exception:  # noqa: BLE001 - retried, then left out and counted
            pass
    return {}


def read_headers(df: pd.DataFrame, workers: int) -> pd.DataFrame:
    with cf.ThreadPoolExecutor(workers) as ex:
        facts = list(ex.map(header, df.s3Url))
    out = df.copy()
    out["bytes"] = [f.get("bytes") for f in facts]
    out["points"] = [f.get("points") for f in facts]
    return out


def sheet_of(maptile: str, filename: str) -> str:
    """LidarBC's `bc_092k004_2_1_1_...` as FAIB's `092K004211`."""
    m = re.match(r"bc_(\d{3}[a-z]\d{3})_(\d)_(\d)_(\d)", filename)
    return (m.group(1) + m.group(2) + m.group(3) + m.group(4)).upper() if m else ""


def dates_of(name: str) -> str:
    m = re.findall(r"_(\d{8})_(\d{8})", name or "")
    return "_".join(m[0]) if m else ""


def bec_zone(x: float, y: float) -> str:
    params = {"service": "WFS", "version": "2.0.0", "request": "GetFeature", "outputFormat": "application/json",
              "typeNames": "pub:WHSE_FOREST_VEGETATION.BEC_BIOGEOCLIMATIC_POLY", "count": "1",
              "propertyName": "ZONE,SUBZONE", "srsName": "EPSG:3005",
              "CQL_FILTER": f"INTERSECTS(GEOMETRY, SRID=3005;POINT({x:.1f} {y:.1f}))"}
    try:
        with urllib.request.urlopen(f"{BEC_WFS}?{urllib.parse.urlencode(params)}", timeout=60) as r:
            feats = json.load(r).get("features", [])
        return feats[0]["properties"]["ZONE"] if feats else ""
    except Exception:  # noqa: BLE001 - a zone not read stays blank, never guessed
        return ""


def main():
    p = argparse.ArgumentParser()
    p.add_argument("out")
    p.add_argument("--sample", type=int, default=3000)
    p.add_argument("--densest", type=int, default=2500)
    p.add_argument("--faib", type=int, default=24)
    p.add_argument("--workers", type=int, default=48)
    a = p.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(20261208)

    tiles = every_tile()
    tiles = tiles[tiles.filename.str.endswith(".laz", na=False)]
    tiles["sheet"] = [sheet_of(m or "", f) for m, f in zip(tiles.maptile, tiles.filename)]
    newest = tiles.sort_values("year").groupby("sheet").tail(1)
    print("files", len(tiles), "sheets", len(newest), flush=True)

    sample = read_headers(newest.sample(min(a.sample, len(newest)), random_state=1), a.workers).dropna(subset=["points"])
    densest = read_headers(tiles.sort_values("density", ascending=False).head(a.densest), a.workers).dropna(subset=["points"])
    pts = sample.points.astype(float) / 1e6
    sizes = {
        "sheets": len(newest), "sampled": len(sample),
        "percentiles_million": {q: round(float(np.percentile(pts, q)), 1) for q in (50, 90, 99, 99.9, 100)},
        "share_above_million": {m: round(float((pts > m).mean()), 4) for m in (100, 150, 200, 250, 300, 400)},
        "bytes_per_return_median": round(float((sample.bytes / sample.points).median()), 2),
        "densest_read": len(densest),
    }
    biggest = pd.concat([sample, densest]).drop_duplicates("OBJECTID").sort_values("points", ascending=False).head(40)
    biggest[["sheet", "year", "density", "points", "bytes", "s3Url"]].to_csv(out / "largest.csv", index=False)
    sizes["largest_million"] = [round(v / 1e6, 1) for v in biggest.points.head(10)]
    (out / "sizes.json").write_text(json.dumps(sizes, indent=1))
    print("sizes", json.dumps(sizes), flush=True)

    raw = urllib.request.urlopen(FAIB_INDEX, timeout=600).read()
    zdir = out / "faib_index"
    zipfile.ZipFile(io.BytesIO(raw)).extractall(zdir)
    shp = next(zdir.rglob("*.shp"))
    cols = gpd.read_file(shp, rows=1).columns
    print("faib index columns", [c for c in cols if c.lower() in {c2.lower() for c2 in FAIB_COLUMNS}], flush=True)
    keep = [c for c in cols if c.lower() in {c2.lower() for c2 in FAIB_COLUMNS}]
    faib = gpd.read_file(shp, columns=keep)
    faib.columns = [c.lower() if c != "geometry" else c for c in faib.columns]
    done = faib[faib.status == "faib_complete"].copy()
    cent = done.geometry.to_crs(3005).centroid
    done["cx"], done["cy"] = cent.x, cent.y
    done["dates"] = done["file"].map(dates_of)
    tiles["dates"] = tiles.filename.map(dates_of)
    joined = done.drop(columns="geometry").merge(tiles[["sheet", "dates", "year", "density", "s3Url", "filename"]],
                                                 left_on=["map_tile", "dates"], right_on=["sheet", "dates"])
    print("faib complete", len(done), "joined to a LidarBC file", len(joined), flush=True)
    joined["dens_class"] = pd.qcut(joined.density.astype(float).rank(method="first"), 3, labels=["low", "mid", "high"])
    joined["ht_class"] = pd.qcut(joined.chmavg_mu.astype(float).rank(method="first"), 3, labels=["short", "mid", "tall"])
    # a pool spread over the strata, then BEC zones read for the pool only
    pool = joined.groupby(["year", "dens_class", "ht_class"], observed=True).apply(
        lambda g: g.sample(min(len(g), 6), random_state=rng.randint(0, 10**6))).reset_index(drop=True)
    with cf.ThreadPoolExecutor(16) as ex:
        pool["bec"] = list(ex.map(lambda xy: bec_zone(*xy), zip(pool.cx, pool.cy)))
    # greedy: each pick the candidate adding the most new (year, density, height, zone) values
    seen: dict[str, set] = {k: set() for k in ("year", "dens_class", "ht_class", "bec")}
    picks = []
    left = pool.sample(frac=1, random_state=2).to_dict("records")
    while left and len(picks) < a.faib:
        best = max(left, key=lambda r: sum(r[k] not in seen[k] for k in seen) + (r["bec"] != "") * 0.5)
        left.remove(best)
        picks.append(best)
        for k in seen:
            seen[k].add(best[k])
    pick = pd.DataFrame(picks)
    pick["faib_zip"] = [f"{FAIB}/bc_{s}_xli_bcalb_{d}_FAIB.zip" for s, d in zip(pick.map_tile, pick.dates)]
    pick = read_headers(pick, a.workers)
    pick[["map_tile", "filename", "year", "density", "points", "chmavg_mu", "bec", "dens_class", "ht_class",
          "s3Url", "faib_zip"]].to_csv(out / "faib_pick.csv", index=False)
    print("faib pick", json.dumps({
        "picked": len(pick), "years": pick.year.value_counts().to_dict(),
        "bec": pick.bec.value_counts().to_dict(), "points_million": [round(v / 1e6, 1) for v in pick.points.fillna(0)]}), flush=True)


if __name__ == "__main__":
    main()
