"""Canopy height models with PDAL's command line (BSD), run on the Colab VM by `engines_job.py`.

One pipeline: drop noise (7), high noise (18) and withheld returns; heights above a Delaunay
triangulation of the nearest ground returns (`filters.hag_delaunay`); drop heights over 80 m; then
`writers.gdal`:

- `p2r_1m`, `p2r_050`: highest return per cell (`binmode`: only returns inside the cell count),
  FAIB's method at 1 m.
- `radius_050`: PDAL's own default, the highest return within a radius of each cell centre, at 0.40 m
  (the 0.5 m cell's half-width plus lidR's 0.15 m subcircle). Compared with lidR's `p2r_050_sub`,
  the method it resembles; it is not the same method.

PDAL has no TIN surface or pit-free writer. The grids are aligned to the same origin as the others.

    python engine_pdal.py <laz> <out dir> <x0> <y0> <x1> <y1>
"""

import json
import subprocess
import sys
import time
from pathlib import Path


def writer(path: Path, res: float, x0, y0, x1, y1, **extra) -> dict:
    return {
        "type": "writers.gdal",
        "filename": str(path),
        "resolution": res,
        "output_type": "max",
        "origin_x": x0,
        "origin_y": y0,
        "width": int(round((x1 - x0) / res)),
        "height": int(round((y1 - y0) / res)),
        "data_type": "float32",
        "nodata": -9999,
        "gdalopts": "COMPRESS=DEFLATE,PREDICTOR=3,TILED=YES",
        **extra,
    }


def main(laz: str, out: Path, x0: float, y0: float, x1: float, y1: float):
    out.mkdir(parents=True, exist_ok=True)
    pipeline = [
        {"type": "readers.las", "filename": laz},
        {"type": "filters.expression", "expression": "Classification != 7 && Classification != 18 && Withheld == 0"},
        {"type": "filters.hag_delaunay"},
        {"type": "filters.ferry", "dimensions": "HeightAboveGround=>Z"},
        {"type": "filters.expression", "expression": "Z <= 80"},
        {"type": "filters.assign", "value": "Z = 0 WHERE Z < 0"},
        writer(out / "pdal_p2r_1m.tif", 1.0, x0, y0, x1, y1, binmode=True),
        writer(out / "pdal_p2r_050.tif", 0.5, x0, y0, x1, y1, binmode=True),
        writer(out / "pdal_radius_050.tif", 0.5, x0, y0, x1, y1, radius=0.40),
    ]
    path = out / "pdal_pipeline.json"
    path.write_text(json.dumps(pipeline, indent=1))
    t0 = time.time()
    subprocess.run(["pdal", "pipeline", str(path)], check=True)
    took = round(time.time() - t0, 2)
    version = subprocess.run(["pdal", "--version"], capture_output=True, text=True).stdout.split()
    info = {"engine": "pdal", "version": next((v for v in version if v[:1].isdigit()), ""), "timings_s": {"total": took}}
    (out / "pdal.json").write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


if __name__ == "__main__":
    a = sys.argv
    main(a[1], Path(a[2]), *map(float, a[3:7]))
