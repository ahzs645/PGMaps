"""Make an area's 1 m CHM, bare earth and slope on Colab GPUs through the Colab CLI, from the tile
list `../area-estimate/area_estimate.py` writes. The LAZ goes straight from LidarBC to the VMs; only
the rasters come back, tile by tile as each is made.

    pip install google-colab-cli && colab sessions        # once: sign in
    python3 run_area_on_colab.py TILES.csv RESULTS_DIR [--gpu T4] [--vms 1] [--limit N]
        [--tiles 093j009_1_3_4,...] [--name area] [--high-mem] [--keep] [--drive FOLDER]
        [--fetchers N] [--ahead N]

- **--vms N** starts N VMs of one GPU each (Colab gives one GPU a VM) and splits the tiles between
  them by returns, in map sheet order, so each VM gets about the same work and most neighbours stay
  together. Your Colab plan decides how many may run at once; a VM that cannot be started is
  reported and its tiles go to the others.
- Every tile's ground takes its neighbours' returns within 20 m (`edges.py`). A neighbour on another
  VM, or one already made, is read for that alone: a second VM reads about a third more tiles in all.
- A VM already running under the same name is followed, never started twice, and a VM's job skips
  tiles it already made: run the command again to resume after an interruption.
- **--drive FOLDER** writes the rasters to that folder of your Google Drive (My Drive/FOLDER) and
  brings nothing but the timings back. Drive asks for consent on each VM: the run waits, printing
  the `colab drivemount -s <vm>` command to run for each one (open its link, allow, press Enter).
- Results: RESULTS_DIR/<maptile>_{chm,bem,slope_pct}_1m.tif (not with --drive) and <maptile>.json
  (timings), plus `vm-<i>.json` (each VM's GPU and CPUs) and `run.log`. Keep RESULTS_DIR and the tile list outside the
  repository when the area is someone else's.
"""

import argparse
import csv
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES = [HERE / "tile_products.py", HERE / "area_job.py", HERE / "edges.py", HERE.parent / "chm-compare" / "engine_gpu.py"]
REMOTE = "/content/area"
SUFFIXES = ("_chm_1m.tif", "_bem_1m.tif", "_slope_pct_1m.tif", ".json")


def colab(*args, check=True, timeout=None) -> str:
    try:
        res = subprocess.run(["colab", *args], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=timeout)
    except subprocess.TimeoutExpired:
        if check:
            raise
        return ""  # a check that hung: the next poll asks again
    out = "\n".join(line for line in (res.stdout + res.stderr).splitlines() if not line.startswith("[colab]"))
    if check and res.returncode:
        raise RuntimeError(f"colab {' '.join(args)} failed: {out[-800:]}")
    return out


def exec_py(session: str, code: str, timeout=180, tries=4) -> str:
    """Runs code in the VM's kernel. The CLI's connection to it drops now and then ("Connection was
    lost", or a call that never returns); that is retried, and "" means no answer, never "no"."""
    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False) as f:
        f.write(code)
    for attempt in range(tries):
        out = colab("exec", "-s", session, "--timeout", str(timeout), "-f", f.name, check=False, timeout=timeout + 60)
        if out and "Traceback (most recent call last)" not in out:
            return out
        time.sleep(15 * (attempt + 1))
    return ""


def split(rows, n):
    """Runs of map sheets with about the same returns each; sheet numbers keep neighbours together."""
    shares = [[] for _ in range(n)]
    total, before = sum(int(r["points"]) for r in rows), 0
    for r in sorted(rows, key=lambda r: r["maptile"]):
        shares[min(n - 1, int((before + int(r["points"]) / 2) * n / total))].append(r)
        before += int(r["points"])
    return [s for s in shares if s]


def write_rows(rows) -> str:
    with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False, newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return f.name


START = f"""
import os, subprocess
running = subprocess.run(["pgrep", "-f", "area_job.py"], capture_output=True).returncode == 0
if running:
    print("RUNNING")
else:
    for f in ("job.done", "job.failed"):
        if os.path.exists("{REMOTE}/" + f): os.remove("{REMOTE}/" + f)
    subprocess.Popen("cd {REMOTE} && nohup python -u area_job.py __ARGS__ >> job.log 2>&1 && touch job.done || touch job.failed",
                     shell=True, start_new_session=True)
    print("STARTED")
"""

POLL = f"""
import os
log = open("{REMOTE}/job.log").read() if os.path.exists("{REMOTE}/job.log") else ""
seen = int(open("{REMOTE}/job.seen").read() or 0) if os.path.exists("{REMOTE}/job.seen") else 0
print(log[seen:], end="")
open("{REMOTE}/job.seen", "w").write(str(len(log)))
print("\\nJOB DONE" if os.path.exists("{REMOTE}/job.done") else "\\nJOB FAILED" if os.path.exists("{REMOTE}/job.failed") else "")
"""


def main():
    p = argparse.ArgumentParser()
    p.add_argument("tiles")
    p.add_argument("results")
    p.add_argument("--gpu", default="T4")
    p.add_argument("--vms", type=int, default=1)
    p.add_argument("--limit", type=int)
    p.add_argument("--fetchers", type=int, help="Concurrent downloads on each VM")
    p.add_argument("--ahead", type=int, help="Outstanding LAZ files per VM including downloads")
    p.add_argument("--tiles", dest="only", help="comma-separated map tiles to run (default: all)")
    p.add_argument("--name", default="area")
    p.add_argument("--high-mem", action="store_true")
    p.add_argument("--keep", action="store_true", help="leave the VMs running at the end")
    p.add_argument("--drive", help="write the rasters to My Drive/DRIVE instead of downloading them")
    a = p.parse_args()
    if any(n is not None and n < 1 for n in (a.fetchers, a.ahead)):
        p.error("--fetchers and --ahead must be positive")
    results = Path(a.results)
    results.mkdir(parents=True, exist_ok=True)
    rows = area = list(csv.DictReader(open(a.tiles)))
    if a.only:
        wanted = set(a.only.split(","))
        rows = [r for r in rows if r["maptile"] in wanted]
    rows = [r for r in rows if not (results / f"{r['maptile']}.json").exists()]
    if not rows:
        print("every tile is already in", results)
        return
    log = open(results / "run.log", "a")

    def say(msg):
        line = f"{time.strftime('%H:%M:%S')} {msg}"
        print(line, flush=True)
        log.write(line + "\n")
        log.flush()

    existing = colab("sessions", check=False)
    sessions = []
    for i in range(a.vms):
        s = f"{a.name}-{a.gpu.lower()}-{i}"
        if f"[{s}]" not in existing:
            try:
                colab("new", "-s", s, "--gpu", a.gpu, *(["--high-mem"] if a.high_mem else []), timeout=900)
            except Exception as e:  # noqa: BLE001 - the plan may allow fewer VMs
                say(f"could not start {s}: {e}")
                continue
        sessions.append(s)
    if not sessions:
        sys.exit("no VM could be started")
    say(f"{len(rows)} tiles on {len(sessions)} {a.gpu} VM(s): {', '.join(sessions)}")

    out_dir = f"/content/drive/MyDrive/{a.drive}" if a.drive else f"{REMOTE}/out"
    if a.drive:
        check = "import os; print('MOUNTED' if os.path.isdir('/content/drive/MyDrive') else 'NOT')"
        waiting = [s for s in sessions if "MOUNTED" not in exec_py(s, check)]
        if waiting:
            say("mount Google Drive on each VM, in a terminal: " + " ; ".join(f"colab drivemount -s {s}" for s in waiting))
        while waiting:
            time.sleep(15)
            waiting = [s for s in waiting if "MOUNTED" not in exec_py(s, check)]
        say(f"Drive mounted; rasters go to My Drive/{a.drive}")
    if a.drive:
        # a tile already in the Drive folder (a run before this one) is not sent again
        listing = exec_py(sessions[0], f"import os; d='{out_dir}'; print(' '.join(f[:-5] for f in os.listdir(d) if f.endswith('.json')) if os.path.isdir(d) else '')")
        on_drive = set(listing.split())
        rows = [r for r in rows if r["maptile"] not in on_drive]
        if not rows:
            say(f"every tile is already in My Drive/{a.drive}")
            return
    shares = split(rows, len(sessions))
    for s, share in zip(sessions, shares):
        exec_py(s, f"import os; os.makedirs('{REMOTE}', exist_ok=True)")
        for f in FILES:
            colab("upload", "-s", s, str(f), f"{REMOTE}/{f.name}")
        colab("upload", "-s", s, write_rows(share), f"{REMOTE}/tiles.csv")
        colab("upload", "-s", s, write_rows(area), f"{REMOTE}/area_tiles.csv")
        args = (f"--limit {a.limit} " if a.limit else "") + f"--out '{out_dir}'"
        if a.fetchers:
            args += f" --fetchers {a.fetchers}"
        if a.ahead:
            args += f" --ahead {a.ahead}"
        out = exec_py(s, START.replace("__ARGS__", args))
        if "RUNNING" not in out and "STARTED" not in out:
            sys.exit(f"{s}: no answer from the VM about its job; run this again")
        say(f"{s}: {'following the job already running' if 'RUNNING' in out else 'started'}, {len(share)} tiles, "
            f"{sum(int(r['points']) for r in share) / 1e9:.1f} billion returns")

    live = set(sessions)
    while live:
        time.sleep(60)
        for s in sorted(live):
            out = exec_py(s, POLL, timeout=120)
            for line in out.splitlines():
                if not line.strip() or line.startswith("JOB "):
                    continue
                say(f"{s} | {line}")
                if line.startswith("VM "):
                    (results / f"vm-{s}.json").write_text(line[3:])
                if line.startswith("TILE "):
                    name = line.split()[1]
                    for suffix in SUFFIXES if not a.drive else (".json",):
                        colab("download", "-s", s, f"{out_dir}/{name}{suffix}", str(results / f"{name}{suffix}"), check=False, timeout=600)
            if "JOB DONE" in out or "JOB FAILED" in out:
                # every tile the VM made, in case a poll's lines were missed (an interrupted run)
                made = exec_py(s, f"import os; print(' '.join(f[:-5] for f in os.listdir('{out_dir}') if f.endswith('.json') and f not in ('vm.json', 'failed.json')))")
                for name in made.split():
                    for suffix in SUFFIXES if not a.drive else (".json",):
                        if not (results / f"{name}{suffix}").exists():
                            colab("download", "-s", s, f"{out_dir}/{name}{suffix}", str(results / f"{name}{suffix}"), check=False, timeout=600)
                colab("download", "-s", s, f"{out_dir}/failed.json", str(results / f"failed-{s}.json"), check=False)
                say(f"{s}: {'finished' if 'JOB DONE' in out else 'job stopped with an error'}")
                live.discard(s)
                if not a.keep:
                    colab("stop", "-s", s, check=False)
    made = len(list(results.glob("*.json"))) - len(list(results.glob("vm-*.json"))) - len(list(results.glob("failed-*.json")))
    say(f"done: {made} tiles" + (f" in My Drive/{a.drive}" if a.drive else f" in {results}"))


if __name__ == "__main__":
    main()
