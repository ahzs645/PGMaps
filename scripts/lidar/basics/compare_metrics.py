"""FAIB's 20 m canopy metrics band by band against `metrics_gpu.py`'s readings of the same point cloud.

    python -I compare_metrics.py <metrics.npz> <FAIB csm.tif> <out dir> [--margin 1]

For each of FAIB's 48 point-cloud bands (the 12 treetop bands come from the treetops, not the point
cloud: `faib_treetops.py`), every reading of the same statistic is rounded as FAIB rounds (heights and
moments to 0.01, fractions to 0.001), an empty cell read as 0 (FAIB writes 0, not no-data, where a
cell has no return above the cutoff), and compared on the cells `--margin` cells in from the tile's
edge (FAIB's edge cells take returns from the next tiles). The best reading is the one that agrees
on the most cells to within one rounding step. Writes `compare_metrics.json`.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import rasterio

PERCENTS = [2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95, 98]
FAIB_BANDS = (
    [f"chm_b{p:02d}" for p in PERCENTS]
    + ["chm_all", "chm_avg", "chm_kur", "chm_max", "chm_min", "chm_qav", "chm_ske", "chm_std", "cov_gap", "dns_gap"]
    + [f"chm_p{p:02d}" for p in PERCENTS]
    + ["TTall", "TTavg", "TTkur", "TTmax", "TTmin", "TTp25", "TTp50", "TTp75", "TTp85", "TTqav", "TTske", "TTstd"]
    + [f"chm_vc{k}" for k in range(4)]
)
METHODS = ["linear", "lower", "higher", "nearest", "inverted_cdf"]


def statistics_for(band: str) -> list[str]:
    name = band.split("_", 1)[1] if band.startswith("chm_") else band
    if name.startswith("b") and name[1:].isdigit():
        return [f"{name}_{rule}{tag}" for rule in ("lt", "le") for tag in ("", "_fromcut")]
    if name.startswith("p") and name[1:].isdigit():
        return [f"{name}_{m}" for m in METHODS]
    if name.startswith("vc"):
        return [f"{name}_{rule}{tag}" for rule in ("ceil", "floor1", "occupied") for tag in ("", "_fromcut")]
    return {
        "all": ["n", "n_first"],
        "kur": ["kur", "kur_tt"],
        "ske": ["ske", "ske_tt"],
        "std": ["std", "std_sample"],
        "cov_gap": ["cov_gap_1.3", "cov_gap_1.37"],
        "dns_gap": ["dns_gap_1.3", "dns_gap_1.37"],
    }.get(name, [name])


def step_for(band: str) -> float:
    if band == "chm_all":
        return 1.0
    fraction = band.startswith(("chm_b", "chm_vc")) or band.endswith("_gap")
    return 0.001 if fraction else 0.01


def agreement(ours: np.ndarray, faib: np.ndarray, step: float) -> dict:
    ours = np.round(np.nan_to_num(ours, nan=0.0) / step) * step
    d = ours - faib
    return {
        "same": round(float(np.mean(np.abs(d) <= step * 0.01)), 4),
        "within_one_step": round(float(np.mean(np.abs(d) <= step * 1.01)), 4),
        "mae": float(f"{np.abs(d).mean():.4g}"),
        "bias": float(f"{d.mean():.4g}"),
        "within_0.1_percent": round(float(np.mean(np.abs(d) <= np.maximum(np.abs(faib) * 0.001, step * 1.01))), 4),
        "r": round(float(np.corrcoef(ours, faib)[0, 1]), 4) if ours.std() > 0 and faib.std() > 0 else None,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("metrics")
    ap.add_argument("csm")
    ap.add_argument("out", type=Path)
    ap.add_argument("--margin", type=int, default=1)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    ours = np.load(a.metrics)
    with rasterio.open(a.csm) as src:
        csm = src.read().astype(np.float64)
        names = [d or FAIB_BANDS[i] for i, d in enumerate(src.descriptions)]
    m = a.margin
    inner = (slice(m, csm.shape[1] - m), slice(m, csm.shape[2] - m)) if m else (slice(None), slice(None))
    result = {"cells_compared": int(csm[0][inner].size), "margin_cells": m, "bands": {}}
    for i, band in enumerate(names):
        if band.startswith("TT"):
            continue
        faib = csm[i][inner].ravel()
        if np.isnan(faib).any():
            keep = ~np.isnan(faib)
        else:
            keep = slice(None)
        stats = statistics_for(band)
        readings = {}
        for key in ours.files:
            sname, cutoff, stat = key.split("/")
            if stat in stats:
                readings[key] = agreement(ours[key][inner].ravel()[keep], faib[keep], step_for(band))
        if not readings:
            result["bands"][band] = {"best": None}
            print(f"{band:8s} no reading")
            continue
        ranked = sorted(readings.items(), key=lambda kv: (-kv[1]["within_one_step"], kv[1]["mae"]))
        result["bands"][band] = {"best": ranked[0][0], **ranked[0][1], "next": [{"reading": k, **v} for k, v in ranked[1:4]]}
        print(f"{band:8s} {ranked[0][0]:32s} same {ranked[0][1]['same']:.3f} within {ranked[0][1]['within_one_step']:.3f} mae {ranked[0][1]['mae']}")
    (a.out / "compare_metrics.json").write_text(json.dumps(result, indent=1))


if __name__ == "__main__":
    main()
