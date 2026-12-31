"""The same tiles made two ways (the GPU path and the CPU path), compared as they are written.

    python3 -I compare_tile_dirs.py <dir A> <dir B> <out.json>

For every `*_bem_chm.tif` in both folders, and each band (bare earth, canopy height): the cells
both fill, the share exactly equal as stored, within 0.5 cm, 1 cm and 10 cm, the largest
difference, and the cells one fills and the other leaves empty. The products are stored to the
centimetre, so "exactly equal" is the test that the two paths write the same file.
"""

import json
import sys
from pathlib import Path

import numpy as np
import rasterio

BANDS = {1: "bem", 2: "chm"}


def main():
    a, b, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    names = sorted({p.name for p in a.glob("*_bem_chm.tif")} & {p.name for p in b.glob("*_bem_chm.tif")})
    tot = {band: {"both": 0, "equal": 0, "le_0_5cm": 0, "le_1cm": 0, "le_10cm": 0, "only_a": 0, "only_b": 0, "max_abs_m": 0.0} for band in BANDS.values()}
    tiles = []
    for n in names:
        with rasterio.open(a / n) as da, rasterio.open(b / n) as db:
            row = {"tile": n}
            for i, band in BANDS.items():
                va, vb = da.read(i).astype(np.float64), db.read(i).astype(np.float64)
                fa, fb = np.isfinite(va), np.isfinite(vb)
                both = fa & fb
                d = np.abs(va[both] - vb[both])
                t = tot[band]
                t["both"] += int(both.sum())
                t["equal"] += int((d == 0).sum())
                t["le_0_5cm"] += int((d <= 0.005).sum())
                t["le_1cm"] += int((d <= 0.0101).sum())
                t["le_10cm"] += int((d <= 0.1).sum())
                t["only_a"] += int((fa & ~fb).sum())
                t["only_b"] += int((fb & ~fa).sum())
                mx = float(d.max()) if d.size else 0.0
                t["max_abs_m"] = max(t["max_abs_m"], mx)
                row[band] = {"equal_pct": round(100 * float((d == 0).mean()), 4) if d.size else None, "max_abs_m": round(mx, 4)}
            tiles.append(row)
    for t in tot.values():
        for k in ("equal", "le_0_5cm", "le_1cm", "le_10cm"):
            t[k + "_pct"] = round(100 * t[k] / t["both"], 4) if t["both"] else None
        t["max_abs_m"] = round(t["max_abs_m"], 4)
    out.write_text(json.dumps({"tiles": len(names), "totals": tot, "by_tile": tiles}, indent=1))
    print(json.dumps({"tiles": len(names), "totals": tot}, indent=1))


if __name__ == "__main__":
    main()
