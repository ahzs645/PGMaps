"""Canopy step only, on the GPU (CuPy), on round 2's shared normalised points (see canopy_lidr.R).

    python canopy_gpu.py <normalised las> <out dir> <x0> <y0> <x1> <y1>

The same kernels as `engine_gpu.py`. TIN and pit-free are made twice: triangulated on the CPU
(SciPy's Qhull, the first round's way) and on the GPU (`cupyx.scipy.spatial.Delaunay`), so the two
can be compared on the same points and grid. Every first return is triangulated (lidR's
`highest = FALSE`).
"""

import json
import sys
import time
from pathlib import Path

import cupy as cp
import laspy
import numpy as np

from engine_gpu import EMPTY, MAX_EDGE, POINT_MAX, SUBCIRCLE, THRESHOLDS, as_heights, chunked_tin, grid_of, launch, point_max, write


def main(las_path: str, out: Path, x0: float, y0: float, x1: float, y1: float):
    out.mkdir(parents=True, exist_ok=True)
    t = {}
    t0 = time.time()
    las = laspy.read(las_path)
    crs = las.header.parse_crs()
    cls = np.asarray(las.classification)
    z = np.asarray(las.z)
    keep = (cls != 7) & (cls != 18) & ~np.asarray(las.withheld, dtype=bool) & (z <= 80)
    xs = (np.asarray(las.x)[keep] - x0).astype(np.float32)
    ys = (np.asarray(las.y)[keep] - y1).astype(np.float32)
    zs = z[keep].astype(np.float32)
    first = (np.asarray(las.return_number) == 1)[keep]
    t["read"] = round(time.time() - t0, 2)

    products = {}
    t0 = time.time()
    dx, dy, dz = cp.asarray(xs), cp.asarray(ys), cp.asarray(zs)
    for res, name in ((1.0, "p2r_1m"), (0.5, "p2r_050")):
        w, h = grid_of(res, x0, y0, x1, y1)
        products[name] = (point_max(dx, dy, dz, res, w, h), res)
    cp.cuda.Device().synchronize()
    t["p2r_gpu"] = round(time.time() - t0, 3)

    t0 = time.time()
    w, h = grid_of(0.5, x0, y0, x1, y1)
    bits = cp.full(h * w, EMPTY, dtype=cp.int32)
    angles = np.linspace(0, 2 * np.pi, 8, endpoint=False)
    for ox, oy in [(0.0, 0.0)] + [(SUBCIRCLE * np.cos(a), SUBCIRCLE * np.sin(a)) for a in angles]:
        launch(POINT_MAX, dx.size, (dx + np.float32(ox), dy + np.float32(oy), dz, np.int64(dx.size), np.float32(0.5), np.int32(w), np.int32(h), bits))
    products["p2r_050_sub"] = (as_heights(bits).reshape(h, w), 0.5)
    cp.cuda.Device().synchronize()
    t["p2r_050_sub_gpu"] = round(time.time() - t0, 3)

    fx, fy, fz = xs[first], ys[first], zs[first]
    for where in ("cpu", "gpu"):
        tag = "" if where == "cpu" else "_gputri"
        products[f"tin_050{tag}"] = (chunked_tin(fx, fy, fz, 0.5, w, h, 1, 0.0, t, f"tin_050{tag}", where), 0.5)
        layers = []
        for th in THRESHOLDS:
            above = fz >= th
            if above.sum() >= 3:
                layers.append(chunked_tin(fx[above], fy[above], fz[above], 0.5, w, h, 1, 0.0 if th == 0 else MAX_EDGE, t, f"pf{tag}_{th:02d}", where))
        products[f"pitfree_050{tag}"] = (np.fmax.reduce(layers), 0.5)
    for name, (data, res) in products.items():
        write(out / f"gpu_{name}.tif", data, res, x0, y1, crs)
    info = {"engine": "gpu", "cupy": cp.__version__, "device": cp.cuda.runtime.getDeviceProperties(0)["name"].decode(),
            "points": int(keep.sum()), "timings_s": t}
    (out / "gpu.json").write_text(json.dumps(info, indent=1))


if __name__ == "__main__":
    a = sys.argv
    main(a[1], Path(a[2]), *map(float, a[3:7]))
