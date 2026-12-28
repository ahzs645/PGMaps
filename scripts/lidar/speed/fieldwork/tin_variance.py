"""How often two valid Delaunay TINs of the same ground disagree, against how often ours and FAIB's
do (README.md, "Closer to FAIB", the 1 cm differences).

    python3 tin_variance.py LAZ FAIB_TIF OURS_DIR ZONE OUT.json

Builds the bare earth a second time from the same ground returns, rounded as the engine rounds them
(BC Albers at 1 cm, overlap and withheld returns left out), with SciPy's Delaunay (Qhull) in the
engine's 250 m blocks grown by 20 m, read at the same cell centres. Then, with every surface rounded
to the centimetre as FAIB stores its bare earth: how many cells ours and SciPy's put on a different
centimetre, how many ours and FAIB's do, and how far those two sets coincide. If FAIB's differences
from ours are where SciPy's are, they are the same kind: two equally valid triangulations of nearly
cocircular ground points.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from reproject import to_bc_albers  # noqa: E402

BLOCK, BUFFER = 250.0, 20.0


def cm(v):
    # half away from zero, as LAStools rounds
    return np.sign(v) * np.floor(np.abs(v) * 100 + 0.5)


def main():
    import laspy
    import rasterio
    from scipy.spatial import Delaunay

    laz, ref, ours_dir, zone, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3]), int(sys.argv[4]), Path(sys.argv[5])
    with rasterio.open(ref) as s:
        fbem = s.read(1).astype(np.float64)
        tr, h, w = s.transform, s.height, s.width
    x0, y1 = tr.c, tr.f
    ours = np.fromfile(ours_dir / "bem.f32", "<f4").reshape(h, w).astype(np.float64)

    gx, gy, gz = [], [], []
    with laspy.open(laz) as f:
        fmt = f.header.point_format.id
        for p in f.chunk_iterator(5_000_000):
            cls = np.asarray(p.classification, np.int16)
            over = (np.asarray(p.overlap, bool) if fmt >= 6 else np.zeros(len(cls), bool)) | (cls == 12)
            g = (cls == 2) & ~np.asarray(p.withheld, bool) & ~over
            x, y = to_bc_albers(np, np.asarray(p.x, np.float64)[g], np.asarray(p.y, np.float64)[g], zone)
            gx.append(np.round(x / 0.01) * 0.01); gy.append(np.round(y / 0.01) * 0.01); gz.append(np.asarray(p.z, np.float64)[g])
    gx, gy, gz = np.concatenate(gx), np.concatenate(gy), np.concatenate(gz)

    sci = np.full((h, w), np.nan)
    nbc, nbr = int(np.ceil(w / BLOCK)), int(np.ceil(h / BLOCK))
    for br in range(nbr):
        for bc in range(nbc):
            c0, r0 = int(bc * BLOCK), int(br * BLOCK)
            cw, ch = min(int(BLOCK), w - c0), min(int(BLOCK), h - r0)
            ox, oy = x0 + c0, y1 - r0
            sel = (gx >= ox - BUFFER) & (gx < ox + cw + BUFFER) & (gy > oy - ch - BUFFER) & (gy <= oy + BUFFER)
            if sel.sum() < 3:
                continue
            G = np.c_[gx[sel] - ox, gy[sel] - oy]
            tri = Delaunay(G)
            cc, rr = np.meshgrid(np.arange(cw) + 0.5, -(np.arange(ch) + 0.5))
            q = np.c_[cc.ravel(), rr.ravel()]
            s = tri.find_simplex(q)
            ok = s >= 0
            T = tri.transform[s[ok]]
            bary = np.einsum("ijk,ik->ij", T[:, :2], q[ok] - T[:, 2])
            lam = np.c_[bary, 1 - bary.sum(1)]
            v = np.full(len(q), np.nan)
            v[ok] = (gz[sel][tri.simplices[s[ok]]] * lam).sum(1)
            sci[r0:r0 + ch, c0:c0 + cw] = v.reshape(ch, cw)

    m = np.isfinite(ours) & np.isfinite(sci) & np.isfinite(fbem)
    d_os = np.abs(ours - sci)[m]
    o_r, s_r, f_r = cm(ours[m]), cm(sci[m]), np.round(fbem[m] * 100)
    of, sf, os_ = o_r != f_r, s_r != f_r, o_r != s_r
    tin_differs = d_os > 1e-6
    res = {
        "cells": int(m.sum()),
        "ours_vs_scipy_unrounded": {"differ_over_1e-6_m": round(float(tin_differs.mean()), 5),
                                    "differ_over_0.1mm": round(float((d_os > 1e-4).mean()), 5),
                                    "differ_over_1mm": round(float((d_os > 1e-3).mean()), 5)},
        "on_a_different_cm": {"ours_vs_faib": round(float(of.mean()), 5), "scipy_vs_faib": round(float(sf.mean()), 5),
                              "ours_vs_scipy": round(float(os_.mean()), 5)},
        # where ours and FAIB's differ: does SciPy's TIN differ from ours there too, and does it agree with FAIB?
        "where_ours_differs_from_faib": {"scipy_tin_differs_from_ours": round(float(tin_differs[of].mean()), 4) if of.any() else None,
                                         "scipy_agrees_with_faib": round(float((~sf[of]).mean()), 4) if of.any() else None},
        "where_tins_agree": {"cells": int((~tin_differs).sum()), "ours_vs_faib_differ": round(float(of[~tin_differs].mean()), 5)},
        "where_tins_differ": {"cells": int(tin_differs.sum()), "ours_vs_faib_differ": round(float(of[tin_differs].mean()), 5) if tin_differs.any() else None},
    }
    out.write_text(json.dumps(res, indent=1))
    print(json.dumps(res), flush=True)


if __name__ == "__main__":
    main()
