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
import base64
import csv
import hashlib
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
    totals = re.findall(r"^Total elapsed including restart, finished in ([\d.]+) s, (\d+) failed", text, re.M)
    if totals:
        return float(totals[-1][0]), sorted(set(refused) - started), int(totals[-1][1])
    return (max(walls) if walls else None), sorted(set(refused) - started), failed


def resumed_machines(text, expected):
    """Only use this layout for a sequential restart with an explicit total wall time."""
    if not re.search("^Total elapsed including restart, finished in ", text, re.M):
        return []
    machines = []
    seen = []
    for line in text.splitlines():
        if line.startswith("VM "):
            vm = json.loads(line[3:])
            machines.append(dict(vm, gpu_short=re.sub(r"^(NVIDIA |Tesla )|,.*$", "", vm["gpu"]), tiles=0))
        elif line.startswith("TILE ") and machines:
            machines[-1]["tiles"] += 1
            seen.append(line.split()[1])
    if sorted(seen) != sorted(expected):
        raise ValueError("Incomplete or duplicate tiles in resumed run log")
    return machines


def release_notes(manifest, run, tiles, changes, mosaic_seconds):
    info = json.loads(manifest.read_text())
    if info["tiles"] != len(tiles) or info["returns"] != sum(t["returns"] for t in tiles):
        raise ValueError("Release inventory does not match the report")
    for tile in tiles:
        name = tile["tile"] + ".json"
        if hashlib.sha256((run / name).read_bytes()).hexdigest() != info["files"][name]["sha"]:
            raise ValueError(f"Receipt differs from release for {name}")
    notes = {k: info[k] for k in ("tiles", "bytes", "neighbours")}
    notes["year_pairs"] = len(info["different_year_pairs"])
    notes["review"] = sorted({t for pair in info["different_year_pairs"] for t in pair})
    notes["mosaic_seconds"] = mosaic_seconds
    if changes:
        summary = json.loads((changes / "area-change.json").read_text())
        points = json.loads((changes / "largest-changes.json").read_text())
        notes["changes"] = {kind: summary[kind]["inside"] for kind in ("dem", "chm")}
        notes["points"] = {kind: points[kind] for kind in ("dem", "chm") if kind in points}
    return notes


def release_files(report, data):
    """Stage the shared folder's README and hardware record beside the offline page."""
    notes, run, crs = data["release"], data["run"], data["crs"]
    machines = run["vms"]
    if not machines:
        raise ValueError("Missing hardware records")
    vm = {k: v for k, v in machines[-1].items() if k not in ("gpu_short", "tiles")}
    vm.update(machines=machines, sequential_restart=run["resumed"], tile_elapsed_s=run["wall_s"],
              mosaic_elapsed_s=notes["mosaic_seconds"], fetchers=run["fetchers"])
    (report / "vm.json").write_text(json.dumps(vm, indent=2) + "\n")
    n = notes["tiles"]
    lines = [
        f"{data['label']} | Corrected 1 m LiDAR products",
        "",
        f"{n} LidarBC sheets, {sum(t['r'] for t in data['tiles']):,} returns.",
        f"{3*n} GeoTIFFs and {n} JSON processing records occupy {notes['bytes']:,} bytes.",
        f"{crs['name']} (EPSG:{crs['epsg']}). Vertical reference: {crs['vertical'] or 'as flown'}.",
        "All three tile rasters use Float32 values and NaN for missing cells.",
        "",
        "_bem_1m.tif      Ground elevation in metres, interpolated at cell centres.",
        "_chm_1m.tif      Highest retained return above ground per cell, in metres.",
        "_slope_pct_1m.tif   Horn slope in percent. Tile edges use one-sided estimates.",
        ".json            Source count, grid, timings and neighbour record for each tile.",
        "",
        "Ground triangulation uses neighbouring ground returns within 20 m.",
        f"All {notes['neighbours']} expected neighbour references are accounted for.",
        "Only the tile's own returns contribute canopy observations.",
    ]
    if notes["review"]:
        lines.extend([f"Inspect edges between survey years ({notes['year_pairs']} pairs).",
                      ", ".join(notes["review"])])
    lines.extend([
        "",
        "Use mosaic/ for continuous coverage and slope classes from the joined DEM.",
        "Download report/index.html and open it in a browser for the maps and change checks.",
        "The two Archive folders preserve the earlier tiles, maps and report.",
        "inputs/ retains original source records and historical run logs.",
        "vm.json records the corrected run. Top-level hardware describes the final VM.",
        f"Elapsed tile time was {run['wall_s']:g} seconds.",
        "Generated with PGMaps scripts/lidar/area-run. See docs/lidar-area-run.md.",
    ])
    (report / "README.txt").write_text("\n".join(lines) + "\n")


def standalone(page, pictures):
    """Inline exactly the JPEGs referenced by the offline report."""
    page = re.sub(r'<link [^>]*https://fonts.googleapis.com[^>]*>', "", page)
    names = set(re.findall(r"'art/([A-Za-z0-9_-]+\.jpg)'", page))
    if not names:
        raise ValueError("No report images found")
    for name in names:
        data = (pictures / name).read_bytes()
        if not data.startswith(b"\xff\xd8") or not data.endswith(b"\xff\xd9"):
            raise ValueError(f"Invalid JPEG for {name}")
        page = page.replace(f"'art/{name}'", "'data:image/jpeg;base64," + base64.b64encode(data).decode() + "'")
    return page


def main():
    p = argparse.ArgumentParser()
    p.add_argument("area")
    p.add_argument("out")
    p.add_argument("--name", required=True, help="the name the rasters were written under")
    p.add_argument("--folder", required=True, help="the Drive folder under My Drive")
    p.add_argument("--label", help="the area's name on the page (default: --name, capitalised)")
    p.add_argument("--cu-per-hour", type=float)
    p.add_argument("--standalone", action="store_true", help="Embed the image files and omit external fonts")
    p.add_argument("--release", type=Path, help="Verified tile_release.py inspect manifest")
    p.add_argument("--changes", type=Path, help="Directory with compare_mosaics.py output")
    p.add_argument("--mosaic-seconds", type=float)
    p.add_argument("--destination", type=Path, help="Write the report outside OUT/report")
    a = p.parse_args()
    if a.changes and not a.release:
        p.error("--changes requires --release")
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
    log = (run / "run.log").read_text()
    resumed = resumed_machines(log, made)
    if resumed:
        vms = resumed
    fetch = re.search(r"^(?:.*? \| )?begin .*? fetchers (\d+)", log, re.M)
    rate = None if resumed else a.cu_per_hour or (L4_CU_PER_HOUR if vms and all(v["gpu_short"] == "L4" for v in vms) else None)

    data = {
        "name": a.name, "label": a.label or a.name.capitalize(), "folder": a.folder,
        "area_ha": round(whole.area / 1e4), "polygons": len(area), "polys": polys,
        "extent": [min(xs), min(ys), max(xs), max(ys)], "tiles": rows,
        "crs": {"name": horiz.name, "epsg": horiz.to_epsg(), "vertical": vert},
        "run": {"wall_s": wall, "refused": refused, "failed": failed, "vms": vms, "resumed": bool(resumed),
                "fetchers": int(fetch[1]) if fetch else FETCHERS,
                "gb": round(sum(int(r["bytes"]) for r in flown) / 1e9), "years": [years[0], years[-1]],
                "compute_units": round(wall / 3600 * rate * len(vms), 1) if rate else None},
        "inputs": json.loads((out / "mosaic" / "inputs.json").read_text()) if (out / "mosaic" / "inputs.json").exists() else None,
    }
    mosaic = json.loads((out / "mosaic" / f"{a.name}_mosaic.json").read_text())
    images = json.loads((out / "pictures" / "area_images.json").read_text())

    if a.release:
        edges = mosaic["edges"]
        if edges["tiles"] != len(tiles) or edges["made_without_neighbours"] or edges["missing_some_neighbours"]:
            raise ValueError("Mosaic and corrected tile inventory disagree")
        data["release"] = release_notes(a.release, run, tiles, a.changes, a.mosaic_seconds)
        data["inputs"] = {"files": [Path(a.area).name, "summary.json", "tiles.csv"]}
    report = a.destination or out / "report"
    (report / "art").mkdir(parents=True, exist_ok=True)
    for f in (out / "pictures").glob("*.jpg"):
        shutil.copy2(f, report / "art" / f.name)
    page = (HERE / "area_report.html").read_text()
    js = {"__DATA__": data, "__AREA__": mosaic, "__IMAGES__": images}
    for key, value in js.items():
        page = page.replace(key, json.dumps(value, separators=(",", ":")).replace("</", "<\\/"))
    page = page.replace("__TITLE__", data["label"].replace("&", "&amp;").replace("<", "&lt;"))
    if a.standalone:
        page = standalone(page, report / "art")
    if a.release:
        release_files(report, data)
    (report / "index.html").write_text(page)
    print(f"wrote {report / 'index.html'} with {len(list((report / 'art').glob('*.jpg')))} pictures")


if __name__ == "__main__":
    main()
