"""Shared by the engine scripts: put an engine's own rasters on one grid and write them.

Every engine product is written on the same grid (origin x0, y1, aligned to whole metres like
lidR's) so `compare_engines.py` compares cell for cell. An engine that chose another origin is
resampled by nearest neighbour, and its own transform is recorded so the comparison says so.
"""

from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject


# Run a command and report its wall time, the peak resident memory of its whole process tree (sampled
# every 0.5 s) and the peak GPU memory in use above what was in use before it started.
MEASURE = r"""
import json, subprocess, sys, threading, time
import psutil
peak = {"tree_mb": 0, "vram_mb": 0}
def gpu_used():
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=5).stdout.strip()
        return int(out.splitlines()[0]) if out else 0
    except Exception:
        return 0
base_vram = gpu_used()
t = time.time()
proc = subprocess.Popen(sys.argv[1:])
root = psutil.Process(proc.pid)
done = threading.Event()
def sample():
    while not done.is_set():
        try:
            tree = [root] + root.children(recursive=True)
            rss = sum(p.memory_info().rss for p in tree if p.is_running())
            peak["tree_mb"] = max(peak["tree_mb"], round(rss / 2**20))
        except psutil.Error:
            pass
        peak["vram_mb"] = max(peak["vram_mb"], gpu_used() - base_vram)
        time.sleep(0.5)
threading.Thread(target=sample, daemon=True).start()
code = proc.wait()
done.set()
print("MEASURED " + json.dumps({"wall_s": round(time.time() - t, 2), "returncode": code,
      "peak_tree_rss_mb": peak["tree_mb"], "peak_gpu_mb": peak["vram_mb"]}))
"""


def aligned(path: Path, res: float, x0, y0, x1, y1, origins: dict):
    w, h = int(round((x1 - x0) / res)), int(round((y1 - y0) / res))
    data = np.full((h, w), np.nan, np.float32)
    with rasterio.open(path) as src:
        origins[path.stem] = [src.transform.c, src.transform.f, src.transform.a]
        band = src.read(1).astype(np.float32)
        if src.nodata is not None and not np.isnan(src.nodata):
            band[band == src.nodata] = np.nan
        reproject(band, data, src_transform=src.transform, src_crs=src.crs, dst_transform=from_origin(x0, y1, res, res),
                  dst_crs=src.crs, resampling=Resampling.nearest, src_nodata=np.nan, dst_nodata=np.nan)
        crs = src.crs
    return np.clip(data, 0, None), crs


def finish(work: Path, out: Path, prefix: str, bounds, products: dict, pitfree: list[str] | None = None) -> dict:
    """products: name -> resolution. pitfree: the layer files' stems, maximum written as pitfree_050."""
    origins = {}
    written = {}
    crs = None
    for name, res in products.items():
        data, crs = aligned(work / f"{name}.tif", res, *bounds, origins)
        written[name] = (data, res)
    if pitfree:
        written["pitfree_050"] = (np.fmax.reduce([aligned(work / f"{s}.tif", 0.5, *bounds, origins)[0] for s in pitfree]), 0.5)
    x0, _, _, y1 = bounds
    for name, (data, res) in written.items():
        with rasterio.open(out / f"{prefix}_{name}.tif", "w", driver="GTiff", width=data.shape[1], height=data.shape[0],
                           count=1, dtype="float32", crs=crs, transform=from_origin(x0, y1, res, res), nodata=np.nan,
                           compress="deflate", predictor=3, tiled=True) as dst:
            dst.write(data, 1)
    return origins
