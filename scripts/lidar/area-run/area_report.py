"""The results page for an area, from the files the run left: one HTML page with its pictures beside it,
ready to open in a browser or publish.

    python3 area_report.py AREA OUT --name area --folder area-lidar [--label "Area"] [--cu-per-hour 2.73]

- AREA is the area's polygons (any file geopandas reads).
- OUT is the area's folder as the other steps fill it: `tiles.csv` (area_estimate.py), `run/`
  (run_area_on_colab.py: each tile's `<tile>.json`, `vm-*.json`, `run.log`), `mosaic/`
  (run_mosaic_on_colab.py: `<name>_mosaic.json`, and `inputs.json` naming what it kept on Drive) and `pictures/` (area_pictures.py).
- Writes OUT/report/index.html and OUT/report/art/*.jpg. Every figure on the page is read from those
  files; nothing about a particular area is written into the page.
- `--cu-per-hour` prices the tile run in Colab compute units; without it the L4's measured rate is
  used when every VM was an L4, and no cost is shown otherwise.
"""

import argparse
import csv
import json
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
L4_CU_PER_HOUR = 2.73  # Colab's L4 runtime, December 2026
sys.path.insert(0, str(HERE))
from area_job import FETCHERS  # noqa: E402


def tile_records(run: Path):
    for f in sorted(run.glob("*.json")):
        if f.stem.startswith(("vm", "failed")):
            continue
        j = json.loads(f.read_text())
        if "returns" in j and "timings_s" in j:
            yield j


def run_log(run: Path):
    """Start-to-finish seconds (the slowest VM), VMs Colab would not start, and tiles that failed."""
    text = (run / "run.log").read_text() if (run / "run.log").exists() else ""
    walls = [float(s) for s in re.findall(r"finished in ([\d.]+) s", text)]
    failed = sum(int(n) for n in re.findall(r"finished in [\d.]+ s, (\d+) failed", text))
    refused = sorted(set(re.findall(r"could not start (\S+?):", text)))
    started = set(re.findall(r"^\S+ (\S+): started", text, re.M))
    return (max(walls) if walls else None), sorted(set(refused) - started), failed


def main():
    p = argparse.ArgumentParser()
    p.add_argument("area")
    p.add_argument("out")
    p.add_argument("--name", required=True, help="the name the rasters were written under")
    p.add_argument("--folder", required=True, help="the Drive folder under My Drive")
    p.add_argument("--label", help="the area's name on the page (default: --name, capitalised)")
    p.add_argument("--cu-per-hour", type=float)
    a = p.parse_args()
    import geopandas as gpd
    from pyproj import CRS
    from shapely.geometry import box

    out = Path(a.out)
    run = out / "run"
    tiles = list(tile_records(run))
    if not tiles:
        sys.exit(f"no tile records in {run}")
    crs = CRS.from_user_input(tiles[0]["crs"])
    horiz = crs.sub_crs_list[0] if crs.is_compound else crs
    vert = crs.sub_crs_list[1].name.replace(" height", "") if crs.is_compound else None
    area = gpd.read_file(a.area).to_crs(horiz)
    whole = area.union_all()

    rows = []
    for t in tiles:
        x0, y0, x1, y1 = t["box"]
        ts = t["timings_s"]
        rows.append({"t": t["tile"], "b": [x0, y0, x1, y1], "r": t["returns"], "s": ts["total"],
                     "d": t.get("download_s"), "read": ts["read"], "g": ts["ground_delaunay"],
                     "in": round(box(x0, y0, x1, y1).intersection(whole).area / ((x1 - x0) * (y1 - y0)), 3)})
    polys = []
    for g in area.geometry.simplify(15):
        for part in (g.geoms if g.geom_type == "MultiPolygon" else [g]):
            polys.append([[round(x), round(y)] for x, y in part.exterior.coords])
    xs = [r["b"][0] for r in rows] + [r["b"][2] for r in rows]
    ys = [r["b"][1] for r in rows] + [r["b"][3] for r in rows]

    vms = []
    for f in sorted(run.glob("vm*.json")):
        v = json.loads(f.read_text())
        v["gpu_short"] = re.sub(r"^NVIDIA |,.*$", "", v.get("gpu", "")) or "CPU"
        vms.append(v)
    wall, refused, failed = run_log(run)
    if wall is None:
        sys.exit(f"{run / 'run.log'} does not say how long the run took ('finished in N s')")
    listed = list(csv.DictReader(open(out / "tiles.csv"))) if (out / "tiles.csv").exists() else []
    made = {r["t"] for r in rows}
    flown = [r for r in listed if r["maptile"] in made]
    years = sorted(int(r["year"]) for r in flown) or [0]
    rate = a.cu_per_hour or (L4_CU_PER_HOUR if vms and all(v["gpu_short"] == "L4" for v in vms) else None)

    data = {
        "name": a.name, "label": a.label or a.name.capitalize(), "folder": a.folder,
        "area_ha": round(whole.area / 1e4), "polygons": len(area), "polys": polys,
        "extent": [min(xs), min(ys), max(xs), max(ys)], "tiles": rows,
        "crs": {"name": horiz.name, "epsg": horiz.to_epsg(), "vertical": vert},
        "run": {"wall_s": wall, "refused": refused, "failed": failed, "vms": vms, "fetchers": FETCHERS,
                "gb": round(sum(int(r["bytes"]) for r in flown) / 1e9), "years": [years[0], years[-1]],
                "compute_units": round(wall / 3600 * rate * len(vms), 1) if rate else None},
        "inputs": json.loads((out / "mosaic" / "inputs.json").read_text()) if (out / "mosaic" / "inputs.json").exists() else None,
    }
    mosaic = json.loads((out / "mosaic" / f"{a.name}_mosaic.json").read_text())
    images = json.loads((out / "pictures" / "area_images.json").read_text())

    report = out / "report"
    (report / "art").mkdir(parents=True, exist_ok=True)
    for f in (out / "pictures").glob("*.jpg"):
        shutil.copy2(f, report / "art" / f.name)
    page = (HERE / "area_report.html").read_text()
    js = {"__DATA__": data, "__AREA__": mosaic, "__IMAGES__": images}
    for key, value in js.items():
        page = page.replace(key, json.dumps(value, separators=(",", ":")).replace("</", "<\\/"))
    page = page.replace("__TITLE__", data["label"].replace("&", "&amp;").replace("<", "&lt;"))
    (report / "index.html").write_text(page)
    print(f"wrote {report / 'index.html'} with {len(list((report / 'art').glob('*.jpg')))} pictures")


if __name__ == "__main__":
    main()
