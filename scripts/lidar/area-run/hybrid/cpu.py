"""PAVICS reference for the cached-file test. Use a fresh output and fixed CPU affinity."""

import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin
from scipy.ndimage import correlate

clock = time.perf_counter


def convert_border(path, dest):
    """Convert the saved class-2 strip to rs_tile's little-endian border layout."""
    with np.load(path) as strip:
        x, y = strip["origin"]
        pts = np.empty(len(strip["x"]), dtype=[("x", "<f8"), ("y", "<f8"), ("z", "<f8"), ("flags", "u1")])
        pts["x"] = strip["x"].astype("f8") + x
        pts["y"] = strip["y"].astype("f8") + y
        pts["z"] = strip["z"]
        pts["flags"] = 1
        pts.tofile(dest)


def produce(binary, raw, output, name, row, crs):
    start = clock()
    x, y, right, top = row["box"]
    w, h = right - x, top - y
    work = raw / name
    work.mkdir(exist_ok=True)
    neighbours = ",".join(str(raw / (n + ".border")) for n in row["near"])
    subprocess.run([binary, raw / row["filename"], work, "--grid", f"{x},{top},{w},{h}",
                    "--neighbours", neighbours, "--threads", "2"],
                   env=dict(os.environ, RAYON_NUM_THREADS="2", CELL_EDGE="down", DROP_OVERLAP="0",
                            PGMAPS_CANOPY_BOUNDS="1", READ_BATCH_POINTS="2000000"),
                   check=True, stdout=subprocess.DEVNULL)
    receipt = json.loads((work / "rs_tile.json").read_text())
    if row["near"] and not receipt["neighbour_returns"]:
        raise ValueError(f"No ground support for {name}")
    dem, chm = [np.fromfile(work / (s + ".f32"), dtype="<f4").reshape(h, w) for s in ("bem", "chm")]
    k = np.array([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], np.float32) / 8
    slope = 100 * np.hypot(correlate(dem, k, mode="nearest"), correlate(dem, k.T, mode="nearest"))
    for kind, z in (("bem", dem), ("chm", chm), ("slope_pct", slope)):
        with rasterio.open(output / f"{name}_{kind}_1m.tif", "w", driver="COG", width=w, height=h,
                           count=1, dtype="float32", crs=crs, transform=from_origin(x, top, 1, 1),
                           nodata=np.nan, compress="deflate", predictor=3, blocksize=512) as dst:
            dst.write(np.round(z, 2), 1)
    t = clock() - start
    print(name, round(t, 2), flush=True)
    return dict(elapsed=t, neighbours=receipt["neighbour_returns"], rust=receipt["timings_s"])


def main():
    binary, raw, output = map(Path, sys.argv[1:])
    if len(os.sched_getaffinity(0)) > 10:
        raise SystemExit("Apply the PAVICS CPU budget with taskset before starting.")
    rows = json.loads(Path("manifest.json").read_text())
    crs = Path("crs.wkt").read_text()
    output.mkdir()
    for n in sorted({n for row in rows.values() for n in row["near"]}):
        convert_border(Path("borders") / (n + ".npz"), raw / (n + ".border"))
    start = clock()
    with ThreadPoolExecutor(5) as pool:
        jobs = {n: pool.submit(produce, binary, raw, output, n, row, crs) for n, row in rows.items()}
        detail = {n: f.result() for n, f in jobs.items()}
    elapsed = clock() - start
    (output / "cpu.json").write_text(json.dumps(dict(elapsed=elapsed, detail=detail), indent=2))
    print("DONE", len(detail), elapsed)


if __name__ == "__main__":
    main()
