"""How long PGMaps would take to make FAIB's 1 m canopy height model for an area, from LidarBC.

Reads an area (any file GDAL opens: a shapefile, GeoPackage, GeoJSON), asks LidarBC's public tile
index for the point-cloud tiles that touch each polygon, keeps the newest flight on each 1:2,500 map
sheet, and reads each file's size (HEAD) and LAS header (the first 375 bytes, by range request) for
its exact point count. Nothing is downloaded in full. With `--faib-index`, each sheet is matched to
FAIB's Provincial Lidar Forest Information Product Index for its status.

Time is the measured rate (seconds per million returns, `RATES`) times the area's returns.

    python3 -I scripts/lidar/area-estimate/area_estimate.py AREA.shp OUT_DIR \
        [--faib-index FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX_<date>.shp]

Writes OUT_DIR/tiles.csv (one row per sheet), OUT_DIR/summary.json (the figures the proposal quotes)
and OUT_DIR/chart_rows.json (the rows `charts/area-returns-by-year.widget.tsx` draws). Keep OUT_DIR
outside the repository when the area file is someone else's: their polygons and tile list stay with
them. Needs geopandas and pyogrio. See README.md.
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import os
import struct
import urllib.parse
import urllib.request
from pathlib import Path

os.environ.setdefault("SHAPE_RESTORE_SHX", "YES")  # shapefiles shared without their .shx

import geopandas as gpd  # noqa: E402
import pandas as pd  # noqa: E402

INDEX = "https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/4/query"
FIELDS = "OBJECTID,filename,maptile,year,density,s3Url"
ALBERS = 3005

# Seconds per million returns for FAIB's 1 m p2r CHM from raw LAZ, measured 3 December 2026
# (docs/research/lidar-chm-methods-and-sources-2026-12-03.md, "How fast"; docs/lidar-tile-chm.md,
# "Speed"). The first six are one 28.06-million-return tile (LidarBC 083D047 2.3.4) on an NVIDIA
# Tesla T4 (16 GB) with 2 vCPUs of a 2.0 GHz Xeon and 12.7 GB, median of three runs.
RATES = {
    "PGMaps, one T4 GPU": 28.4 / 28.06,
    "PGMaps, CPU triangulation": 73.1 / 28.06,
    "lasR, 2 CPUs": 75.6 / 28.06,
    "WhiteboxTools, 2 CPUs": 88.8 / 28.06,
    "lidR, 2 CPUs, CHM only": 105.7 / 28.06,
    "PDAL, 2 CPUs": 265.1 / 28.06,
    # The Rust engine (scripts/lidar/speed/rs_tile, chart_job.sh, 7 December 2026) on the same tile and
    # the same T4 VM type, bare earth and CHM on the tile's own UTM grid, medians of 3 runs by its own
    # clock (docs/research/lidar-pipeline-speed-2026-12-06.md, The GPU path).
    "PGMaps Rust engine, one T4 GPU": 16.88 / 28.06,
    "PGMaps Rust engine, 2 CPUs": 23.66 / 28.06,
    # Chrome, one worker, 4 vCPUs of a 2.1 GHz Xeon: three 083D047 tiles, 107.37 million returns,
    # 237.15 s by the tiles' own records (65 + 58 + 114 s), after a 70 s edge pass.
    "PGMaps in Chrome, one 4-core machine": 237.15 / 107.37,
    # CHM, bare earth and slope from raw LAZ by scripts/lidar/area-run, on Colab (docs/lidar-area-run.md):
    # the whole Eaglet area (BCTS PG, 122 tiles, 14,712.58 million returns, flown 2024-25) on an NVIDIA
    # L4 with 12 vCPUs and 53 GB, 3,188.0 s of processing; and its median tile (093J010 3.3.1, 107.86
    # million returns) on a T4 VM (2 vCPUs) in 93.06 s. Downloading is not included: with three tiles
    # fetched at once the Eaglet run took 5,394 s, 0.367 s per million returns.
    "PGMaps area run, one L4 GPU, CHM + bare earth + slope": 3188.0 / 14712.58,
    "PGMaps area run, one T4 GPU, CHM + bare earth + slope": 93.06 / 107.86,
}
EDGE_FACTOR = (237.15 + 70) / 237.15  # the edge pass: each tile's borders read once more
GPU_COUNTS = (1, 2, 4, 8, 16, 32)


def esri_polygon(geom) -> str:
    parts = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    rings = []
    for p in parts:
        rings.append([list(c) for c in p.exterior.coords])
        rings.extend([list(c) for c in hole.coords] for hole in p.interiors)
    return json.dumps({"rings": rings, "spatialReference": {"wkid": ALBERS}})


def tiles_touching(area: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Every LidarBC point-cloud file whose footprint touches a polygon, paged 1,000 at a time."""
    found = {}
    for geom in area.geometry:
        if geom is None or geom.is_empty:
            continue
        offset = 0
        while True:
            data = {
                "f": "geojson", "where": "1=1", "geometry": esri_polygon(geom.simplify(10)),
                "geometryType": "esriGeometryPolygon", "inSR": ALBERS, "outSR": ALBERS,
                "spatialRel": "esriSpatialRelIntersects", "outFields": FIELDS,
                "resultOffset": offset, "resultRecordCount": 1000, "orderByFields": "OBJECTID",
            }
            request = urllib.request.Request(INDEX, data=urllib.parse.urlencode(data).encode())
            with urllib.request.urlopen(request, timeout=300) as response:
                features = json.load(response).get("features", [])
            for f in features:
                found.setdefault(f["properties"]["OBJECTID"], f)
            if len(features) < 1000:
                break
            offset += 1000
    if not found:
        raise SystemExit("LidarBC lists no point-cloud tiles under this area")
    return gpd.GeoDataFrame.from_features(list(found.values()), crs=ALBERS)


def every_tile() -> pd.DataFrame:
    """Every LidarBC point-cloud file in the index (attributes only), paged 1,000 at a time."""
    rows, offset = [], 0
    while True:
        data = {"f": "json", "where": "1=1", "outFields": FIELDS, "returnGeometry": "false",
                "resultOffset": offset, "resultRecordCount": 1000, "orderByFields": "OBJECTID"}
        request = urllib.request.Request(INDEX, data=urllib.parse.urlencode(data).encode())
        with urllib.request.urlopen(request, timeout=300) as response:
            features = json.load(response).get("features", [])
        rows.extend(f["attributes"] for f in features)
        if len(features) < 1000:
            break
        offset += 1000
    return pd.DataFrame(rows).drop_duplicates("OBJECTID")


def read_file_facts(url: str) -> dict:
    """The file's length and its LAS header's point count, without downloading it."""
    error = ""
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=60) as r:
                size = int(r.headers.get("Content-Length", -1))
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Range": "bytes=0-374"}), timeout=60) as r:
                head = r.read()
            if head[:4] != b"LASF":
                raise ValueError("not a LAS/LAZ file")
            minor, point_format = head[25], head[104] & 0x3F
            legacy = struct.unpack_from("<I", head, 107)[0]
            points = struct.unpack_from("<Q", head, 247)[0] if minor >= 4 else legacy
            return {"bytes": size, "points": points or legacy, "point_format": point_format}
        except Exception as e:  # noqa: BLE001 - retried, then reported
            error = str(e)
    return {"error": error}


def faib_status(sheets: pd.Series, index_path: str) -> pd.Series:
    """FAIB's status for each sheet: faib_complete wins where a sheet has several records."""
    index = gpd.read_file(index_path, columns=["map_tile", "status"], ignore_geometry=True)
    status = index.groupby("map_tile").status.agg(
        lambda s: "faib_complete" if (s == "faib_complete").any() else s.iloc[0])
    return sheets.str.replace("_", "").str.upper().map(status).fillna("not in index")


GROUPS = {"faib_complete": "complete", "faib_qa": "qa", "analysis_ready": "waiting",
          "received_complete": "waiting", "not in index": "none"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("area", help="polygons of the area (any format GDAL opens), or 'province' for every tile")
    parser.add_argument("out", help="output folder (outside the repository for someone else's area)")
    parser.add_argument("--faib-index", help="FAIB's product index shapefile, for each sheet's status")
    parser.add_argument("--workers", type=int, default=8, help="HEAD and header reads at once")
    args = parser.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    province = args.area == "province"
    if province:
        area = whole = None
        tiles = every_tile()
    else:
        area = gpd.read_file(args.area).to_crs(ALBERS)
        whole = area.union_all()
        tiles = tiles_touching(area)
    newest = tiles.sort_values("year").groupby("maptile").tail(1).copy()
    print(f"{len(tiles)} files on {len(newest)} sheets; reading sizes and headers", flush=True)

    with cf.ThreadPoolExecutor(args.workers) as pool:
        facts = list(pool.map(read_file_facts, newest.s3Url))
    failed = [f["error"] for f in facts if "error" in f]
    if failed and not province:
        raise SystemExit(f"{len(failed)} files could not be read, e.g. {failed[0]}")
    # province-wide, a file that cannot be read is counted and left out, never guessed
    unread = [u for u, f in zip(newest.s3Url, facts) if "error" in f]
    newest["bytes"] = [f.get("bytes") for f in facts]
    newest["points"] = [f.get("points") for f in facts]
    newest["point_format"] = [f.get("point_format") for f in facts]
    newest = newest[newest.points.notna()].copy()
    newest["points"] = newest.points.astype("int64")
    newest["bytes"] = newest.bytes.astype("int64")
    if not province:
        newest["share_inside"] = newest.geometry.intersection(whole).area / newest.geometry.area
    if args.faib_index:
        newest["faib"] = faib_status(newest.maptile, args.faib_index)

    returns_m = newest.points.sum() / 1e6
    hours = {name: round(returns_m * rate / 3600, 1) for name, rate in RATES.items()}
    gpu = RATES["PGMaps, one T4 GPU"]
    summary = {} if province else {
        "area_polygons": len(area),
        "area_ha": round(whole.area / 1e4),
        "lidar_ha": round(newest.union_all().intersection(whole).area / 1e4),
        "share_of_tile_area_inside": round(
            (newest.share_inside * newest.geometry.area).sum() / newest.geometry.area.sum(), 3),
    }
    summary |= {
        "files_touching": len(tiles),
        "files_unread": len(unread),
        "sheets": len(newest),
        "terabytes": round(newest.bytes.sum() / 1e12, 3),
        "returns_billion": round(returns_m / 1e3, 2),
        "median_returns_million": round(newest.points.median() / 1e6, 1),
        "largest_returns_million": round(newest.points.max() / 1e6, 1),
        "tiles_over_150_million": int((newest.points > 150e6).sum()),
        "rates_s_per_million": {k: round(v, 3) for k, v in RATES.items()},
        "hours": hours,
        "t4_hours_by_gpus": {n: {"chm": round(returns_m * gpu / 3600 / n, 1),
                                 "edges_joined": round(returns_m * gpu * EDGE_FACTOR / 3600 / n, 1)}
                             for n in GPU_COUNTS},
        "by_year": newest.groupby("year").agg(
            sheets=("points", "size"), returns_billion=("points", lambda p: round(p.sum() / 1e9, 2)),
            gigabytes=("bytes", lambda b: round(b.sum() / 1e9, 1))).reset_index().to_dict("records"),
    }
    if args.faib_index:
        summary["faib_status"] = newest.groupby("faib").agg(
            sheets=("points", "size"), returns_billion=("points", lambda p: round(p.sum() / 1e9, 2)),
            t4_hours=("points", lambda p: round(p.sum() / 1e6 * gpu / 3600, 1))).reset_index().to_dict("records")
        grouped = newest.assign(grp=newest.faib.map(GROUPS)).groupby(["year", "grp"])
        rows = [{"year": str(y), "grp": g, "tiles": int(len(d)), "g": round(d.points.sum() / 1e9, 2)}
                for (y, g), d in grouped]
        (out / "chart_rows.json").write_text(json.dumps(rows, indent=1))

    newest.drop(columns="geometry", errors="ignore").to_csv(out / "tiles.csv", index=False)
    if unread:
        (out / "unread.txt").write_text("\n".join(unread))
    (out / "summary.json").write_text(json.dumps(summary, indent=1, default=int))
    print(json.dumps({k: summary[k] for k in ("sheets", "terabytes", "returns_billion", "hours")}, indent=1))


if __name__ == "__main__":
    main()
