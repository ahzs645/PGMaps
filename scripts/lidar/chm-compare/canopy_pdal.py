"""Canopy step only, with PDAL, on round 2's shared normalised points (see canopy_lidr.R).

    python canopy_pdal.py <normalised las> <out dir> <x0> <y0> <x1> <y1>

- `p2r_1m`, `p2r_050`: `writers.gdal` `binmode` maximum.
- `radius_050`: `writers.gdal` maximum within 0.40 m of each cell centre (PDAL's default mode),
  compared with lidR's subcircle; a different method, not a copy.
- `tin_050`: first returns through `filters.delaunay`, `filters.faceraster`, `writers.raster`.
- `pitfree_050`: the same TIN of first returns above 0, 2, 5, 10, 15, 20, 25, 30 m, with
  `max_triangle_edge_length` 1.5 above 0 m, the maximum of the layers taken in `canopy_job.py`.

Each product is its own pipeline so it is timed alone (each reads the file again).
"""

import json
import os
import subprocess
import sys
import time
from pathlib import Path

DROP = "Classification != 7 && Classification != 18 && Withheld == 0 && Z <= 80"
THRESHOLDS = [0, 2, 5, 10, 15, 20, 25, 30]


def grid(res, x0, y0, x1, y1):
    return {"origin_x": x0, "origin_y": y0, "width": int(round((x1 - x0) / res)), "height": int(round((y1 - y0) / res))}


def run(stages: list, path: Path) -> float:
    path.write_text(json.dumps(stages, indent=1))
    t0 = time.time()
    subprocess.run(["pdal", "pipeline", str(path)], check=True)
    return round(time.time() - t0, 2)


def main(las: str, out: Path, x0: float, y0: float, x1: float, y1: float):
    out.mkdir(parents=True, exist_ok=True)
    work = out / "pdal_work"
    work.mkdir(exist_ok=True)
    box = (x0, y0, x1, y1)
    read = [{"type": "readers.las", "filename": las}, {"type": "filters.expression", "expression": DROP}]
    gdal = {"type": "writers.gdal", "output_type": "max", "data_type": "float32", "nodata": -9999}
    t = {}
    t["p2r_1m"] = run(read + [{**gdal, "filename": str(work / "p2r_1m.tif"), "resolution": 1.0, "binmode": True, **grid(1.0, *box)}], work / "p2r_1m.json")
    t["p2r_050"] = run(read + [{**gdal, "filename": str(work / "p2r_050.tif"), "resolution": 0.5, "binmode": True, **grid(0.5, *box)}], work / "p2r_050.json")
    t["radius_050"] = run(read + [{**gdal, "filename": str(work / "radius_050.tif"), "resolution": 0.5, "radius": 0.40, **grid(0.5, *box)}], work / "radius_050.json")

    def tin(name, minz=None, max_edge=None):
        expr = "ReturnNumber == 1" + (f" && Z >= {minz}" if minz else "")
        face = {"type": "filters.faceraster", "resolution": 0.5, **grid(0.5, *box)}
        if max_edge:
            face["max_triangle_edge_length"] = max_edge
        stages = read + [
            {"type": "filters.expression", "expression": expr},
            {"type": "filters.delaunay"},
            face,
            {"type": "writers.raster", "filename": str(work / f"{name}.tif"), "data_type": "float32"},
        ]
        return run(stages, work / f"{name}.json")

    t["tin_050"] = tin("tin_050")
    t0 = time.time()
    for th in THRESHOLDS:
        tin(f"pf_{th:02d}", th if th else None, 1.5 if th else None)
    t["pitfree_050_layers"] = round(time.time() - t0, 2)
    version = subprocess.run(["pdal", "--version"], capture_output=True, text=True).stdout.split()
    info = {"engine": "pdal", "version": next((v for v in version if v[:1].isdigit()), ""), "timings_s": t}
    (out / "pdal.json").write_text(json.dumps(info, indent=1))


if __name__ == "__main__":
    a = sys.argv
    main(a[1], Path(a[2]), *map(float, a[3:7]))
