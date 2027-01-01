"""Runs on a GPU VM (sent by `run_basics.sh`), never on a person's computer.

For each tile in TILES: downloads the LidarBC LAZ (and FAIB's product ZIP where FAIB has finished
the tile) to the VM, runs `basics_gpu.py` RUNS times as its own process (wall time, peak memory of
the process tree and the GPU's, through `engine_common.MEASURE`), and compares the last run with
FAIB's bare earth and CHM (`compare_basics.py`). Results: /content/basics/out/results.tar.gz.
"""

import json
import os
import platform
import statistics
import subprocess
import sys
import tarfile
import time
import zipfile
from pathlib import Path

ROOT = Path("/content/basics")
sys.path.insert(0, str(ROOT))
from engine_common import MEASURE  # noqa: E402

LIDARBC = "https://nrs.objectstore.gov.bc.ca/gdwuts"
FAIB = "https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution"
TILES = [
    # the tile every earlier timing used: no FAIB product, so timing only, on its own UTM grid
    {"id": "083d047_2_3_4", "laz": f"{LIDARBC}/083/083d/2020/pointcloud/bc_083d047_2_3_4_xyes_8_utm11_2020.laz", "runs": 3},
    # FAIB complete: our basics on FAIB's BC Albers grid, against FAIB's own file
    {"id": "092k004_2_1_1", "laz": f"{LIDARBC}/092/092k/2024/pointcloud/bc_092k004_2_1_1_xyes_8_utm10_20240203_20240203.laz",
     "faib": f"{FAIB}/bc_092K004211_xli_bcalb_20240203_20240203_FAIB.zip", "runs": 3,
     "figure": "LidarBC 092K004 2.1.1 (2024), made on the GPU from the raw point cloud on FAIB's grid"},
    {"id": "093b097_4_3_3", "laz": f"{LIDARBC}/093/093b/2023/pointcloud/bc_093b097_4_3_3_xyes_8_utm10_20231022_20231022.laz",
     "faib": f"{FAIB}/bc_093B097433_xli_bcalb_20231022_20231022_FAIB.zip", "runs": 1},
]


def sh(cmd: str) -> str:
    print(f"$ {cmd}", flush=True)
    res = subprocess.run(["bash", "-lc", cmd], capture_output=True, text=True)
    out = (res.stdout + res.stderr).strip()
    print("\n".join(out.splitlines()[-20:]), flush=True)
    if res.returncode:
        raise RuntimeError(f"failed ({res.returncode}): {cmd}")
    return out


def run(cmd: list[str]) -> None:
    """A command with arguments passed as they are (a title may hold an apostrophe)."""
    print("$ " + " ".join(cmd), flush=True)
    res = subprocess.run(cmd, capture_output=True, text=True)
    print("\n".join((res.stdout + res.stderr).strip().splitlines()[-20:]), flush=True)
    if res.returncode:
        raise RuntimeError(f"failed ({res.returncode}): {cmd[1]}")


def measured_in(text: str) -> dict | None:
    line = next((l for l in reversed(text.strip().splitlines()) if l.startswith("MEASURED ")), None)
    return json.loads(line[9:]) if line else None


def measured(cmd: list[str], log: Path, result: str = "basics.json") -> dict:
    """Runs a measured process, or reads the run a stopped job already finished from its log."""
    done = log.parent / log.stem / result
    if done.exists() and log.exists() and (m := measured_in(log.read_text())) and m.get("returncode") == 0:
        print(f"kept {log.name}: {json.dumps(m)}", flush=True)
        return m
    res = subprocess.run([sys.executable, "-c", MEASURE, *cmd], capture_output=True, text=True)
    log.write_text(res.stdout + "\n" + res.stderr)
    print("\n".join((res.stdout + res.stderr).strip().splitlines()[-6:]), flush=True)
    return measured_in(res.stdout + res.stderr) or {"returncode": res.returncode}


def main():
    work, out = ROOT / "work", ROOT / "out"
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    sh("pip install -q 'laspy[lazrs]' rasterio pyproj psutil matplotlib")
    vm = {
        "gpu": sh("nvidia-smi --query-gpu=name,memory.total --format=csv,noheader"),
        "cpu": sh("lscpu | grep 'Model name' | sed 's/.*: *//'"),
        "cpus": os.cpu_count(),
        "memory_gb": round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30, 1),
        "python": platform.python_version(),
        "cupy": sh("python -c 'import cupy; print(cupy.__version__)'"),
    }
    summary = {"vm": vm, "tiles": {}}
    for tile in TILES:
        tid = tile["id"]
        d = work / tid
        d.mkdir(exist_ok=True)
        laz = d / Path(tile["laz"]).name
        if not laz.exists():
            t0 = time.time()
            sh(f"curl -fsS -o {laz} {tile['laz']}")
            summary.setdefault("download_s", {})[tid] = round(time.time() - t0, 1)
        grid = []
        if "faib" in tile:
            z = d / "faib.zip"
            if not z.exists():
                sh(f"curl -fsS -o {z} {tile['faib']}")
            with zipfile.ZipFile(z) as zf:
                name = next(n for n in zf.namelist() if n.endswith(".tif") and "bem_chm" in n)
                zf.extract(name, d)
            faib_tif = d / name
            grid = ["--grid", str(faib_tif)]
        runs = []
        for k in range(tile["runs"]):
            res = d / f"run{k}"
            m = measured([sys.executable, str(ROOT / "basics_gpu.py"), str(laz), str(res), *grid], d / f"run{k}.log")
            info = json.loads((res / "basics.json").read_text()) if (res / "basics.json").exists() else {}
            runs.append({"measured": m, "timings_s": info.get("timings_s")})
            if k == 0:
                summary["tiles"][tid] = {k2: v for k2, v in info.items() if k2 != "timings_s"}
        walls = [r["measured"].get("wall_s") for r in runs if r["measured"].get("returncode") == 0]
        summary["tiles"][tid]["runs"] = runs
        summary["tiles"][tid]["median_wall_s"] = statistics.median(walls) if walls else None
        last = d / f"run{tile['runs'] - 1}"
        (out / tid).mkdir(exist_ok=True)
        for f in ("basics.json",):
            (out / tid / f).write_bytes((last / f).read_bytes())
        if grid:
            cmd = [sys.executable, str(ROOT / "compare_basics.py"), str(last / "bem_chm.tif"), grid[1], str(out / tid)]
            if tile.get("figure"):
                cmd += ["--figure", tile["figure"]]
            run(cmd)
            summary["tiles"][tid]["compare"] = json.loads((out / tid / "compare.json").read_text())
        (out / "summary.json").write_text(json.dumps(summary, indent=1))
    with tarfile.open(out / "results.tar.gz", "w:gz") as tar:
        for p in out.rglob("*"):
            if p.is_file() and p.name != "results.tar.gz":
                tar.add(p, arcname=str(p.relative_to(out)))
    print("ALL DONE", flush=True)


if __name__ == "__main__":
    main()
