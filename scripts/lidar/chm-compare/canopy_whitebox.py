"""Canopy step only, with WhiteboxTools, on round 2's shared normalised points (see canopy_lidr.R).

    python canopy_whitebox.py <normalised las> <out dir>

The open WhiteboxTools build has no `FilterLidar`, so returns are dropped with what it has: noise and
high noise with `FilterLidarClasses`, heights over 80 m with `LidarElevationSlice`. It cannot drop
withheld returns; round 2's fixture shows what that does.

- `p2r_1m`, `p2r_050`: `LidarBlockMaximum`.
- `tin_050`: `LidarTINGridding` of first returns.
- `pitfree_050`: the same above 0, 2, 5, 10, 15, 20, 25, 30 m with `max_triangle_edge_length` 1.5
  above 0 m, the maximum of the layers. Whitebox measures that edge in 3D, lidR in plan, so this is
  Whitebox's own pit-free, not a copy of lidR's.
- `dsm_050`: `LidarDigitalSurfaceModel`, radius 0.5 m.

Whitebox chooses its own grid origin; `canopy_job.py` puts the rasters on the shared grid.
"""

import json
import sys
import time
from pathlib import Path

import whitebox

THRESHOLDS = [0, 2, 5, 10, 15, 20, 25, 30]


def main(las: str, out: Path):
    out.mkdir(parents=True, exist_ok=True)
    work = out / "wbt_work"
    work.mkdir(exist_ok=True)
    wbt = whitebox.WhiteboxTools()
    wbt.set_verbose_mode(False)
    t = {}

    def step(name, fn, **kw):
        t0 = time.time()
        if fn(**kw):
            raise RuntimeError(f"{name} failed")
        t[name] = round(time.time() - t0, 2)

    clean = work / "clean.las"
    step("filter_classes", wbt.filter_lidar_classes, i=las, output=str(work / "noclass.las"), exclude_cls="7,18")
    step("filter_80m", wbt.lidar_elevation_slice, i=str(work / "noclass.las"), output=str(clean), minz=-1000.0, maxz=80.0)
    step("p2r_1m", wbt.lidar_block_maximum, i=str(clean), output=str(work / "p2r_1m.tif"), resolution=1.0)
    step("p2r_050", wbt.lidar_block_maximum, i=str(clean), output=str(work / "p2r_050.tif"), resolution=0.5)
    step("tin_050", wbt.lidar_tin_gridding, i=str(clean), output=str(work / "tin_050.tif"), parameter="elevation",
         returns="first", resolution=0.5)
    t0 = time.time()
    for th in THRESHOLDS:
        kw = {"minz": float(th), "max_triangle_edge_length": 1.5} if th else {}
        if wbt.lidar_tin_gridding(i=str(clean), output=str(work / f"pf_{th:02d}.tif"), parameter="elevation",
                                  returns="first", resolution=0.5, **kw):
            raise RuntimeError(f"pit-free layer {th} failed")
    t["pitfree_050_layers"] = round(time.time() - t0, 2)
    step("dsm_050", wbt.lidar_digital_surface_model, i=str(clean), output=str(work / "dsm_050.tif"), resolution=0.5,
         radius=0.5)
    info = {"engine": "whitebox", "version": wbt.version().split("\n")[0], "timings_s": t}
    (out / "whitebox.json").write_text(json.dumps(info, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]))
