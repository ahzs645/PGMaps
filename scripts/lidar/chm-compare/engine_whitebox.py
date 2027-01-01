"""Canopy height models with WhiteboxTools (MIT), run on the Colab VM by `engines_job.py`.

- Noise (7) and high noise (18) dropped (`FilterLidarClasses`).
- Ground: a TIN of class 2 returns gridded at 0.5 m (`LidarTINGridding`), and heights above it
  (`NormalizeLidar`).
- `p2r_1m`, `p2r_050`: highest return per cell (`LidarBlockMaximum`).
- `tin_050`: TIN of first returns (`LidarTINGridding`, `returns="first"`).
- `pitfree_050`: the same TIN of first returns above 0, 2, 5, 10, 15, 20, 25, 30 m (`minz`), edges
  over 1.5 m dropped above 0 m (`max_triangle_edge_length`), the maximum of the layers.
- `dsm_050`: Whitebox's own `LidarDigitalSurfaceModel` (a TIN of the highest returns within 0.5 m),
  which has no counterpart in lidR.

Whitebox sets each grid's origin from the points it reads; `engine_common.finish` records it and
puts every product on the shared grid.

    python engine_whitebox.py <laz> <out dir> <x0> <y0> <x1> <y1>
"""

import json
import sys
import time
from pathlib import Path

import whitebox

from engine_common import finish

THRESHOLDS = [0, 2, 5, 10, 15, 20, 25, 30]
NOT_GROUND = ",".join(str(c) for c in range(19) if c != 2)


def main(laz: str, out: Path, x0: float, y0: float, x1: float, y1: float):
    out.mkdir(parents=True, exist_ok=True)
    work = out / "wbt_work"
    work.mkdir(exist_ok=True)
    wbt = whitebox.WhiteboxTools()
    wbt.set_verbose_mode(False)
    t = {}

    def step(name, fn, **kw):
        t0 = time.time()
        code = fn(**kw)
        t[name] = round(time.time() - t0, 2)
        if code:
            raise RuntimeError(f"{name} returned {code}")

    start = time.time()
    clean = work / "clean.las"
    step("filter", wbt.filter_lidar_classes, i=laz, output=str(clean), exclude_cls="7,18")
    dtm = work / "dtm_050.tif"
    step("dtm", wbt.lidar_tin_gridding, i=str(clean), output=str(dtm), parameter="elevation", returns="all",
         resolution=0.5, exclude_cls=NOT_GROUND)
    norm = work / "norm.las"
    step("normalise", wbt.normalize_lidar, i=str(clean), output=str(norm), dtm=str(dtm))
    for res, name in ((1.0, "p2r_1m"), (0.5, "p2r_050")):
        step(name, wbt.lidar_block_maximum, i=str(norm), output=str(work / f"{name}.tif"), resolution=res)
    step("tin_050", wbt.lidar_tin_gridding, i=str(norm), output=str(work / "tin_050.tif"), parameter="elevation",
         returns="first", resolution=0.5, exclude_cls="7,18", maxz=80)
    t0 = time.time()
    for threshold in THRESHOLDS:
        kw = {"minz": threshold} if threshold else {}
        if threshold:
            kw["max_triangle_edge_length"] = 1.5
        code = wbt.lidar_tin_gridding(i=str(norm), output=str(work / f"pf_{threshold:02d}.tif"), parameter="elevation",
                                      returns="first", resolution=0.5, exclude_cls="7,18", maxz=80, **kw)
        if code:
            raise RuntimeError(f"pit-free layer {threshold} returned {code}")
    t["pitfree_050_layers"] = round(time.time() - t0, 2)
    step("dsm_050", wbt.lidar_digital_surface_model, i=str(norm), output=str(work / "dsm_050.tif"),
         resolution=0.5, radius=0.5, maxz=80)

    t0 = time.time()
    origins = finish(work, out, "wbt", (x0, y0, x1, y1),
                     {"p2r_1m": 1.0, "p2r_050": 0.5, "tin_050": 0.5, "dsm_050": 0.5},
                     [f"pf_{th:02d}" for th in THRESHOLDS])
    t["align_and_write"] = round(time.time() - t0, 2)
    t["total"] = round(time.time() - start, 2)
    info = {"engine": "whitebox", "version": wbt.version().split("\n")[0], "timings_s": t, "native_origins": origins}
    (out / "whitebox.json").write_text(json.dumps(info, indent=1))
    for f in work.iterdir():
        f.unlink()
    work.rmdir()
    print(json.dumps(info))


if __name__ == "__main__":
    a = sys.argv
    main(a[1], Path(a[2]), *map(float, a[3:7]))
