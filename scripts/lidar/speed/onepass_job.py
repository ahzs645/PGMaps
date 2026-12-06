"""Runs on a GPU VM: today's two programs against the one-pass program on the same tiles, and the
one-pass products against FAIB's own files. Every file this needs sits flat in /content/pipe.

    python onepass_job.py [--runs 2] [--only ID,ID] [--extra ID URL]

For each tile (FAIB's two finished tiles, and `--extra`'s, timed only): downloads the LAZ (and FAIB's product ZIP where FAIB has finished it), then times
`basics_gpu.py` + `metrics_gpu.py` (today: two reads, pyproj on the CPU, all 1,279 readings) and
`onepass_gpu.py` with only the used fields and with every field, each as its own process. Where FAIB
has a product, compares the one-pass outputs with FAIB's: bare earth and CHM (`compare_basics.py`),
the metrics (`compare_metrics.py`), the treetops (same 1 m cells as FAIB's shapefile) and the
treetop bands. Results in /content/pipe/out (`summary.json`).
"""

import glob
import json
import os
import statistics
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import numpy as np

ROOT = Path("/content/pipe")
LIDARBC = "https://nrs.objectstore.gov.bc.ca/gdwuts"
FAIB = "https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution"
TILES = [
    {"id": "092k004_2_1_1", "laz": f"{LIDARBC}/092/092k/2024/pointcloud/bc_092k004_2_1_1_xyes_8_utm10_20240203_20240203.laz",
     "faib": f"{FAIB}/bc_092K004211_xli_bcalb_20240203_20240203_FAIB.zip"},
    {"id": "093b097_4_3_3", "laz": f"{LIDARBC}/093/093b/2023/pointcloud/bc_093b097_4_3_3_xyes_8_utm10_20231022_20231022.laz",
     "faib": f"{FAIB}/bc_093B097433_xli_bcalb_20231022_20231022_FAIB.zip"},
]
# `--extra ID URL`: a tile with no FAIB product, timed only (an area's own tile: never written here)


def sh(cmd: str) -> str:
    res = subprocess.run(["bash", "-lc", cmd], capture_output=True, text=True)
    out = (res.stdout + res.stderr).strip()
    if res.returncode:
        raise RuntimeError(f"failed: {cmd}\n{out[-1500:]}")
    return out


def timed(cmd: list[str], log: Path) -> float | None:
    t0 = time.time()
    res = subprocess.run(cmd, capture_output=True, text=True)
    wall = time.time() - t0
    log.write_text(res.stdout + "\n" + res.stderr)
    if res.returncode:
        print(f"FAILED {' '.join(cmd[1:3])}: {res.stderr[-800:]}", flush=True)
        return None
    return round(wall, 1)


def treetop_check(ours: Path, shp: str, grid: str) -> dict:
    import pyogrio
    import rasterio

    with rasterio.open(grid) as g:
        t = g.transform
    tops = pyogrio.read_dataframe(shp)
    cols = np.floor((tops.geometry.x.to_numpy() - t.c) / t.a).astype(int)
    rows = np.floor((tops.geometry.y.to_numpy() - t.f) / t.e).astype(int)
    faib = set(zip(rows.tolist(), cols.tolist()))
    o = np.load(ours)
    mine = set(zip(o["rows"].tolist(), o["cols"].tolist()))
    both = len(mine & faib)
    p, r = both / max(len(mine), 1), both / max(len(faib), 1)
    return {"faib": len(faib), "ours": len(mine), "same_cell": both, "share_of_faib": round(r, 4),
            "f1": round(2 * p * r / (p + r), 4) if p + r else 0.0}


def treetop_band_check(ours: Path, csm: str) -> dict:
    import rasterio

    names = ["TTall", "TTavg", "TTkur", "TTmax", "TTmin", "TTp25", "TTp50", "TTp75", "TTp85", "TTqav", "TTske", "TTstd"]
    with rasterio.open(csm) as src:
        faib = src.read(list(range(45, 57))).astype(np.float64)
    o = np.load(ours)
    inner = (slice(1, -1), slice(1, -1))
    res = {}
    for k, band in zip(names, faib):
        f, m = band[inner], o[k][inner]
        has = ~np.isnan(f) | ~np.isnan(m)
        same = np.isclose(np.nan_to_num(f), np.nan_to_num(m), atol=0.00501) & has
        res[k] = round(float(same.sum() / max(has.sum(), 1)), 4)
    return res


def main():
    runs = int(sys.argv[sys.argv.index("--runs") + 1]) if "--runs" in sys.argv else 2
    out = ROOT / "out"
    out.mkdir(parents=True, exist_ok=True)
    sh("pip install -q 'laspy[lazrs]' rasterio pyproj pyogrio")
    vm = {"gpu": sh("nvidia-smi --query-gpu=name --format=csv,noheader"), "cpus": os.cpu_count()}
    summary = {"vm": vm, "tiles": {}}
    py = sys.executable
    if "--extra" in sys.argv:
        i = sys.argv.index("--extra")
        TILES.append({"id": sys.argv[i + 1], "laz": sys.argv[i + 2]})
    only = sys.argv[sys.argv.index("--only") + 1].split(",") if "--only" in sys.argv else None
    if only and (out / "summary.json").exists():
        summary = json.loads((out / "summary.json").read_text())
    for tile in TILES:
        tid = tile["id"]
        if only and tid not in only:
            continue
        d = ROOT / "work" / tid
        d.mkdir(parents=True, exist_ok=True)
        laz = d / Path(tile["laz"]).name
        if not laz.exists():
            sh(f"curl -fsS -o {laz} {tile['laz']}")
        grid, cells, shp = [], [], None
        if "faib" in tile:
            z = d / "faib.zip"
            if not z.exists():
                sh(f"curl -fsS -o {z} {tile['faib']}")
            with zipfile.ZipFile(z) as zf:
                zf.extractall(d / "faib")
            bem_chm = glob.glob(str(d / "faib" / "**" / "*bem_chm*.tif"), recursive=True)[0]
            csm = glob.glob(str(d / "faib" / "**" / "*csm*.tif"), recursive=True)[0]
            shp = glob.glob(str(d / "faib" / "**" / "*treetop*.shp"), recursive=True)[0]
            grid, cells = ["--grid", bem_chm], ["--cells", csm]
        row = {"bytes": laz.stat().st_size, "runs": {}}
        cases = {
            "today_basics": [py, str(ROOT / "basics_gpu.py"), str(laz), "{o}", *grid],
            "onepass_used": [py, str(ROOT / "onepass_gpu.py"), str(laz), "{o}", *grid, *cells, "--fields", "used"],
            "onepass_all": [py, str(ROOT / "onepass_gpu.py"), str(laz), "{o}", *grid, *cells, "--fields", "all"],
        }
        if grid:
            cases["today_metrics"] = [py, str(ROOT / "metrics_gpu.py"), str(laz), "{o}", *grid, *cells]
        for name, cmd in cases.items():
            walls = []
            for k in range(runs):
                o = d / f"{name}{k}"
                w = timed([c.replace("{o}", str(o)) for c in cmd], d / f"{name}{k}.log")
                if w is not None:
                    walls.append(w)
            info = next((json.loads(p.read_text()) for p in sorted((d / f"{name}{runs - 1}").glob("*.json")) if p.name in ("basics.json", "onepass.json", "metrics.json")), {})
            row["runs"][name] = {"walls_s": walls, "median_s": statistics.median(walls) if walls else None, "timings_s": info.get("timings_s")}
            print(tid, name, row["runs"][name], flush=True)
        if grid:
            o = d / f"onepass_used{runs - 1}"
            cmp_dir = out / tid
            cmp_dir.mkdir(exist_ok=True)
            sh(f"cd {ROOT} && {py} compare_basics.py {o / 'bem_chm.tif'} {grid[1]} {cmp_dir}")
            row["compare_basics"] = json.loads((cmp_dir / "compare.json").read_text())
            sh(f"cd {ROOT} && {py} compare_metrics.py {o / 'metrics.npz'} {cells[1]} {cmp_dir}")
            row["compare_metrics"] = {k: {kk: v.get(kk) for kk in ("best", "same", "within_one_step", "mae")}
                                      for k, v in json.loads((cmp_dir / "compare_metrics.json").read_text())["bands"].items()}
            row["treetops"] = treetop_check(o / "treetops.npz", shp, grid[1])
            row["treetop_bands_same"] = treetop_band_check(o / "treetop_bands.npz", cells[1])
            print(tid, "treetops", row["treetops"], flush=True)
        summary["tiles"][tid] = row
        (out / "summary.json").write_text(json.dumps(summary, indent=1))
    print("ALL DONE", flush=True)


if __name__ == "__main__":
    main()
