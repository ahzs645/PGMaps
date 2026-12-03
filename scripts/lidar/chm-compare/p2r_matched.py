"""The matched product for timing: raw LAZ, heights above a ground TIN, highest return per 1 m cell.

    python p2r_matched.py <engine> <laz> <out tif> <x0> <y0> <x1> <y1>

Every library does the same work, as its own documentation does it: drop noise (7), high noise
(18) and withheld returns (Whitebox cannot drop withheld ones), heights above a ground triangulation,
drop above 80 m, highest return per 1 m cell on the grid at x0, y1. lidR's is `round2_lidr.R p2r`.

engines: lasr, pdal, whitebox, gpu (ground triangulated on the GPU), gpu-cputri (on the CPU)
"""

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

LASR = r"""
suppressPackageStartupMessages(library(lasR))
a <- commandArgs(trailingOnly = TRUE)
g <- triangulate(filter = keep_ground())
# lasR 0.22 filters are conditions; LAStools-style flags are accepted silently and keep every point
p <- reader(filter = c(drop_class(c(7, 18)), "Withheld == 0")) + g + transform_with(g) +
  rasterize(1, "max", filter = drop_z_above(80), ofile = a[[2]])
invisible(exec(p, on = a[[1]], ncores = as.integer(Sys.getenv("CHM_THREADS", "2")), progress = FALSE))
"""


def gpu(laz, out, x0, y0, x1, y1, where):
    import cupy as cp
    import laspy
    import numpy as np

    from engine_gpu import ABOVE_GROUND, chunked_tin, grid_of, launch, point_max, write

    with laspy.open(laz) as reader:
        crs = reader.header.parse_crs()
        n = reader.header.point_count
        xs, ys, zs = (np.empty(n, np.float32) for _ in range(3))
        ground = np.empty(n, bool)
        i = 0
        for pts in reader.chunk_iterator(5_000_000):
            cls = np.asarray(pts.classification)
            keep = (cls != 7) & (cls != 18) & ~np.asarray(pts.withheld, dtype=bool)
            k = int(keep.sum())
            xs[i : i + k] = np.asarray(pts.x)[keep] - x0
            ys[i : i + k] = np.asarray(pts.y)[keep] - y1
            zs[i : i + k] = np.asarray(pts.z)[keep]
            ground[i : i + k] = (cls == 2)[keep]
            i += k
    xs, ys, zs, ground = xs[:i], ys[:i], zs[:i], ground[:i]
    t = {}
    gw, gh = grid_of(0.25, x0, y0, x1, y1)
    dtm = chunked_tin(xs[ground], ys[ground], zs[ground], 0.25, gw, gh, 0, 0.0, t, "ground", where)
    dx, dy, dz = cp.asarray(xs), cp.asarray(ys), cp.asarray(zs)
    launch(ABOVE_GROUND, xs.size, (dx, dy, dz, np.int64(xs.size), cp.asarray(dtm), np.float32(0.25), np.int32(gw), np.int32(gh)))
    ok = ~cp.isnan(dz) & (dz <= 80)
    w, h = grid_of(1.0, x0, y0, x1, y1)
    write(Path(out), point_max(dx[ok], dy[ok], dz[ok], 1.0, w, h), 1.0, x0, y1, crs)
    return t


def main(engine, laz, out, x0, y0, x1, y1):
    stages = {}
    if engine == "lasr":
        with tempfile.NamedTemporaryFile("w", suffix=".R", delete=False) as f:
            f.write(LASR)
        subprocess.run(["Rscript", f.name, laz, out], check=True)
    elif engine == "pdal":
        pipe = [
            {"type": "readers.las", "filename": laz},
            {"type": "filters.expression", "expression": "Classification != 7 && Classification != 18 && Withheld == 0"},
            {"type": "filters.hag_delaunay"},
            {"type": "filters.ferry", "dimensions": "HeightAboveGround=>Z"},
            {"type": "filters.expression", "expression": "Z <= 80"},
            {"type": "writers.gdal", "filename": out, "resolution": 1.0, "output_type": "max", "binmode": True,
             "origin_x": x0, "origin_y": y0, "width": int(round(x1 - x0)), "height": int(round(y1 - y0)),
             "data_type": "float32", "nodata": -9999},
        ]
        path = Path(out).with_suffix(".json")
        path.write_text(json.dumps(pipe))
        subprocess.run(["pdal", "pipeline", str(path)], check=True)
    elif engine == "whitebox":
        import whitebox

        wbt = whitebox.WhiteboxTools()
        wbt.set_verbose_mode(False)
        d = Path(tempfile.mkdtemp())
        not_ground = ",".join(str(c) for c in range(19) if c != 2)
        steps = [
            (wbt.filter_lidar_classes, dict(i=laz, output=str(d / "c.las"), exclude_cls="7,18")),
            (wbt.lidar_tin_gridding, dict(i=str(d / "c.las"), output=str(d / "dtm.tif"), parameter="elevation", returns="all", resolution=0.5, exclude_cls=not_ground)),
            (wbt.normalize_lidar, dict(i=str(d / "c.las"), output=str(d / "n.las"), dtm=str(d / "dtm.tif"))),
            (wbt.lidar_elevation_slice, dict(i=str(d / "n.las"), output=str(d / "n80.las"), minz=-1000.0, maxz=80.0)),
            (wbt.lidar_block_maximum, dict(i=str(d / "n80.las"), output=out, resolution=1.0)),
        ]
        for fn, kw in steps:
            if fn(**kw):
                raise RuntimeError(fn.__name__)
        for f in d.iterdir():
            f.unlink()
    elif engine in ("gpu", "gpu-cputri"):
        stages = gpu(laz, out, x0, y0, x1, y1, "gpu" if engine == "gpu" else "cpu")
    else:
        raise ValueError(engine)
    print(json.dumps({"engine": engine, "stages_s": stages}))


if __name__ == "__main__":
    a = sys.argv
    main(a[1], a[2], a[3], *map(float, a[4:8]))
