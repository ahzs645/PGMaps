"""Diagnostic approximation of provincial canopy metrics, FAIB v4 section 5.3.

The official 093B096444 raster and the accompanying CSV guide the default
conventions. Validation is on the adjacent sheet. All fractions are 0 to 1.
"""

import argparse
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path
from time import perf_counter

import numpy as np

from faib_sources import PANEL

PERCENT = (2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 75, 80, 85, 90, 95, 98)
NAMES = (
    [f"chm_b{v:02d}" for v in PERCENT]
    + [
        "chm_all",
        "chm_avg",
        "chm_kur",
        "chm_max",
        "chm_min",
        "chm_qav",
        "chm_ske",
        "chm_std",
        "cov_gap",
        "dns_gap",
    ]
    + [f"chm_p{v:02d}" for v in PERCENT]
    + [
        "TTall",
        "TTavg",
        "TTkur",
        "TTmax",
        "TTmin",
        "TTp25",
        "TTp50",
        "TTp75",
        "TTp85",
        "TTqav",
        "TTske",
        "TTstd",
    ]
    + [f"chm_vc{i}" for i in range(4)]
)
CELL = 20
CUTOFF_CM = 137


def moments(values):
    avg = values.mean()
    u = values - avg
    # Sample standard deviation and the corresponding standardized sums.
    denom = max(len(values) - 1, 1)
    var = np.sum(u * u) / denom
    if var > 0:
        centered = u / np.sqrt(var)
        square = centered * centered
        skew = np.sum(square * centered) / denom
        kurt = np.sum(square * square) / denom
    else:
        skew = kurt = 0.0
    return (
        avg,
        kurt,
        values.max(),
        values.min(),
        np.mean(values * values),
        skew,
        np.sqrt(var),
    )


def vertical_complexity(cm, step_cm):
    """Normalized Shannon entropy from the cutoff to the highest occupied bin."""
    n = np.bincount((cm - CUTOFF_CM) // step_cm)
    if n.size <= 1:
        return 0.0
    prob = n[n > 0] / len(cm)
    return -np.dot(prob, np.log(prob)) / np.log(len(n))


def return_metrics(height, first):
    # Input is prefiltered to valid classes, [0, 90] m. The distribution
    # and both gap denominators include observations below the cutoff.
    result = np.full(60, np.nan, dtype="f4")
    if not len(height):
        return result
    cm = np.rint(height * 100).astype("i4")
    sorted_cm = np.sort(cm)
    n = len(cm)
    limits = np.array(PERCENT) * sorted_cm[-1] / 100.0
    result[:17] = np.searchsorted(sorted_cm, limits, side="right") / n
    result[17] = n
    below = cm < CUTOFF_CM
    if first.any():
        result[25] = below[first].mean()
    result[26] = below.mean()
    canopy = sorted_cm[np.searchsorted(sorted_cm, CUTOFF_CM) :]
    if len(canopy):
        z = canopy / 100.0
        result[18:25] = moments(z)
        result[27:44] = np.percentile(z, PERCENT)
        result[56:] = [vertical_complexity(canopy, k) for k in (100, 500, 1000, 1500)]
    return result


def tree_metrics(height):
    out = np.full(12, np.nan, dtype="f4")
    if not len(height):
        return out
    height = np.asarray(height, dtype="f8")
    out[0] = len(height)
    m = moments(height)
    out[1:5] = m[:4]
    out[5:9] = np.percentile(height, [25, 50, 75, 85])
    out[9:] = m[4:]
    return out


def grouped(groups):
    order = groups.argsort(kind="stable")
    sorted_ids = groups[order]
    ends = np.r_[0, np.flatnonzero(np.diff(sorted_ids)) + 1, len(order)]
    for a, b in zip(ends, ends[1:]):
        if b > a:
            yield sorted_ids[a], order[a:b]


def process(task):
    src, dest = task
    side = PANEL // CELL
    out = np.full((60, side * side), np.nan, dtype="f4")
    tests = np.full((4, side * side), np.nan, dtype="f4")
    with np.load(src) as data:
        h, first, groups = data["height"], data["first"], data["group"]
        for i, rows in grouped(groups):
            z, f = h[rows], first[rows]
            out[:, i] = return_metrics(z, f)
            # Retain both 1.3 m definitions from the PDF and the archive.
            cm = np.rint(z * 100)
            if f.any():
                tests[0, i] = (cm[f] > 130).mean()
                tests[2, i] = (cm[f] < 130).mean()
            tests[1, i] = (cm > 130).mean()
            tests[3, i] = (cm < 130).mean()
    np.savez(
        dest,
        stack=out.reshape(60, side, side),
        alternatives=tests.reshape(4, side, side),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--terrain", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--workers", type=int, choices=range(1, 5), default=4)
    args = parser.parse_args()
    start = perf_counter()
    info = json.loads((args.terrain / "completed.json").read_text())
    paths = sorted(args.terrain.glob("*/*.npz"))
    if len(paths) != info["panels"]:
        raise ValueError("Missing terrain panels")
    args.output.mkdir(parents=True, exist_ok=False)
    with ProcessPoolExecutor(args.workers) as pool:
        list(pool.map(process, [(p, args.output / p.name) for p in paths]))
    stats = dict(
        seconds=round(perf_counter() - start, 2),
        panels=len(paths),
        workers=args.workers,
    )
    print(stats)
    (args.output / "completed.json").write_text(json.dumps(stats))
