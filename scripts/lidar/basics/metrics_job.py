"""Runs on a GPU VM (sent by `run_basics.sh metrics_job.py`), never on a person's computer.

For each tile FAIB has finished: downloads the LidarBC LAZ and FAIB's product ZIP to the VM, runs
`metrics_gpu.py` RUNS times as its own process (wall time and peak memory, as `basics_job.py`), and
compares the last run with FAIB's 20 m canopy metrics band by band (`compare_metrics.py`).
Results: /content/basics/out/results.tar.gz.
"""

import json
import statistics
import sys
import tarfile
import time
import zipfile
from pathlib import Path

ROOT = Path("/content/basics")
sys.path.insert(0, str(ROOT))
from basics_job import FAIB, LIDARBC, measured, run, sh  # noqa: E402

TILES = [
    {"id": "092k004_2_1_1", "laz": f"{LIDARBC}/092/092k/2024/pointcloud/bc_092k004_2_1_1_xyes_8_utm10_20240203_20240203.laz",
     "faib": f"{FAIB}/bc_092K004211_xli_bcalb_20240203_20240203_FAIB.zip", "runs": 2},
    {"id": "093b097_4_3_3", "laz": f"{LIDARBC}/093/093b/2023/pointcloud/bc_093b097_4_3_3_xyes_8_utm10_20231022_20231022.laz",
     "faib": f"{FAIB}/bc_093B097433_xli_bcalb_20231022_20231022_FAIB.zip", "runs": 1},
]


def main():
    work, out = ROOT / "work", ROOT / "out"
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    sh("pip install -q 'laspy[lazrs]' rasterio pyproj psutil")
    summary = {"gpu": sh("nvidia-smi --query-gpu=name,memory.total --format=csv,noheader"), "tiles": {}}
    for tile in TILES:
        tid = tile["id"]
        d = work / tid
        d.mkdir(exist_ok=True)
        laz = d / Path(tile["laz"]).name
        if not laz.exists():
            sh(f"curl -fsS -o {laz} {tile['laz']}")
        z = d / "faib.zip"
        if not z.exists():
            sh(f"curl -fsS -o {z} {tile['faib']}")
        found = {}
        with zipfile.ZipFile(z) as zf:
            for key in ("bem_chm", "csm"):
                name = next(n for n in zf.namelist() if n.endswith(".tif") and f"_{key}_" in n)
                zf.extract(name, d)
                found[key] = d / name
        runs = []
        for k in range(tile["runs"]):
            res = d / f"metrics{k}"
            m = measured([sys.executable, str(ROOT / "metrics_gpu.py"), str(laz), str(res), "--grid", str(found["bem_chm"]),
                          "--cells", str(found["csm"])], d / f"metrics{k}.log", "metrics.json")
            info = json.loads((res / "metrics.json").read_text()) if (res / "metrics.json").exists() else {}
            runs.append({"measured": m, "timings_s": info.get("timings_s")})
            if k == 0:
                summary["tiles"][tid] = {k2: v for k2, v in info.items() if k2 != "timings_s"}
        walls = [r["measured"].get("wall_s") for r in runs if r["measured"].get("returncode") == 0]
        summary["tiles"][tid]["runs"] = runs
        summary["tiles"][tid]["median_wall_s"] = statistics.median(walls) if walls else None
        last = d / f"metrics{tile['runs'] - 1}"
        (out / tid).mkdir(exist_ok=True)
        for f in ("metrics.json", "metrics.npz"):
            (out / tid / f).write_bytes((last / f).read_bytes())
        (out / tid / "faib_csm.tif").write_bytes(found["csm"].read_bytes())
        try:
            run([sys.executable, "-I", str(ROOT / "compare_metrics.py"), str(last / "metrics.npz"), str(found["csm"]), str(out / tid)])
            summary["tiles"][tid]["compare"] = json.loads((out / tid / "compare_metrics.json").read_text())
        except RuntimeError as e:  # the readings are kept; the comparison can be run again from them
            summary["tiles"][tid]["compare_error"] = str(e)
        (out / "summary.json").write_text(json.dumps(summary, indent=1))
    with tarfile.open(out / "results.tar.gz", "w:gz") as tar:
        for p in out.rglob("*"):
            if p.is_file() and p.name != "results.tar.gz":
                tar.add(p, arcname=str(p.relative_to(out)))
    print("ALL DONE", flush=True)


if __name__ == "__main__":
    main()
