"""Runs one or more CHM engines on a Colab VM (started by `run_engines_on_colab.sh`), never on a
person's computer.

    python engines_job.py gpu lasr      # on the T4 VM: CuPy first, then lasR on its CPUs
    python engines_job.py pdal          # on a CPU VM of the same shape

Each engine is set up once (`/content/eng/.ready-<engine>`, with its setup seconds), then run on
every site in /content/eng/sites.json as its own process, so its wall time and peak memory (the
process tree's resident set and the GPU's memory, sampled every 0.5 s) are its own. A run counts as
done only when it returned 0 and wrote every product in `EXPECTED`. Engines given together run one
after the other, never at once: a parallel run on one VM would share its two CPUs and the speeds
would mean nothing. Results: /content/eng/out/<engine>_<site>.tar.gz.
"""

import json
import os
import platform
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from engine_common import MEASURE  # noqa: E402

ROOT = Path("/content/eng")
OUT = ROOT / "out"
OUT.mkdir(parents=True, exist_ok=True)
MAMBA = ROOT / "bin" / "micromamba"
PDAL_ENV = ROOT / "pdalenv"

SETUP = {
    "pdal": [
        f"mkdir -p {ROOT} && cd {ROOT} && curl -fsSL https://micro.mamba.pm/api/micromamba/linux-64/latest | tar -xj bin/micromamba",
        f"{MAMBA} create -y -q -p {PDAL_ENV} -c conda-forge pdal >/dev/null",
        "pip install -q 'laspy[lazrs]'",
    ],
    "whitebox": [
        "pip install -q 'laspy[lazrs]' whitebox rasterio psutil",
        "python -c 'import whitebox; whitebox.WhiteboxTools().version()'",
    ],
    "gpu": ["pip install -q 'laspy[lazrs]' rasterio"],
    "lasr": [
        "pip install -q 'laspy[lazrs]' rasterio",
        "Rscript -e \"if (!requireNamespace('lasR', quietly=TRUE)) install.packages('lasR', repos='https://r-lidar.r-universe.dev', Ncpus=2)\"",
    ],
}


def sh(cmd: str) -> float:
    t0 = time.time()
    print(f"$ {cmd}", flush=True)
    res = subprocess.run(["bash", "-lc", cmd], capture_output=True, text=True)
    print("\n".join((res.stdout + res.stderr).strip().splitlines()[-25:]), flush=True)
    if res.returncode:
        raise RuntimeError(f"failed ({res.returncode}): {cmd}")
    return round(time.time() - t0, 1)




def measured(cmd: list[str], log: Path) -> dict:
    """Wall seconds, the peak resident memory of the whole process tree (sampled every 0.5 s, so a
    spike shorter than that can be missed) and, on a GPU VM, the peak GPU memory in use above what was
    in use before the run."""
    print(f"$ {' '.join(cmd)}", flush=True)
    res = subprocess.run([sys.executable, "-c", MEASURE, *cmd], capture_output=True, text=True)
    log.write_text(res.stdout + "\n" + res.stderr)
    lines = (res.stdout + res.stderr).strip().splitlines()
    print("\n".join(lines[-15:]), flush=True)
    line = next((l for l in reversed(lines) if l.startswith("MEASURED ")), None)
    return json.loads(line[9:]) if line else {"returncode": res.returncode}


def vm_info() -> dict:
    gpu = subprocess.run(["bash", "-lc", "nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null"], capture_output=True, text=True).stdout.strip()
    return {
        "cpus": os.cpu_count(),
        "memory_gb": round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30, 1),
        "gpu": gpu or None,
        "python": platform.python_version(),
    }


def setup(engine: str) -> dict:
    marker = ROOT / f".ready-{engine}"
    if marker.exists():
        return json.loads(marker.read_text())
    took = sum(sh(cmd) for cmd in SETUP[engine])
    info = {"setup_s": round(took, 1)}
    marker.write_text(json.dumps(info))
    return info


def bounds(laz: Path) -> list[float]:
    """The tile's extent rounded out to whole metres, so every engine's 1 m and 0.5 m grids align with lidR's."""
    import math

    import laspy

    with laspy.open(laz) as f:
        h = f.header
        return [math.floor(h.x_min), math.floor(h.y_min), math.ceil(h.x_max), math.ceil(h.y_max)]


# What a run must write to count as done.
EXPECTED = {
    "pdal": ["p2r_1m", "p2r_050", "radius_050"],
    "whitebox": ["p2r_1m", "p2r_050", "tin_050", "pitfree_050", "dsm_050"],
    "gpu": ["p2r_1m", "p2r_050", "p2r_050_sub", "tin_050", "pitfree_050"],
    "lasr": ["p2r_1m", "p2r_050", "tin_050", "pitfree_050"],
}
PREFIX = {"pdal": "pdal", "whitebox": "wbt", "gpu": "gpu", "lasr": "lasr"}


def command(engine: str, laz: Path, out: Path, box: list[float]) -> list[str]:
    here = str(ROOT)
    nums = [str(v) for v in box]
    if engine == "pdal":
        return ["env", f"PATH={PDAL_ENV}/bin:{os.environ['PATH']}", sys.executable, f"{here}/engine_pdal.py", str(laz), str(out), *nums]
    if engine == "whitebox":
        return [sys.executable, f"{here}/engine_whitebox.py", str(laz), str(out), *nums]
    if engine == "gpu":
        return [sys.executable, f"{here}/engine_gpu.py", str(laz), str(out), *nums]
    if engine == "lasr":
        return ["Rscript", f"{here}/engine_lasr.R", str(laz), str(out)]
    raise ValueError(engine)


def finish_lasr(out: Path, box: list[float]):
    sys.path.insert(0, str(ROOT))
    from engine_common import finish

    work = out / "lasr_work"
    origins = finish(work, out, "lasr", tuple(box), {"p2r_1m": 1.0, "p2r_050": 0.5, "tin_050": 0.5},
                     [f"pf_{th:02d}" for th in (0, 2, 5, 10, 15, 20, 25, 30)])
    info = json.loads((out / "lasr.json").read_text())
    info["native_origins"] = origins
    (out / "lasr.json").write_text(json.dumps(info, indent=1))
    shutil.rmtree(work)


def run(engine: str, site: dict, vm: dict):
    work = ROOT / "work" / site["id"]
    work.mkdir(parents=True, exist_ok=True)
    laz = work / Path(site["laz_url"]).name
    record = {"engine": engine, "site": site["id"], "vm": vm}
    if not laz.exists():
        record["download_s"] = sh(f"curl -fsS -o '{laz}' '{site['laz_url']}'")
    box = bounds(laz)
    record["bounds"] = box
    out = OUT / f"{engine}_{site['id']}"
    out.mkdir(parents=True, exist_ok=True)
    record["run"] = measured(command(engine, laz, out, box), out / f"{engine}.log")
    if engine == "lasr" and record["run"].get("returncode") == 0:
        t0 = time.time()
        finish_lasr(out, box)
        record["run"]["align_s"] = round(time.time() - t0, 2)
    own = out / f"{engine}.json"
    if own.exists():
        record["engine_info"] = json.loads(own.read_text())
    missing = [p for p in EXPECTED[engine] if not (out / f"{PREFIX[engine]}_{p}.tif").exists()]
    ok = record["run"].get("returncode") == 0 and not missing
    record["status"] = "ok" if ok else "failed"
    record["missing_products"] = missing
    (out / "record.json").write_text(json.dumps(record, indent=1))
    # Only a run that finished and wrote every product counts as done; a failed run is kept for
    # diagnosis under its own name and is tried again next time.
    shutil.make_archive(str(out) + ("" if ok else ".failed"), "gztar", out)
    print(json.dumps(record), flush=True)

engines = sys.argv[1:]
vm = vm_info()
print(json.dumps(vm), flush=True)
for engine in engines:
    try:
        vm_engine = {**vm, **setup(engine)}
    except Exception as error:
        print(f"{engine}: setup failed: {error}", flush=True)
        continue
    for site in json.loads((ROOT / "sites.json").read_text()):
        if (OUT / f"{engine}_{site['id']}.tar.gz").exists():
            print(f"{engine} {site['id']}: done already", flush=True)
            continue
        try:
            run(engine, site, vm_engine)
        except Exception as error:
            print(f"{engine} {site['id']}: {error}", flush=True)
