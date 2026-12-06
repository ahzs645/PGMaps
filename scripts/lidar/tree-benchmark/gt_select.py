"""The plot search for the field check: FAIB permanent sample plots (PSPs) whose live trees are mapped,
measured within a year of a LidarBC flight over them.

    python3 gt_select.py OUT

Reads FAIB's ground plot compilations (version 3, PSP, Open Government Licence - British Columbia) from the
ministry's FTP site and LidarBC's point-cloud tile index, and writes OUT/manifest.json (one entry per plot
visit, with its plot design and the tiles round it) and OUT/trees.csv (FAIB's tree rows for those sites),
which gt_prepare.py reads. Rules, as run on 5 December 2026:

- the site's coordinates are DGPS or PPP (UTM_SOURCE), and it has a visit from 2015;
- a LidarBC tile under the site was flown within a year of one of those visits; the visit nearest a flight
  is the one used;
- at least 95% of that visit's live, standing trees carry an azimuth and distance from the plot centre;
- the tiles kept are those of the flight year nearest the visit within 60 m of the centre (a plot near a
  tile's edge takes several). The tile index lists each map sheet, not where it holds points: gt_prepare.py
  reads each tile's header and skips one whose points do not reach its plots.
"""
import csv
import io
import json
import math
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

FAIB = "https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/psp/"
TILES = ("https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/"
         "FeatureServer/4/query")
FIRST_YEAR = 2015
MAX_GAP_YEARS = 1
MAPPED_SHARE = 0.95
TILE_REACH_M = 60.0


def read_csv(name):
    with urllib.request.urlopen(FAIB + name, timeout=600) as r:
        return list(csv.DictReader(io.TextIOWrapper(r, encoding="utf-8", newline="")))


def tile_query(geometry, geometry_type):
    q = {"geometry": geometry, "geometryType": geometry_type, "inSR": 4326,
         "spatialRel": "esriSpatialRelIntersects", "outFields": "maptile,year,density,filename,s3Url",
         "returnGeometry": "false", "f": "json"}
    with urllib.request.urlopen(TILES + "?" + urllib.parse.urlencode(q), timeout=60) as r:
        return [f["attributes"] for f in json.load(r).get("features", [])]


def main(out: Path):
    out.mkdir(parents=True, exist_ok=True)
    header = {r["SITE_IDENTIFIER"]: r for r in read_csv("faib_header.csv")}
    visits = defaultdict(dict)
    for r in read_csv("faib_sample_byvisit.csv"):
        if r["MEAS_YR"]:
            visits[r["SITE_IDENTIFIER"]][r["VISIT_NUMBER"]] = r
    plots = {(r["SITE_IDENTIFIER"], r["VISIT_NUMBER"]): r for r in read_csv("faib_plot_header.csv")}

    # sites with good coordinates, a recent visit, and a flight within a year of one
    near = {}
    for s, h in header.items():
        if h["UTM_SOURCE"] not in ("DGPS", "PPP") or not h["Longitude"]:
            continue
        years = [int(v["MEAS_YR"]) for v in visits[s].values() if int(v["MEAS_YR"]) >= FIRST_YEAR]
        if not years:
            continue
        lon, lat = float(h["Longitude"]), float(h["Latitude"])
        tiles = tile_query(f"{lon},{lat}", "esriGeometryPoint")
        if tiles and min(abs(t["year"] - y) for t in tiles for y in years) <= MAX_GAP_YEARS:
            near[s] = (lon, lat, [t["year"] for t in tiles])
    print(len(near), "sites with a flight within a year of a visit", flush=True)

    # their tree rows (the tree file is 740 MB: streamed, only these sites kept)
    trees = defaultdict(list)
    with urllib.request.urlopen(FAIB + "faib_tree_detail.csv", timeout=1800) as r, \
            open(out / "trees.csv", "w", newline="") as f:
        rows = csv.DictReader(io.TextIOWrapper(r, encoding="utf-8", newline=""))
        w = csv.DictWriter(f, fieldnames=rows.fieldnames)
        w.writeheader()
        for t in rows:
            if t["SITE_IDENTIFIER"] in near:
                w.writerow(t)
                trees[(t["SITE_IDENTIFIER"], t["VISIT_NUMBER"])].append(t)

    manifest = []
    for s, (lon, lat, flown) in sorted(near.items()):
        gap, vn, v = min((min(abs(int(v["MEAS_YR"]) - y) for y in flown), vn, v) for vn, v in visits[s].items())
        live = [t for t in trees[(s, vn)] if t["LV_D"] == "L" and t["S_F"] != "F"]
        mapped = [t for t in live if t["AZIMUTH"] and t["DISTANCE"]]
        if not live or len(mapped) < MAPPED_SHARE * len(live):
            continue
        d = TILE_REACH_M / 111320; e = TILE_REACH_M / (111320 * math.cos(math.radians(lat)))
        tiles = tile_query(f"{lon - e},{lat - d},{lon + e},{lat + d}", "esriGeometryEnvelope")
        nearest = min(abs(t["year"] - int(v["MEAS_YR"])) for t in tiles)
        tiles = [t for t in tiles if abs(t["year"] - int(v["MEAS_YR"])) == nearest]
        p, h = plots[(s, vn)], header[s]
        manifest.append(dict(
            site=s, visit=vn, meas_yr=int(v["MEAS_YR"]), lidar_gap=nearest, lon=lon, lat=lat,
            utm_zone=h["IP_UTM"], east=h["IP_EAST"], north=h["IP_NRTH"], shape=p["PLOT_SHAPE_CODE"],
            radius=p["F_RAD"], width=p["PLOT_WIDTH"], length=p["PLOT_LENGTH"], area=p["PLOT_AREA_MAIN"],
            sub_radius=p["SUBPLOT_RADIUS"], sub_area=p["PLOT_AREA_SUBPLOT"], break_pt=v["SAMPLE_BREAK_POINT"],
            dbh_limit=v["DBH_LIMIT_TAG"], bec=h["BEC_ZONE"], tsa=h["TSA_DESC"], live_trees=len(live),
            tiles=tiles))
    (out / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(len(manifest), "plot visits,", len({t["s3Url"] for m in manifest for t in m["tiles"]}), "tiles")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
