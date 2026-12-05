"""The benchmark's inputs, on the Colab VM: one LidarBC tile that FAIB has finished (so its LiDAR
enhanced inventory products exist: treetops, the 1 m CHM and the 20 m canopy metrics), the VRI
rank-1 polygons over it, and a set of test plots spread across the stand types the tile holds.

    python3 prepare.py /content/tb/data

Plots are squares on FAIB's BC Albers grid (EPSG:3153): a 60 m core of 3 × 3 of FAIB's 20 m metric
cells, inside a 100 m processing square (20 m buffer every side). Every return inside the
processing square goes into `plots/<id>.laz` in the tile's own coordinates and fields, ground and
all, because the point-cloud models read their own ground. `plots.json` records each plot's core,
its FAIB figures and the VRI polygon it sits in.
"""

import glob
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import laspy
import numpy as np
import rasterio
from pyproj import CRS, Transformer
from shapely.geometry import box, shape
from shapely.strtree import STRtree

LAZ_URL = "https://nrs.objectstore.gov.bc.ca/gdwuts/093/093b/2023/pointcloud/bc_093b097_4_3_3_xyes_8_utm10_20231022_20231022.laz"
FAIB_URL = "https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/bc_093B097433_xli_bcalb_20231022_20231022_FAIB.zip"
TILE = "093b097_4_3_3"
ALBERS = "EPSG:3153"
CORE, BUFFER = 60.0, 20.0
N_PLOTS = 8
VRI_FIELDS = [
    "FEATURE_ID", "POLYGON_ID", "BCLCS_LEVEL_1", "BCLCS_LEVEL_2", "BCLCS_LEVEL_4", "SPECIES_CD_1", "SPECIES_PCT_1",
    "SPECIES_CD_2", "SPECIES_PCT_2", "SPECIES_CD_3", "SPECIES_PCT_3", "PROJ_AGE_1", "PROJ_HEIGHT_1", "CROWN_CLOSURE",
    "VRI_LIVE_STEMS_PER_HA", "VRI_DEAD_STEMS_PER_HA", "BASAL_AREA", "QUAD_DIAM_125", "LIVE_STAND_VOLUME_125",
    "LIVE_STAND_VOLUME_175", "WHOLE_STEM_BIOMASS_PER_HA", "REFERENCE_YEAR", "PROJECTED_DATE", "HARVEST_DATE",
    "INTERPRETATION_DATE", "LINE_7B_DISTURBANCE_HISTORY", "GEOMETRY",
]
DECIDUOUS = {"AT", "AC", "ACT", "ACB", "EP", "E", "EA", "DR", "MB", "W", "WS"}


def group(sp: str | None) -> str:
    sp = (sp or "").upper()
    if not sp:
        return "none"
    if sp in DECIDUOUS or sp[:2] in DECIDUOUS:
        return "deciduous"
    if sp.startswith("PL"):
        return "pine"
    if sp.startswith(("S", "B")):
        return "spruce-fir"
    if sp.startswith("F"):
        return "douglas-fir"
    return "other-conifer"


def fetch(url: str, dest: Path) -> float:
    if dest.exists():
        return 0.0
    t0 = time.time()
    tmp = dest.with_suffix(dest.suffix + ".part")
    urllib.request.urlretrieve(url, tmp)
    tmp.rename(dest)
    return round(time.time() - t0, 1)


def vri(bounds) -> list[dict]:
    """VRI rank 1 over the tile, live from DataBC's WFS. The box goes in CQL_FILTER in the layer's own
    BC Albers (EPSG:3005, which differs from NAD83(CSRS) Albers by under 2 m), never the bbox
    parameter."""
    minx, miny, maxx, maxy = bounds
    params = {
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeName": "WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY", "outputFormat": "application/json",
        "srsName": "EPSG:3005", "propertyName": ",".join(VRI_FIELDS),
        "CQL_FILTER": f"BBOX(GEOMETRY,{minx},{miny},{maxx},{maxy},'EPSG:3005')",
    }
    url = "https://openmaps.gov.bc.ca/geo/pub/wfs?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url, timeout=120) as r:
        return json.load(r)["features"]


def main(root: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)
    timings = {}
    laz = root / f"{TILE}.laz"
    timings["laz_download_s"] = fetch(LAZ_URL, laz)
    z = root / "faib_093b097.zip"
    timings["faib_download_s"] = fetch(FAIB_URL, z)
    if not (root / "faib").exists():
        import zipfile
        zipfile.ZipFile(z).extractall(root / "faib")
    faib = root / "faib"
    csm_path = glob.glob(str(faib / "*_csm_*.tif"))[0]
    bem_chm_path = glob.glob(str(faib / "*_bem_chm_*.tif"))[0]
    tops_path = glob.glob(str(faib / "*_treetops_*.shp"))[0]

    import fiona
    with fiona.open(tops_path) as src:
        tops = np.array([[f["geometry"]["coordinates"][0], f["geometry"]["coordinates"][1], f["properties"]["CHM"]] for f in src])
    np.save(root / "faib_treetops_3153.npy", tops)

    with rasterio.open(csm_path) as csm:
        names = list(csm.descriptions)
        bands = {n: csm.read(i + 1) for i, n in enumerate(names) if n in ("chm_p95", "cov_gap", "TTall", "chm_max")}
        T, nodata = csm.transform, csm.nodata
    tile_bounds = rasterio.open(bem_chm_path).bounds

    features = vri((tile_bounds.left - 50, tile_bounds.bottom - 50, tile_bounds.right + 50, tile_bounds.top + 50))
    polys = [shape(f["geometry"]) for f in features]
    (root / "vri.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    tree = STRtree(polys)

    with laspy.open(laz) as f:
        hdr = f.header
        laz_crs = hdr.parse_crs() or CRS.from_epsg(3157)
        lb = (hdr.mins[0], hdr.mins[1], hdr.maxs[0], hdr.maxs[1])
        n_points = hdr.point_count
    to_alb = Transformer.from_crs(laz_crs.to_2d() if hasattr(laz_crs, "to_2d") else laz_crs, ALBERS, always_xy=True)
    from shapely.geometry import Polygon
    # the point tile in Albers (a slightly turned square), within FAIB's raster: plots lie wholly inside
    ring = [to_alb.transform(x, y) for x, y in ((lb[0], lb[1]), (lb[2], lb[1]), (lb[2], lb[3]), (lb[0], lb[3]))]
    inner = Polygon(ring).intersection(box(*tile_bounds))

    # candidate cores: 3 × 3 metric cells, on FAIB's grid
    cands = []
    rows, cols = bands["chm_p95"].shape
    for r0 in range(0, rows - 2):
        for c0 in range(0, cols - 2):
            x0, y1 = T * (c0, r0)
            core = box(x0, y1 - CORE, x0 + CORE, y1)
            proc = core.buffer(BUFFER, join_style=2)
            if not inner.contains(proc):
                continue
            win = {k: v[r0:r0 + 3, c0:c0 + 3].astype(float) for k, v in bands.items()}
            if any(not np.isfinite(w).all() or (nodata is not None and (w == nodata).any()) for w in win.values()):
                continue
            hits = [(i, polys[i].intersection(core).area / core.area) for i in tree.query(core)]
            if not hits:
                continue
            i, share = max(hits, key=lambda h: h[1])
            props = features[i]["properties"]
            if share < 0.9 or props.get("BCLCS_LEVEL_2") != "T":
                continue
            p95 = float(np.mean(win["chm_p95"]))
            cands.append({
                "core": [x0, y1 - CORE, x0 + CORE, y1], "p95": p95,
                "cover": float(1 - np.mean(win["cov_gap"])) if "cov_gap" in win else None,
                "faib_tt_per_ha": float(np.sum(win["TTall"]) / (CORE * CORE / 1e4)),
                "vri_share": round(share, 3), "vri": {k: props.get(k) for k in VRI_FIELDS if k != "GEOMETRY"},
                "group": group(props.get("SPECIES_CD_1")),
            })
    if not cands:
        sys.exit("no candidate plot inside one treed VRI polygon")

    # spread: one plot per (leading-species group, height class) where the tile has them, then the
    # rest by greatest distance in (p95, treetop density); plots 150 m apart at least
    rng = np.random.default_rng(20261204)
    for c in cands:
        c["hclass"] = "tall" if c["p95"] >= 22 else "mid" if c["p95"] >= 12 else "low"
    chosen: list[dict] = []

    def far(c):
        x, y = c["core"][0], c["core"][1]
        return all(math.hypot(x - d["core"][0], y - d["core"][1]) >= 150 for d in chosen)

    strata = sorted({(c["group"], c["hclass"]) for c in cands})
    for s in strata:
        pool = [c for c in cands if (c["group"], c["hclass"]) == s and far(c)]
        if pool and len(chosen) < N_PLOTS:
            chosen.append(pool[int(rng.integers(len(pool)))])
    while len(chosen) < N_PLOTS:
        pool = [c for c in cands if far(c) and c not in chosen]
        if not pool:
            break
        feats = np.array([[c["p95"] / 30, c["faib_tt_per_ha"] / 1500] for c in pool])
        have = np.array([[c["p95"] / 30, c["faib_tt_per_ha"] / 1500] for c in chosen])
        d = np.min(np.linalg.norm(feats[:, None, :] - have[None, :, :], axis=2), axis=1)
        chosen.append(pool[int(np.argmax(d))])

    # crop every chosen plot's processing square from the tile in one pass over its chunks
    plots_dir = root / "plots"
    plots_dir.mkdir(exist_ok=True)
    for k, c in enumerate(chosen):
        c["id"] = f"p{k + 1}"
        x0, y0, x1, y1 = c["core"]
        c["processing"] = [x0 - BUFFER, y0 - BUFFER, x1 + BUFFER, y1 + BUFFER]
    t0 = time.time()
    parts: dict[str, list] = {c["id"]: [] for c in chosen}
    with laspy.open(laz) as f:
        for pts in f.chunk_iterator(5_000_000):
            ax, ay = to_alb.transform(np.asarray(pts.x), np.asarray(pts.y))
            for c in chosen:
                px0, py0, px1, py1 = c["processing"]
                m = (ax >= px0) & (ax < px1) & (ay >= py0) & (ay < py1)
                if m.any():
                    parts[c["id"]].append(pts[m])
        header = f.header
    for c in chosen:
        out = laspy.LasData(laspy.LasHeader(point_format=header.point_format, version=header.version))
        out.header.offsets, out.header.scales = header.offsets, header.scales
        for vlr in header.vlrs:
            out.header.vlrs.append(vlr)
        recs = parts[c["id"]]
        out.points = laspy.ScaleAwarePointRecord(
            np.concatenate([r.array for r in recs]), header.point_format, header.scales, header.offsets)
        out.write(plots_dir / f"{c['id']}.laz")
        c["returns"] = len(out.points)
        c["returns_per_m2"] = round(c["returns"] / (CORE + 2 * BUFFER) ** 2, 1)
    timings["crop_s"] = round(time.time() - t0, 1)
    meta = {
        "tile": TILE, "laz": LAZ_URL, "faib": FAIB_URL, "laz_crs": laz_crs.to_string(), "albers": ALBERS,
        "tile_returns": n_points, "core_m": CORE, "buffer_m": BUFFER, "candidates": len(cands),
        "faib_treetops": len(tops), "vri_polygons": len(features), "timings": timings, "plots": chosen,
    }
    (root / "plots.json").write_text(json.dumps(meta, indent=1, default=str))
    for c in chosen:
        print(c["id"], c["group"], c["hclass"], round(c["p95"], 1), round(c["faib_tt_per_ha"]), c["returns"],
              c["vri"]["SPECIES_CD_1"], c["vri"]["PROJ_HEIGHT_1"], c["vri"]["VRI_LIVE_STEMS_PER_HA"])


if __name__ == "__main__":
    main(Path(sys.argv[1]))
