"""Run `area_products_job.py` for one or more areas of a polygon layer on cloud VMs, from your own
machine, through the Colab CLI: the standard pathway from an area to its 1 m bare earth, CHM, slope
and classes in a Google Drive folder (`docs/lidar-area-products.md`).

    pip install google-colab-cli && colab sessions          # once: sign in
    python3 run_area_products.py --shp AREAS.shp --field NAME --value A [--value B ...] \\
        --drive "Folder/Sub" [--vms 4] [--gpu L4] [--format lerc-deflate] [--state DIR] [--keep]

- **Areas** are the layer's features where FIELD == VALUE, run one after another; each VM moves to
  the next area's tiles as soon as the current area has none left to hand out.
- **VMs**: `--vms N` CPU machines with high RAM (or one GPU each with `--gpu`). Each is given the
  code (this folder, `../rs_tile` and `../../area-run/mosaic.py`), builds the engine and checks that
  its GDAL can write `--format`. A VM the service takes back is replaced and its tiles handed out again.
- **Drive** asks for consent on each VM. The run prints `MOUNT <vm> <link>`: open the link, allow,
  then create the file `STATE/go-<vm>` (or `STATE/go` for every VM) and the run presses Enter for
  you. Tiles go straight to `My Drive/<--drive>/<folder>/tiles` as each is made.
- **Folders** are named `--folder` (default `{name}_LiDAR_{years}_1m`): `{name}` is the value with
  spaces as underscores, `{years}` the flight year holding at least 75 % of the tiles, else the span
  of the years holding at least 10 % each. A name, once chosen, is kept in STATE.
- **Sharing out**: an area's tiles still to make are split into runs in raster order, one per VM.
  When a VM is idle and another still has `--steal` tiles or more left, that run is stopped and its
  remaining tiles split between the two. When nothing is left the tiles are listed again, and once
  every tile is made (or three rounds have not made the rest) one VM writes the mosaics, the derived
  rasters and the records.
- **Resuming**: STATE (default `./area-products-state`) holds the VMs, the folders and each run.
  Run the same command again to follow it; a tile already in the Drive folder is never made again.
- **Records**: `run.json`, `products.json`, `README.txt` and `tiles.csv` of each area are copied to
  STATE/results/<folder>/. Keep STATE outside the repository: it names the areas.
"""

from __future__ import annotations

import argparse
import json
import shlex
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent / "area-run"))
from run_area_on_colab import colab, exec_py

sys.path.insert(0, str(HERE))
from area_products_job import DEFAULT_FORMAT, FORMATS

ROOT = "/content/ap"
JOB_WORK = "/content/area_products"  # the job's own working folder (area_products_job.WORK)
ROUNDS = 3


def log(state_dir: Path, *words):
    line = time.strftime("%H:%M:%S ") + " ".join(str(w) for w in words)
    print(line, flush=True)
    with open(state_dir / "run.log", "a") as f:
        f.write(line + "\n")


def folder_name(template: str, value: str, years: dict[str, int]) -> str:
    total = sum(years.values()) or 1
    top = max(years, key=lambda y: years[y]) if years else "unknown"
    if years and years[top] / total >= 0.75:
        span = top
    else:
        kept = sorted(int(y) for y, n in years.items() if n / total >= 0.10) or [int(top)]
        span = str(kept[0]) if kept[0] == kept[-1] else f"{kept[0]}-{kept[-1]}"
    return template.format(name=value.strip().replace(" ", "_"), years=span)


def bundle(dest: Path) -> Path:
    """The code a VM needs, as `pipe/{rs_tile,fieldwork,area-run}`; never the engine's build folder."""
    tgz = dest / "pipe.tgz"
    rs = HERE.parent / "rs_tile"
    with tarfile.open(tgz, "w:gz") as t:
        for p in sorted(rs.rglob("*")):
            rel = p.relative_to(rs)
            if p.is_file() and rel.parts[0] not in ("target",):
                t.add(p, f"pipe/rs_tile/{rel}")
        for p in sorted(HERE.glob("*.py")):
            t.add(p, f"pipe/fieldwork/{p.name}")
        t.add(HERE.parent.parent / "area-run" / "mosaic.py", "pipe/area-run/mosaic.py")
    return tgz


ENV = f"""
. $HOME/.cargo/env 2>/dev/null || true
export RS_TILE_BIN={ROOT}/pipe/rs_tile/target/release/rs_tile
CPU="--cpu"
if nvidia-smi >/dev/null 2>&1; then export WGPU_BACKEND=gl; CPU=""; fi
cd {ROOT}/pipe/fieldwork
"""

SETUP = f"""set -eo pipefail
cd {ROOT} && rm -rf pipe && tar xzf pipe.tgz
pip -q install rasterio geopandas pyogrio pyproj shapely 2>&1 | tail -1
command -v cargo >/dev/null || [ -f $HOME/.cargo/env ] || (curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal >/dev/null 2>&1)
. $HOME/.cargo/env
FEAT=""
if nvidia-smi >/dev/null 2>&1; then
  FEAT="--features gpu"
  mkdir -p /usr/share/glvnd/egl_vendor.d
  [ -f /usr/share/glvnd/egl_vendor.d/10_nvidia.json ] || echo '{{"file_format_version": "1.0.0", "ICD": {{"library_path": "libEGL_nvidia.so.0"}}}}' > /usr/share/glvnd/egl_vendor.d/10_nvidia.json
fi
(cd {ROOT}/pipe/rs_tile && cargo build --release $FEAT 2>&1 | tail -2)
test -x {ROOT}/pipe/rs_tile/target/release/rs_tile
"""


def start_code(job: str, script: str) -> str:
    return f"""
import os, pathlib, subprocess
d = pathlib.Path({ROOT!r}) / "jobs" / {job!r}
d.mkdir(parents=True, exist_ok=True)
for f in ("exit", "log"):
    (d / f).unlink(missing_ok=True)
(d / "cmd.sh").write_text({script!r})
p = subprocess.Popen(["bash", "-c", f"bash {{d}}/cmd.sh > {{d}}/log 2>&1; echo $? > {{d}}/exit"], start_new_session=True)
(d / "pid").write_text(str(p.pid))
print("STARTED", p.pid)
"""


def poll_code(job: str) -> str:
    return f"""
import json, pathlib
d = pathlib.Path({ROOT!r}) / "jobs" / {job!r}
log = (d / "log").read_text(errors="replace").splitlines() if (d / "log").exists() else []
ex = (d / "exit").read_text().strip() if (d / "exit").exists() else None
keep = [l for l in log if l.startswith(("PLAN ", "PART DONE", "FORMAT OK", "area_ha", "part ", "Traceback", "SystemExit"))]
print("POLL", json.dumps({{"exit": ex, "lines": len(log), "tiles": sum(l.startswith("tile {{") for l in log),
                          "keep": keep[-6:], "tail": log[-4:]}}))
"""


def kill_code(job: str) -> str:
    return f"""
import os, pathlib, signal
p = pathlib.Path({ROOT!r}) / "jobs" / {job!r} / "pid"
try:
    os.killpg(int(p.read_text()), signal.SIGTERM)
    print("KILLED")
except Exception as e:
    print("KILL", e)
"""


def parse(out: str, tag: str):
    for line in out.splitlines():
        if line.startswith(tag + " "):
            return json.loads(line[len(tag) + 1:])
    return None


class Run:
    def __init__(self, a):
        self.a = a
        self.dir = a.state
        self.dir.mkdir(parents=True, exist_ok=True)
        f = self.dir / "state.json"
        self.s = json.loads(f.read_text()) if f.exists() else {"vms": {}, "areas": [], "next_job": 1, "next_vm": 1}
        known = {x["value"] for x in self.s["areas"]}
        for v in a.value:
            if v not in known:
                self.s["areas"].append({"value": v, "folder": None, "phase": "plan", "pending": [], "running": {}, "rounds": 0})
        self.mounts: dict[str, threading.Thread] = {}
        self.save()

    def save(self):
        tmp = self.dir / "state.json.part"
        tmp.write_text(json.dumps(self.s, indent=1))
        tmp.replace(self.dir / "state.json")

    def say(self, *w):
        log(self.dir, *w)

    # ---- VMs ----------------------------------------------------------------------------------
    def new_vm(self):
        name = f"{self.a.prefix}{self.s['next_vm']}"
        self.s["next_vm"] += 1
        args = ["new", "-s", name] + (["--gpu", self.a.gpu] if self.a.gpu else ["--high-mem"])
        try:
            colab(*args, timeout=600)
        except (RuntimeError, subprocess.TimeoutExpired) as e:
            self.say("could not start", name, str(e)[-300:])
            return None
        self.s["vms"][name] = {"status": "new", "job": None, "misses": 0}
        self.say("started", name, self.a.gpu or "CPU high-mem")
        self.save()
        return name

    def alive(self) -> set[str]:
        out = colab("sessions", check=False, timeout=120)
        return {n for n in self.s["vms"] if n in out}

    def upload(self, vm: str):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            tgz = bundle(d)
            (d / "setup.sh").write_text(SETUP)
            exec_py(vm, f"import os; os.makedirs({ROOT + '/shared'!r}, exist_ok=True); print('ok')")
            colab("upload", "-s", vm, str(tgz), f"{ROOT}/pipe.tgz", timeout=900)
            colab("upload", "-s", vm, str(d / "setup.sh"), f"{ROOT}/setup.sh", timeout=300)
        shp = self.a.shp
        for p in sorted(shp.parent.glob(shp.stem + ".*")):
            colab("upload", "-s", vm, str(p), f"{ROOT}/shared/{p.name}", timeout=600)

    def refresh(self, vm: str):
        """A VM set up by an earlier launch takes the job's current code (the engine is not rebuilt)."""
        for p in (HERE / "area_products_job.py", HERE / "area_rs_job.py", HERE.parent.parent / "area-run" / "mosaic.py"):
            sub = "area-run" if p.name == "mosaic.py" else "fieldwork"
            colab("upload", "-s", vm, str(p), f"{ROOT}/pipe/{sub}/{p.name}", check=False, timeout=300)

    def remote_shp(self) -> str:
        return f"{ROOT}/shared/{self.a.shp.name}"

    def job_args(self, value: str) -> str:
        return f"--shp {shlex.quote(self.remote_shp())} --field {shlex.quote(self.a.field)} --value {shlex.quote(value)} --format {self.a.format}"

    def start(self, vm: str, kind: str, area: dict | None, script: str, tiles=None) -> str:
        job = f"j{self.s['next_job']}"
        self.s["next_job"] += 1
        out = exec_py(vm, start_code(job, script), timeout=120)
        if "STARTED" not in out:
            self.say("could not start", kind, "on", vm, out[-300:])
            if area is not None:  # hand the work back
                if kind == "tiles":
                    area["pending"].insert(0, tiles)
                elif kind == "plan":
                    area["phase"] = "plan"
                elif kind == "mosaic":
                    area["phase"] = "mosaic-ready"
            self.vm_missed(vm)
            return ""
        self.s["vms"][vm]["job"] = {"id": job, "kind": kind, "area": area["value"] if area else None, "tiles": tiles or [], "t0": time.time()}
        if area is not None and kind == "tiles":
            area["running"][job] = {"vm": vm, "tiles": tiles}
        self.say(vm, "->", kind, area["value"] if area else "", f"({len(tiles)} tiles)" if tiles else "", job)
        self.save()
        return job

    def vm_missed(self, vm: str):
        v = self.s["vms"][vm]
        v["misses"] = v.get("misses", 0) + 1
        if v["misses"] >= 3 and vm not in self.alive():
            self.lose(vm)

    def lose(self, vm: str):
        v = self.s["vms"][vm]
        self.say(vm, "is gone")
        v["status"] = "lost"
        job = v.get("job")
        v["job"] = None
        if job:
            area = self.area(job["area"])
            if job["kind"] == "tiles" and area:
                area["running"].pop(job["id"], None)
                area["pending"].insert(0, job["tiles"])
            elif job["kind"] == "plan" and area:
                area["phase"] = "plan"
            elif job["kind"] == "mosaic" and area:
                area["phase"] = "mosaic-ready"
        self.save()

    def area(self, value):
        return next((x for x in self.s["areas"] if x["value"] == value), None)

    def mount(self, vm: str):
        """`colab drivemount` waits for Enter after consent; it is pressed once STATE/go-<vm> or STATE/go exists."""

        def run():
            p = subprocess.Popen(["colab", "drivemount", "-s", vm], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, text=True, bufsize=1)
            url = None
            for line in p.stdout:
                if "https://accounts.google.com" in line and not url:
                    url = line.strip()
                    self.say("MOUNT", vm, url)
                    (self.dir / f"mount-{vm}.url").write_text(url + "\n")
                    while not ((self.dir / f"go-{vm}").exists() or (self.dir / "go").exists()):
                        time.sleep(5)
                    p.stdin.write("\n")
                    p.stdin.flush()
                    (self.dir / f"go-{vm}").unlink(missing_ok=True)
            p.wait()

        t = threading.Thread(target=run, daemon=True)
        t.start()
        self.mounts[vm] = t

    def mounted(self, vm: str) -> bool:
        return "MOUNTED True" in exec_py(vm, "import os; print('MOUNTED', os.path.ismount('/content/drive'))", timeout=60, tries=2)

    # ---- the work -----------------------------------------------------------------------------
    def out_dir(self, area: dict) -> str:
        return f"/content/drive/MyDrive/{self.a.drive}/{area['folder']}"

    def tiles_script(self, area: dict, job: str, tiles: list[str]) -> str:
        return ENV + f"""
mkdir -p {ROOT}/only && printf '%s\\n' {' '.join(tiles)} > {ROOT}/only/{job}.txt
if ls {JOB_WORK}/out/tiles/*.tif >/dev/null 2>&1; then mv {JOB_WORK} {JOB_WORK}.waiting.{job}; else rm -rf {JOB_WORK}; fi
python3 area_products_job.py {shlex.quote(self.out_dir(area))} {self.job_args(area['value'])} --part 1/1 --only {ROOT}/only/{job}.txt --label {job} $CPU
"""

    def assign(self, vm: str):
        # 1. an area whose tiles are all made: its mosaic
        for area in self.s["areas"]:
            if area["phase"] == "mosaic-ready":
                area["phase"] = "mosaic"
                self.start(vm, "mosaic", area, ENV + f"python3 area_products_job.py {shlex.quote(self.out_dir(area))} {self.job_args(area['value'])} --mosaic-only\n")
                return
        # 2. an area to list (the first one only: later areas wait their turn)
        for area in self.s["areas"]:
            if area["phase"] == "plan":
                area["phase"] = "planning"
                self.start(vm, "plan", area, ENV + f"python3 area_products_job.py {ROOT}/plan-out {self.job_args(area['value'])} --plan\n")
                return
            if area["phase"] == "planning":
                break
        # 3. tiles waiting to be handed out
        for area in self.s["areas"]:
            if area["phase"] == "tiles" and area["pending"]:
                tiles = area["pending"].pop(0)
                job = f"j{self.s['next_job']}"
                self.start(vm, "tiles", area, self.tiles_script(area, job, tiles), tiles)
                return
        # 4. share a slow run's remaining tiles
        best = None
        for area in self.s["areas"]:
            if area["phase"] != "tiles":
                continue
            made = self.made(area, vm)
            if made is None:
                return
            for job, r in area["running"].items():
                left = [t for t in r["tiles"] if t not in made]
                if len(left) >= self.a.steal and (best is None or len(left) > len(best[2])):
                    best = (area, job, left)
        if best:
            area, job, left = best
            slow = area["running"][job]["vm"]
            exec_py(slow, kill_code(job), timeout=60)
            area["running"].pop(job)
            self.s["vms"][slow]["job"] = None
            half = len(left) // 2
            self.say("sharing", len(left), "tiles of", job, "between", slow, "and", vm)
            for who, part in ((slow, left[:half]), (vm, left[half:])):
                j = f"j{self.s['next_job']}"
                self.start(who, "tiles", area, self.tiles_script(area, j, part), part)

    def made(self, area: dict, vm: str) -> set[str] | None:
        code = f"""
import os, json
d = {self.out_dir(area) + '/tiles'!r}
print("MADE", json.dumps(sorted(f.split("_bem_chm")[0] for f in os.listdir(d) if f.endswith("_bem_chm.tif")) if os.path.isdir(d) else []))
"""
        got = parse(exec_py(vm, code, timeout=120), "MADE")
        return None if got is None else set(got)

    def finished(self, vm: str, job: dict, info: dict):
        area = self.area(job["area"])
        ok = info["exit"] == "0"
        kind = job["kind"]
        if not ok:
            self.say(vm, kind, job["id"], "FAILED exit", info["exit"], " | ".join(info["tail"])[-500:])
        if kind == "setup":
            self.s["vms"][vm]["status"] = "mounting" if ok else "broken"
            if ok:
                self.say(vm, "ready to mount;", " ".join(k for k in info["keep"] if k.startswith("FORMAT OK"))[:200])
        elif kind == "plan":
            plan = next((json.loads(k[5:]) for k in info["keep"] if k.startswith("PLAN ")), None)
            if not ok or plan is None:
                area["phase"] = "plan"
                area["plan_failures"] = area.get("plan_failures", 0) + 1
                if area["plan_failures"] >= 3:
                    area["phase"] = "failed"
                return
            if not area["folder"]:
                area["folder"] = folder_name(self.a.folder, area["value"], plan["years"])
            area.update(area_ha=plan["area_ha"], tiles=plan["tiles"], years=plan["years"])
            made = self.made(area, vm) or set()
            left = [t for t in plan["left"] if t not in made]
            self.say(area["value"], "->", area["folder"], f"{plan['area_ha']} ha, {plan['tiles']} tiles, {len(left)} to make", plan["years"])
            if not left or area["rounds"] >= ROUNDS:
                area["phase"] = "mosaic-ready"
                return
            area["rounds"] += 1
            n = max(1, sum(v["status"] in ("ready", "mounting", "setup", "new") for v in self.s["vms"].values()))
            area["pending"] = [left[i * len(left) // n:(i + 1) * len(left) // n] for i in range(n)]
            area["pending"] = [p for p in area["pending"] if p]
            area["phase"] = "tiles"
        elif kind == "tiles":
            area["running"].pop(job["id"], None)
            if not area["running"] and not area["pending"]:
                area["phase"] = "plan"
        elif kind == "mosaic":
            if ok:
                area["phase"] = "done"
                self.records(vm, area)
            else:
                area["mosaic_failures"] = area.get("mosaic_failures", 0) + 1
                area["phase"] = "failed" if area["mosaic_failures"] >= 2 else "mosaic-ready"

    def records(self, vm: str, area: dict):
        dest = self.dir / "results" / area["folder"]
        dest.mkdir(parents=True, exist_ok=True)
        for f in ("run.json", "products.json", "README.txt", "tiles.csv"):
            colab("download", "-s", vm, f"{self.out_dir(area)}/{f}", str(dest / f), check=False, timeout=600)
        self.say(area["value"], "done; records in", dest)

    # ---- the loop -----------------------------------------------------------------------------
    def step(self):
        vms = self.s["vms"]
        live = [n for n, v in vms.items() if v["status"] not in ("lost", "broken")]
        while len(live) < self.a.vms and self.s["next_vm"] <= self.a.vms * 3:
            n = self.new_vm()
            if not n:
                break
            live.append(n)
        for vm in live:
            v = vms[vm]
            if v["status"] == "new":
                self.upload(vm)
                v["status"] = "setup"
                self.start(vm, "setup", None, f"bash {ROOT}/setup.sh\n" + ENV + f"python3 area_products_job.py {ROOT}/plan-out {self.job_args(self.s['areas'][0]['value'])} --check-format\n")
            elif v["status"] == "mounting":
                if self.mounted(vm):
                    v["status"] = "ready"
                    self.say(vm, "Drive mounted")
                elif vm not in self.mounts or not self.mounts[vm].is_alive():
                    self.mount(vm)
            job = v.get("job")
            if job:
                info = parse(exec_py(vm, poll_code(job["id"]), timeout=90, tries=2), "POLL")
                if info is None:
                    self.vm_missed(vm)
                    continue
                v["misses"] = 0
                if info["exit"] is not None:
                    v["job"] = None
                    self.finished(vm, job, info)
                elif time.time() - job.get("said", 0) > 600:
                    job["said"] = time.time()
                    self.say(vm, job["kind"], job["area"] or "", job["id"], f"{info['tiles']} tiles so far" if job["kind"] == "tiles" else "", "|", (info["tail"] or [""])[-1][:160])
            if v["status"] == "ready" and not v.get("job"):
                self.assign(vm)
        self.save()

    def done(self) -> bool:
        return all(x["phase"] in ("done", "failed") for x in self.s["areas"])

    def stop(self):
        for vm, v in self.s["vms"].items():
            if v["status"] not in ("lost", "stopped"):
                colab("stop", "-s", vm, check=False, timeout=300)
                v["status"] = "stopped"
        self.save()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--shp", type=Path, required=True, help="the polygon layer (its sidecar files beside it)")
    ap.add_argument("--field", required=True)
    ap.add_argument("--value", action="append", required=True, help="an area: features where FIELD == VALUE (repeat for more)")
    ap.add_argument("--drive", required=True, help="the folder under My Drive that holds each area's folder")
    ap.add_argument("--folder", default="{name}_LiDAR_{years}_1m", help="each area's folder name ({name}, {years})")
    ap.add_argument("--vms", type=int, default=4)
    ap.add_argument("--gpu", default="", help="T4, L4, ... (default: CPU machines with high RAM)")
    ap.add_argument("--format", default=DEFAULT_FORMAT, choices=list(FORMATS), help="how the measured rasters are stored")
    ap.add_argument("--steal", type=int, default=6, help="share a slow run's tiles when it has this many or more left")
    ap.add_argument("--prefix", default="ap", help="VM names: <prefix>1, <prefix>2, ...")
    ap.add_argument("--state", type=Path, default=Path("area-products-state"))
    ap.add_argument("--poll", type=int, default=60, help="seconds between looks at the VMs")
    ap.add_argument("--keep", action="store_true", help="leave the VMs running at the end")
    a = ap.parse_args()
    run = Run(a)
    alive = run.alive()
    for vm, v in run.s["vms"].items():
        if v["status"] in ("mounting", "ready") and vm in alive:
            run.refresh(vm)
    run.say("areas", [x["value"] for x in run.s["areas"]], "to", a.drive, "on", a.vms, "VMs,", a.format)
    while not run.done():
        run.step()
        time.sleep(a.poll)
    for x in run.s["areas"]:
        run.say(x["value"], x["phase"], x.get("folder"), x.get("area_ha"), "ha", x.get("tiles"), "tiles")
    if not a.keep:
        run.stop()


if __name__ == "__main__":
    main()
