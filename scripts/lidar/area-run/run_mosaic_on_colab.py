"""Join an area's tiles into whole-area rasters on a Colab CPU VM, after `run_area_on_colab.py --drive`
has put the tiles in My Drive/FOLDER. Everything stays on Drive; only small previews come back.

    python3 run_mosaic_on_colab.py AREA.shp FOLDER RESULTS [--name area] [--keep]

- AREA is the area's polygons in any file geopandas reads; they are reprojected to the tiles' CRS
  (read from a tile's record in RESULTS/run, else `--crs`, EPSG:3157 by default) for the hectares.
- Starts a high-memory CPU VM `<name>-mosaic` (8 CPUs, 51 GB on Colab Pro), uploads `mosaic.py`, and
  waits until Drive is mounted on it: run the `colab drivemount -s <name>-mosaic` it prints, open the
  link in a browser signed in to the Drive account, allow, press Enter.
- Writes `My Drive/FOLDER/mosaic/<name>_*` (see `mosaic.py`), brings `<name>_mosaic.json` and the
  previews to RESULTS/mosaic, deletes the previews from Drive, stops the VM (unless --keep) and
  draws the pictures into RESULTS/pictures with `area_pictures.py`.
- Run it again to resume: a VM already running the job is followed, never started twice.
"""

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from run_area_on_colab import colab, exec_py  # noqa: E402

PREVIEWS = [f"preview_{n}_8m.tif" for n in ("dem", "chm", "slope_class", "chm_class")] + \
    [f"preview_tile_{n}_1m.tif" for n in ("dem", "chm", "slope", "slope_class", "chm_class", "hillshade")] + ["preview_tile.json"]


def tiles_crs(results: Path, fallback: str):
    """Read the horizontal CRS from a tile's authority code or WKT, including compound WKT."""
    from pyproj import CRS

    for f in sorted((results / "run").glob("*.json")):
        value = json.loads(f.read_text()).get("crs")
        if value:
            break
    else:
        value = fallback
    crs = CRS.from_user_input(value)
    return crs.sub_crs_list[0] if crs.is_compound else crs


def store_inputs(s: str, area: Path, results: Path, drive_dir: str):
    """Keep what the run started from beside its rasters on Drive: the area's file (with a shapefile's
    sidecars), the tile list and estimate, and the run's log and VM records. Listed in
    RESULTS/mosaic/inputs.json, which the results page reads."""
    files = [f for f in area.parent.glob(area.stem + ".*") if f.is_file()]
    files += [results / n for n in ("tiles.csv", "summary.json") if (results / n).exists()]
    run = results / "run"
    files += [f for f in [run / "run.log", *run.glob("vm*.json"), *run.glob("failed*.json")] if f.exists()]
    exec_py(s, "import os; os.makedirs('/content/inputs', exist_ok=True); print('ok')")
    names = []
    for f in files:
        names.append(f"run_{f.name}" if f.parent == run else f.name)
        colab("upload", "-s", s, str(f), f"/content/inputs/{names[-1]}", check=False, timeout=600)
    said = exec_py(s, f"import json, os, shutil\nos.makedirs({drive_dir!r}, exist_ok=True)\n"
                      f"for f in os.listdir('/content/inputs'): shutil.copy2('/content/inputs/' + f, {drive_dir!r} + '/' + f)\n"
                      f"print('STORED', json.dumps(sorted(os.listdir({drive_dir!r}))))")
    stored = [n for n in names if "STORED" in said and f'"{n}"' in said]
    missing = [n for n in names if n not in stored]
    if stored:
        (results / "mosaic" / "inputs.json").write_text(json.dumps({"drive": drive_dir.split("MyDrive/", 1)[-1], "files": stored}, indent=1))
        print(f"inputs kept on Drive: {', '.join(stored)}", flush=True)
    if missing:
        print(f"not copied to {drive_dir}: {', '.join(missing)}; keep them yourself", flush=True)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("area")
    p.add_argument("folder", help="the Drive folder the tiles are in, under My Drive")
    p.add_argument("results")
    p.add_argument("--name", default="area")
    p.add_argument("--crs", default="EPSG:3157", help="the tiles' CRS when RESULTS/run has no tile record")
    p.add_argument("--keep", action="store_true", help="leave the VM running at the end")
    a = p.parse_args()
    import geopandas as gpd

    results = Path(a.results)
    out = results / "mosaic"
    out.mkdir(parents=True, exist_ok=True)
    crs = tiles_crs(results, a.crs)
    area = gpd.read_file(a.area).to_crs(crs)
    geojson = out / "area_tiles_crs.geojson"
    geojson.write_text(area[["geometry"]].to_json())
    print(f"area: {len(area)} polygons, {area.area.sum() / 1e4:,.0f} ha, in {crs.name}", flush=True)

    s = f"{a.name}-mosaic"
    if f"[{s}]" not in colab("sessions", check=False):
        colab("new", "-s", s, "--high-mem", timeout=900)
    exec_py(s, "import os; os.makedirs('/content', exist_ok=True)")
    colab("upload", "-s", s, str(HERE / "mosaic.py"), "/content/mosaic.py")
    colab("upload", "-s", s, str(geojson), "/content/area.geojson")

    check = "import os; print('MOUNTED' if os.path.isdir('/content/drive/MyDrive') else 'NOT')"
    if "MOUNTED" not in exec_py(s, check):
        print(f"mount Google Drive on the VM, in a terminal: colab drivemount -s {s}", flush=True)
        while "MOUNTED" not in exec_py(s, check):
            time.sleep(15)
    src = f"/content/drive/MyDrive/{a.folder}"
    dest = f"{src}/mosaic"
    start = f"""
import os, subprocess
if not os.path.isdir({src!r}):
    print("NO FOLDER")
elif subprocess.run(["pgrep", "-f", "mosaic.py"], capture_output=True).returncode == 0:
    print("RUNNING")
else:
    subprocess.Popen("nohup python3 /content/mosaic.py {src} {dest} {a.name} /content/area.geojson > /content/mosaic.log 2>&1",
                     shell=True, start_new_session=True)
    print("STARTED")
"""
    said = exec_py(s, start)
    if "NO FOLDER" in said:
        sys.exit(f"My Drive/{a.folder} is not on the VM's Drive")
    if "RUNNING" not in said and "STARTED" not in said:
        sys.exit(f"{s}: no answer from the VM about its job; run this again")
    print(f"{s}: {'following the job already running' if 'RUNNING' in said else 'started'}", flush=True)

    poll = """
import os, subprocess
log = open("/content/mosaic.log").read() if os.path.exists("/content/mosaic.log") else ""
seen = int(open("/content/mosaic.seen").read() or 0) if os.path.exists("/content/mosaic.seen") else 0
keep = [l for l in log[seen:].splitlines() if l.startswith(("+ ", "WARNING", "MERGE", "SUMMARY", "WROTE", "DONE", "Traceback", "  File")) or "Error" in l]
print("\\n".join(l[:300] for l in keep))
open("/content/mosaic.seen", "w").write(str(len(log)))
alive = subprocess.run(["pgrep", "-f", "mosaic.py"], capture_output=True).returncode == 0
print("JOB DONE" if "\\nDONE" in log else "JOB RUNNING" if alive else "JOB FAILED")
"""
    while True:
        time.sleep(60)
        said = exec_py(s, poll, timeout=120)
        for line in said.splitlines():
            if line.strip() and not line.startswith("JOB "):
                print(f"{time.strftime('%H:%M:%S')} {line}", flush=True)
        if "JOB DONE" in said:
            break
        if "JOB FAILED" in said:
            sys.exit(f"the mosaic stopped with an error: colab exec -s {s} and read /content/mosaic.log")

    for f in [f"{a.name}_mosaic.json", *PREVIEWS]:
        colab("download", "-s", s, f"/content/mosaic/{f}", str(out / f), check=False, timeout=900)
    exec_py(s, f"import glob, os\nfor f in glob.glob({dest!r} + '/preview_*') + glob.glob({dest!r} + '/*_tmp.tif.aux.xml'): os.remove(f)\nprint('ok')")
    store_inputs(s, Path(a.area), results, f"{src}/inputs")
    if not a.keep:
        colab("stop", "-s", s, check=False)
    missing = [f for f in PREVIEWS if not (out / f).exists()]
    if missing:
        sys.exit(f"not downloaded: {', '.join(missing)}; the rasters are in My Drive/{a.folder}/mosaic")
    subprocess.run([sys.executable, str(HERE / "area_pictures.py"), str(out), str(results / "pictures")], check=True)
    print(f"done: My Drive/{a.folder}/mosaic, pictures in {results / 'pictures'}", flush=True)


if __name__ == "__main__":
    main()
