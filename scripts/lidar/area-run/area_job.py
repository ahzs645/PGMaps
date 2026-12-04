"""Runs on a Colab GPU VM (started by `run_area_on_colab.py`): every tile in /content/area/tiles.csv
through `tile_products.py`, one after another, while the next tiles download.

    python area_job.py [--limit N] [--out DIR]

- `FETCHERS` downloads run at once, `AHEAD` tiles ahead: one stream from LidarBC's object store ran
  at about 13 MB/s, slower than an L4 makes a tile. Each LAZ is deleted once its rasters are written.
- `--out` is where the rasters go, e.g. a mounted Google Drive folder; they are written on the VM's
  disk first and copied there. A tile whose `<maptile>.json` is already in it is skipped: a restarted
  job resumes where it stopped.
- Prints `TILE <maptile> <seconds> <returns>` per tile and `FAILED <maptile> <reason>` for a tile that
  could not be made; a failed tile is retried once, then left and listed in `failed.json`.
- The VM's GPU, CPUs and memory go in `vm.json`, so timings from different GPUs can be compared.
"""

import csv
import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
from pathlib import Path

ROOT = Path("/content/area")
LAZ = ROOT / "laz"
OUT = ROOT / "out"
AHEAD = 4
FETCHERS = 3
WORK = ROOT / "work"
sys.path.insert(0, str(ROOT))


def setup():
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "laspy[lazrs]", "rasterio"], check=True)
    gpu = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"], capture_output=True, text=True).stdout.strip()
    info = {"gpu": gpu, "cpus": os.cpu_count(),
            "memory_gb": round(os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30, 1)}
    (OUT / "vm.json").write_text(json.dumps(info, indent=1))
    print("VM " + json.dumps(info), flush=True)


def download(url: str, dest: Path) -> float:
    t0 = time.time()
    part = dest.with_suffix(".part")
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=120) as r, open(part, "wb") as f:
                while chunk := r.read(8 << 20):
                    f.write(chunk)
            part.rename(dest)
            return time.time() - t0
        except Exception as e:  # noqa: BLE001 - retried
            print(f"download retry {attempt + 1} {dest.name}: {e}", flush=True)
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"could not download {url}")


def main():
    global OUT
    limit = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else None
    if "--out" in sys.argv:
        OUT = Path(sys.argv[sys.argv.index("--out") + 1])
    LAZ.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    setup()
    import tile_products  # after setup: needs laspy and rasterio

    rows = list(csv.DictReader(open(ROOT / "tiles.csv")))
    todo = [r for r in rows if not (OUT / f"{r['maptile']}.json").exists()][:limit]
    print(f"{len(todo)} of {len(rows)} tiles to make", flush=True)

    ready: queue.Queue = queue.Queue()
    slots = threading.Semaphore(AHEAD)  # tiles downloaded or downloading, not yet made
    jobs: queue.Queue = queue.Queue()
    for r in todo:
        jobs.put(r)

    def fetch():
        while True:
            try:
                r = jobs.get_nowait()
            except queue.Empty:
                ready.put(None)
                return
            slots.acquire()
            dest = LAZ / r["filename"]
            try:
                secs = download(r["s3Url"], dest) if not dest.exists() else 0.0
                ready.put((r, dest, secs, None))
            except Exception as e:  # noqa: BLE001 - reported per tile
                ready.put((r, dest, 0.0, str(e)))

    for _ in range(FETCHERS):
        threading.Thread(target=fetch, daemon=True).start()
    finished_fetchers = 0
    failed = {}
    start = time.time()
    while finished_fetchers < FETCHERS:
        item = ready.get()
        if item is None:
            finished_fetchers += 1
            continue
        r, dest, dl, error = item
        name = r["maptile"]
        for attempt in (1, 2):
            if error:
                break
            try:
                info = tile_products.run(str(dest), WORK, name)
                info["download_s"] = round(dl, 1)
                (WORK / f"{name}.json").write_text(json.dumps(info, indent=1))
                for f in sorted(WORK.glob(f"{name}_*.tif")) + [WORK / f"{name}.json"]:  # the json last: it marks the tile made
                    shutil.copyfile(f, OUT / f"{f.name}.part")
                    os.replace(OUT / f"{f.name}.part", OUT / f.name)
                    f.unlink()
                print(f"TILE {name} {info['timings_s']['total']} {info['returns']} download {dl:.0f}s", flush=True)
                error = None
                break
            except Exception as e:  # noqa: BLE001 - retried once, then listed
                error = f"{type(e).__name__}: {e}"
                traceback.print_exc()
                import cupy as cp

                cp.get_default_memory_pool().free_all_blocks()
                if attempt == 1:
                    error = None  # try once more
                    continue
        if error:
            failed[name] = error
            print(f"FAILED {name} {error}", flush=True)
        dest.unlink(missing_ok=True)
        slots.release()
    (OUT / "failed.json").write_text(json.dumps(failed, indent=1))
    print(f"finished in {time.time() - start:.0f} s, {len(failed)} failed", flush=True)


if __name__ == "__main__":
    main()
