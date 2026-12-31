"""Why some CHM cells are not FAIB's: each cell where our CHM and FAIB's differ by 0.5 cm or more,
put down to the first of these that explains it.

    python3 -I residuals.py <FAIB bem_chm.tif> <out.json> base=<rs_tile dir> [variant=<rs_tile dir> ...]

Each variant is a run of `rs_tile` changed in one respect (`QUANTIZE=0.01`: positions rounded to
the centimetre in BC Albers and heights to the centimetre, as a LAS file in BC Albers stores them;
`DROP_OVERLAP=1`: returns flagged as overlap dropped). For each cell the base gets wrong:

1. **fixed by <variant>**: the variant's cell is FAIB's (within 0.5 cm), tried in the order given;
2. **bare earth differs**: our bare earth at the cell is not FAIB's (by 0.5 cm or more), so the
   heights are measured from different ground;
3. **filled in one only**: one CHM has the cell and the other does not;
4. **other**, by size of the difference.

Only the interior (50 m in from the edge) is counted, where neighbours' returns do not reach.
"""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio

EDGE_M = 50
SAME = 0.005


def load(d: Path, h: int, w: int):
    return (np.fromfile(d / "bem.f32", "<f4").reshape(h, w).astype(np.float64), np.fromfile(d / "chm.f32", "<f4").reshape(h, w).astype(np.float64))


def main():
    faib_path, out = sys.argv[1], Path(sys.argv[2])
    runs = dict(a.split("=", 1) for a in sys.argv[3:])
    with rasterio.open(faib_path) as s:
        fbem, fchm = s.read().astype(np.float64)
        h, w = s.height, s.width
    e = EDGE_M
    interior = np.zeros((h, w), bool)
    interior[e:-e, e:-e] = True
    same = lambda a, b: (np.isnan(a) & np.isnan(b)) | (np.abs(a - b) < SAME)  # noqa: E731
    bem0, chm0 = load(Path(runs.pop("base")), h, w)
    wrong = interior & ~same(chm0, fchm)
    n = int(interior.sum())
    result = {"interior_cells": n, "base": {"chm_identical": round(1 - wrong.sum() / n, 4), "bem_identical": round(float((interior & same(bem0, fbem)).sum() / n), 4)}}
    left = wrong.copy()
    causes = {}
    variants = {}
    for name, d in runs.items():
        bem, chm = load(Path(d), h, w)
        variants[name] = {"chm_identical": round(float((interior & same(chm, fchm)).sum() / n), 4), "bem_identical": round(float((interior & same(bem, fbem)).sum() / n), 4)}
        fixed = left & same(chm, fchm)
        causes[f"fixed by {name}"] = int(fixed.sum())
        left &= ~fixed
    result["variants"] = variants
    bem_off = left & ~same(bem0, fbem)
    causes["bare earth differs"] = int(bem_off.sum())
    left &= ~bem_off
    one = left & (np.isnan(chm0) != np.isnan(fchm))
    causes["filled in one only"] = int(one.sum())
    left &= ~one
    d = np.abs(chm0 - fchm)[left]
    for lo, hi in ((0.005, 0.02), (0.02, 0.1), (0.1, 1.0), (1.0, np.inf)):
        causes[f"other, {lo}-{hi} m"] = int(((d >= lo) & (d < hi)).sum())
    result["wrong_cells"] = int(wrong.sum())
    result["causes"] = causes
    result["causes_share_of_wrong"] = {k: round(v / max(int(wrong.sum()), 1), 4) for k, v in causes.items()}
    out.write_text(json.dumps(result, indent=1))
    print(json.dumps(result))


if __name__ == "__main__":
    main()
