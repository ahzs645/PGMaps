"""Runs on a Colab GPU VM (started by `run_area_on_colab.py`): every tile in /content/area/tiles.csv
through `tile_products.py`, one after another, while the next tiles download.

A tile is read once, its border (the ground its neighbours need, `edges.py`) saved, and its returns
kept on the VM's disk until every neighbour has been read; then its rasters are made with their
borders, so the ground models meet. /content/area/area_tiles.csv lists the whole area: a neighbour
another VM makes, or one already made, is read here for its border only, unless OUT/borders has it.

    python area_job.py [--limit N] [--out DIR] [--fetchers 3] [--ahead 4]

- `FETCHERS` downloads run at once, `AHEAD` tiles ahead: one stream from LidarBC's object store ran
  at about 13 MB/s, slower than an L4 makes a tile. Each LAZ is deleted once it has been read.
- About a row of the area waits on disk at a time, 13 bytes a return: 15 tiles, some 25 GB, for a
  122-tile area.
- `--out` is where the rasters go, e.g. a mounted Google Drive folder; they are written on the VM's
  disk first and copied there. A tile whose `<maptile>.json` is already in it is skipped: a restarted
  job resumes where it stopped.
- Prints `TILE <maptile> <seconds> <returns>` per tile and `FAILED <maptile> <reason>` for a tile that
  could not be made; a failed tile is retried once, then left and listed in `failed.json`. Its
  neighbours are still made, and their `<maptile>.json` names it under `neighbours_missing`.
- The VM's GPU, CPUs and memory go in `vm.json`, so timings from different GPUs can be compared.
"""

import argparse
import concurrent.futures as cf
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

import numpy as np

ROOT = Path("/content/area")
LAZ = ROOT / "laz"
OUT = ROOT / "out"
AHEAD = 4
FETCHERS = 3
WORK = ROOT / "work"
sys.path.insert(0, str(ROOT))
import edges  # noqa: E402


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


def fetch_laz(row, dest):
    """Check pilot cache hits and retry truncated downloads before starting the decoder."""
    size = int(row["bytes"]) if row.get("bytes") else None
    if dest.exists() and (size is None or dest.stat().st_size == size):
        return 0.0
    elapsed = 0.0
    for _ in range(3):
        elapsed += download(row["s3Url"], dest)
        if size is None or dest.stat().st_size == size:
            return elapsed
        dest.unlink()
    raise ValueError(f"Download size mismatch for {dest.name}")


def read_boxes(rows) -> dict:
    """Every tile's extent from its LAS header, by a range request."""
    def one(r):
        for attempt in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(r["s3Url"], headers={"Range": f"bytes=0-{edges.HEADER_BYTES - 1}"}), timeout=60) as f:
                    return r["maptile"], edges.header_box(f.read(edges.HEADER_BYTES))
            except Exception as e:  # noqa: BLE001 - retried
                error = e
                time.sleep(5 * (attempt + 1))
        # without its extent nobody knows whose neighbour it is, and those tiles would get bad edges
        raise RuntimeError(f"could not read the header of {r['s3Url']}: {error}")

    with cf.ThreadPoolExecutor(8) as pool:
        return dict(pool.map(one, rows))


def hold(name: str, points):
    """A tile's kept returns, on the VM's disk until its neighbours have been read."""
    crs, box, xs, ys, zs, ground, n = points
    for key, a in zip("xyzg", (xs, ys, zs, ground)):
        np.save(WORK / f"{name}.{key}.npy", a)
    return crs, box, n


def held(name: str, kept):
    crs, box, n = kept
    return crs, box, *(np.load(WORK / f"{name}.{key}.npy") for key in "xyzg"), n


def drop(name: str):
    for f in WORK.glob(f"{name}.?.npy"):
        f.unlink()


def twice(what, name: str, *args):
    """what(name, *args), tried once more if it fails; its result and the last error."""
    for _ in range(2):
        try:
            return what(name, *args), None
        except Exception as e:  # noqa: BLE001 - retried once, then listed
            error = f"{type(e).__name__}: {e}"
            traceback.print_exc()
            import cupy as cp

            cp.get_default_memory_pool().free_all_blocks()
    print(f"FAILED {name} {error}", flush=True)
    return None, error


def main():
    global OUT
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--fetchers", type=int, default=FETCHERS)
    parser.add_argument("--ahead", type=int, default=AHEAD)
    args = parser.parse_args()
    if min(args.fetchers, args.ahead) < 1:
        parser.error("--fetchers and --ahead must be positive")
    OUT = args.out
    print("begin", time.time(), "fetchers", args.fetchers, "ahead", args.ahead, flush=True)
    for d in (LAZ, OUT, WORK):
        d.mkdir(parents=True, exist_ok=True)
    setup()
    import tile_products  # after setup: needs laspy and rasterio

    borders = OUT / "borders"
    rows = list(csv.DictReader(open(ROOT / "tiles.csv")))
    todo = [r["maptile"] for r in rows if not (OUT / f"{r['maptile']}.json").exists()][:args.limit]
    print(f"{len(todo)} of {len(rows)} tiles to make", flush=True)
    # every tile of the area, this VM's or not: a tile's neighbours may be another VM's
    area = {r["maptile"]: r for r in csv.DictReader(open(ROOT / "area_tiles.csv"))}
    boxes = read_boxes(area.values())
    near = edges.neighbours(boxes)

    # Neighbours not made here are read for their border only, unless a border saved earlier serves.
    def needs_reading(name):
        return not edges.border_serves(borders / f"{name}.npz", area[name]["filename"], [t for t in todo if name in near[t]])

    lenders = {n for t in todo for n in near[t]} - set(todo)
    border_only = {n for n in lenders if needs_reading(n)}
    settled = lenders - border_only  # tiles whose border is saved, or that could not be read
    order = edges.reading_order({n: boxes[n] for n in [*todo, *sorted(border_only)]})
    print(f"{len(border_only)} more tiles to read for their borders, {len(settled)} borders already saved", flush=True)

    ready: queue.Queue = queue.Queue()
    slots = threading.Semaphore(args.ahead)  # tiles downloaded or downloading, not yet read
    jobs: queue.Queue = queue.Queue()
    for name in order:
        jobs.put(name)

    def fetch():
        while True:
            slots.acquire()
            try:
                name = jobs.get_nowait()
            except queue.Empty:
                slots.release()
                ready.put(None)
                return
            dest = LAZ / area[name]["filename"]
            try:
                secs = fetch_laz(area[name], dest)
                ready.put((name, dest, secs, None))
            except Exception as e:  # noqa: BLE001 - reported per tile
                ready.put((name, dest, 0.0, str(e)))

    def read(name, dest):
        points = tile_products.read_points(str(dest))
        _, box, xs, ys, zs, ground, _ = points
        if tuple(box) != tuple(boxes[name]):
            raise ValueError(f"extent {box} is not its header's {boxes[name]}")
        edges.save_border(borders / f"{name}.npz", area[name]["filename"], box, xs[ground], ys[ground], zs[ground],
                          {n: boxes[n] for n in near[name]})
        return hold(name, points) if name in wanted else None

    def make(name, kept, read_s, dl):
        have = [n for n in near[name] if n not in unread]
        info = tile_products.products(held(name, kept), WORK, name, [borders / f"{n}.npz" for n in have], read_s)
        info |= {"download_s": round(dl, 1), "neighbours": near[name], "neighbours_missing": [n for n in near[name] if n in unread]}
        (WORK / f"{name}.json").write_text(json.dumps(info, indent=1))
        for f in sorted(WORK.glob(f"{name}_*.tif")) + [WORK / f"{name}.json"]:  # the json last: it marks the tile made
            shutil.copyfile(f, OUT / f"{f.name}.part")
            os.replace(OUT / f"{f.name}.part", OUT / f.name)
            f.unlink()
        print(f"TILE {name} {info['timings_s']['total']} {info['returns']} download {dl:.0f}s", flush=True)

    for _ in range(args.fetchers):
        threading.Thread(target=fetch, daemon=True).start()
    wanted, unread, failed, waiting = set(todo), set(), {}, {}
    finished_fetchers = 0
    start = time.time()
    while finished_fetchers < args.fetchers:
        item = ready.get()
        if item is None:
            finished_fetchers += 1
            continue
        name, dest, dl, error = item
        t0 = time.time()
        if error:
            print(f"FAILED {name} {error}", flush=True)
        else:
            kept, error = twice(read, name, dest)
        dest.unlink(missing_ok=True)
        slots.release()
        settled.add(name)
        if error:
            failed[name] = error
            unread.add(name)
            drop(name)
        elif name in wanted:
            waiting[name] = (kept, round(time.time() - t0, 2), dl)
        for t in [t for t in waiting if settled.issuperset(near[t])]:
            _, error = twice(make, t, *waiting[t])
            if error:
                failed[t] = error
            del waiting[t]
            drop(t)
    (OUT / "failed.json").write_text(json.dumps(failed, indent=1))
    print(f"finished in {time.time() - start:.0f} s, {len(failed)} failed", flush=True)


if __name__ == "__main__":
    main()
