"""Is our bare earth FAIB's moved sideways? (README.md, "Closer to FAIB", the 1 cm differences.)

    python3 bem_shift.py OUT.json DIR [DIR ...]

Each DIR is a `closer_job.py` work folder (`/content/closer/<sheet>`) holding FAIB's `*bem_chm*.tif`
and a variant's `bem.f32` (the newest one found). Fits, on the cells both fill, ours − FAIB ≈
a · ∂z/∂x + b · ∂z/∂y + c with FAIB's own slopes: a and b are then how far (metres, east and north)
FAIB's surface sits from ours, c a vertical offset. Fitted on the whole tile and on each quarter (a
reprojection's error changes across a tile), with the share of the differences the fit explains and
how far apart the two are before and after it.
"""

from __future__ import annotations

import glob
import json
import sys
from pathlib import Path

import numpy as np


def fit(d, gx, gy):
    A = np.column_stack([gx, gy, np.ones_like(gx)])
    coef, *_ = np.linalg.lstsq(A, d, rcond=None)
    r = d - A @ coef
    return {"east_m": round(float(-coef[0]), 5), "north_m": round(float(-coef[1]), 5), "vertical_m": round(float(coef[2]), 5),
            "explained": round(float(1 - r.var() / max(d.var(), 1e-18)), 4),
            "within_mm_before": {t: round(float((np.abs(d) <= t / 1000).mean()), 4) for t in (1, 2, 5)},
            "within_mm_after": {t: round(float((np.abs(r) <= t / 1000).mean()), 4) for t in (1, 2, 5)}, "cells": int(d.size)}


def main():
    import rasterio

    out = {}
    for d in map(Path, sys.argv[2:]):
        ref = glob.glob(str(d / "*bem_chm*.tif"))
        ours = sorted(glob.glob(str(d / "*" / "bem.f32")), key=lambda p: Path(p).stat().st_mtime)
        if not ref or not ours:
            continue
        with rasterio.open(ref[0]) as s:
            f = s.read(1).astype(np.float64)
            h, w = s.height, s.width
        o = np.fromfile(ours[-1], "<f4").reshape(h, w).astype(np.float64)
        # FAIB's slopes by central differences (z rises east: +x; rows run south: north is −row)
        gx = (np.roll(f, -1, 1) - np.roll(f, 1, 1)) / 2
        gy = (np.roll(f, 1, 0) - np.roll(f, -1, 0)) / 2
        diff = o - f
        ok = np.isfinite(diff) & np.isfinite(gx) & np.isfinite(gy) & (np.abs(diff) < 0.05)
        ok[:2], ok[-2:], ok[:, :2], ok[:, -2:] = False, False, False, False
        rows, cols = np.nonzero(ok)
        r = {"variant": Path(ours[-1]).parent.name, "whole": fit(diff[ok], gx[ok], gy[ok])}
        for qn, (rr, cc) in {"nw": (rows < h // 2, cols < w // 2), "ne": (rows < h // 2, cols >= w // 2),
                             "sw": (rows >= h // 2, cols < w // 2), "se": (rows >= h // 2, cols >= w // 2)}.items():
            m = rr & cc
            if m.sum() > 1000:
                r[qn] = fit(diff[rows[m], cols[m]], gx[rows[m], cols[m]], gy[rows[m], cols[m]])
        hist, edges = np.histogram(diff[ok] * 1000, bins=np.arange(-10, 10.5, 0.5))
        r["histogram_mm"] = {f"{e:.1f}": int(n) for e, n in zip(edges[:-1], hist)}
        out[d.name] = r
        print(d.name, json.dumps({k: r[k] for k in r if k != "histogram_mm"}), flush=True)
    Path(sys.argv[1]).write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
