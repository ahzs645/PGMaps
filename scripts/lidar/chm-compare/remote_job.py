"""Runs on the Colab VM (sent by `run_on_colab.sh` through `colab exec -f`), never on a person's computer.

Sets the VM up once (lidR from r2u's Ubuntu binaries, rasterio and lerc from PyPI), then for each
site in /content/chm/sites.json: downloads the LAZ to the VM, runs `chm_lidr.R`, runs
`compare_chm.py`, and records how long each stage took (`speed.json`, copied into `summary.json`).
Results go to /content/chm/out/<site id>/ for `colab download`.
"""

import json
import os
import platform
import shutil
import subprocess
import time
from pathlib import Path

ROOT = Path("/content/chm")
OUT = ROOT / "out"
OUT.mkdir(parents=True, exist_ok=True)


def sh(cmd: str, log: Path | None = None) -> float:
    t0 = time.time()
    print(f"$ {cmd}", flush=True)
    res = subprocess.run(["bash", "-lc", cmd], capture_output=True, text=True)
    if log:
        log.write_text(res.stdout + "\n" + res.stderr)
    tail = (res.stdout + res.stderr).strip().splitlines()[-25:]
    print("\n".join(tail), flush=True)
    if res.returncode:
        raise RuntimeError(f"failed ({res.returncode}): {cmd}")
    return round(time.time() - t0, 1)


def setup() -> dict:
    marker = ROOT / ".ready"
    if marker.exists():
        return json.loads(marker.read_text())
    codename = subprocess.run(["lsb_release", "-cs"], capture_output=True, text=True).stdout.strip()
    took = {}
    took["python_s"] = sh("pip install -q rasterio lerc requests scipy matplotlib")
    # r2u: CRAN as Ubuntu binaries, so lidR, terra and sf install in a minute, not half an hour.
    took["r_s"] = sh(
        f"curl -fsSL https://raw.githubusercontent.com/eddelbuettel/r2u/master/inst/scripts/add_cranapt_{codename}.sh"
        " | bash >/dev/null && apt-get install -y -qq r-cran-lidr r-cran-terra r-cran-sf r-cran-jsonlite r-cran-future >/dev/null"
        " && Rscript -e 'cat(as.character(packageVersion(\"lidR\")))'"
    )
    info = {
        "ubuntu": codename,
        "cpus": os.cpu_count(),
        "memory_gb": round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30, 1),
        "python": platform.python_version(),
        "setup": took,
    }
    marker.write_text(json.dumps(info))
    return info


def run_site(site: dict, vm: dict):
    work = ROOT / "work" / site["id"]
    lidr = work / "lidr"
    out = OUT / site["id"]
    work.mkdir(parents=True, exist_ok=True)
    laz = work / Path(site["laz_url"]).name
    speed = {"vm": vm}
    t0 = time.time()
    if not laz.exists():
        speed["download_s"] = sh(f"curl -fsS -o '{laz}' '{site['laz_url']}'")
    speed["laz_mb"] = round(laz.stat().st_size / 2**20, 1)
    speed["download_mb_s"] = round(speed["laz_mb"] / speed["download_s"], 1) if speed.get("download_s") else None
    speed["lidr_s"] = sh(f"Rscript {ROOT}/chm_lidr.R '{laz}' '{lidr}'", log=work / "lidr.log")
    info = json.loads((lidr / "lidr.json").read_text())
    speed["points"] = info["points"]
    speed["points_per_s_all_methods"] = round(info["points"] / speed["lidr_s"])
    (lidr / "speed.json").write_text(json.dumps(speed))
    (work / "site.json").write_text(json.dumps(site))
    sh(f"python {ROOT}/compare_chm.py '{lidr}' '{work / 'site.json'}' '{out}'", log=work / "compare.log")
    summary = json.loads((out / "summary.json").read_text())
    summary["speed"]["total_s"] = round(time.time() - t0, 1)
    (out / "summary.json").write_text(json.dumps(summary, indent=1))
    for npy in out.glob("*.npy"):
        npy.unlink()
    shutil.copy(work / "lidr.log", out / "lidr.log")
    shutil.make_archive(str(OUT / site["id"]), "gztar", out)
    print(json.dumps(summary["speed"], indent=1), flush=True)


vm = setup()
print(json.dumps(vm), flush=True)
for site in json.loads((ROOT / "sites.json").read_text()):
    if (OUT / f"{site['id']}.tar.gz").exists():
        print(f"{site['id']}: done already", flush=True)
        continue
    try:
        run_site(site, vm)
    except Exception as error:
        print(f"{site['id']}: {error}", flush=True)
