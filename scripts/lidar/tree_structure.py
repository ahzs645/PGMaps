"""Return-level measurements and review flags for one candidate at a time."""

import math
import numpy as np
from scipy import ndimage as ndi

CONNECT = np.ones((3, 3, 3), bool)
FLAGS = {
    "sparse": "Fewer than 50 canopy returns or 20 upper returns",
    "edge": "Crown touches the available data boundary",
    "peak": "Maximum is more than 2 m above P99",
    "offset": "The highest return exceeds the inventory height by more than 2 m",
    "short": "The highest return falls more than 2 m below the inventory height",
    "fragmented": "Less than 85% of upper returns form a single connected group",
    "two_tops": "Two substantial upper clusters have centres at least 2 m apart",
    "flat": "Broad surface with 90% of canopy returns spanning less than 1 m in height",
    "near": "Another candidate top in this inventory lies within 2 m",
    "roof": "Candidate apex falls on a mapped roof-like patch",
}
FIELDS = [
    "max_m",
    "p99_m",
    "p95_m",
    "p50_m",
    "p05_m",
    "upper_n",
    "main_pct",
    "top_groups",
    "top_distance_m",
    "width_long_m",
    "width_short_m",
    "upper_shift_m",
    "top_gap_m",
    "height_delta_m",
]


def components(xyz):
    """26-connected occupied 0.5 × 0.5 × 1 m bins, weighted by observed points."""
    bins = np.floor(xyz * np.array([2.0, 2.0, 1.0])).astype("i4")
    bins -= bins.min(axis=0)
    shape = bins.max(axis=0) + 1
    if math.prod(map(int, shape)) > 8_000_000:
        raise ValueError("Candidate exceeds single-crown grid budget")
    grid = np.zeros(shape, dtype=bool)
    ijk = tuple(bins.T)
    grid[ijk] = True
    labels, _ = ndi.label(grid, CONNECT)
    return labels[ijk]


def separated_tops(points):
    labels = components(points)
    counts = np.bincount(labels)
    strong = np.flatnonzero(counts >= max(10, 0.15 * len(points)))
    if len(strong) < 2:
        return len(strong), None
    centers = np.array([points[labels == i, :2].mean(axis=0) for i in strong])
    delta = centers[:, None, :] - centers[None, :, :]
    return len(strong), float(np.sqrt((delta**2).sum(axis=2).max()))


def assess(xyz, reported, edge=False, nearest=None, roof=False):
    """Input XY in local metres relative to the detected top, H above terrain."""
    xyz = np.asarray(xyz, dtype=float)
    if (
        xyz.ndim != 2
        or xyz.shape[1] != 3
        or not np.isfinite(xyz).all()
        or not np.isfinite(reported)
    ):
        raise ValueError("Invalid candidate coordinates or reported height")
    points = xyz[xyz[:, 2] >= 2]
    flags = []
    if edge:
        flags.append("edge")
    if nearest is not None and nearest < 2:
        flags.append("near")
    if roof:
        flags.append("roof")
    result = dict(
        returns=len(xyz),
        canopy_n=len(points),
        nearest_m=None if nearest is None else round(float(nearest), 2),
    )
    metrics = dict.fromkeys(FIELDS)
    if len(points):
        h = points[:, 2]
        mx = float(h.max())
        q05, q50, q95, q99 = np.percentile(h, [5, 50, 95, 99])
        upper = points[h >= 0.5 * q99]
        main = 100 * np.bincount(components(upper)).max() / len(upper)
        groups, dist = separated_tops(points[h >= q99 - 2])
        center = upper[:, :2].mean(axis=0)
        ab = upper[:, :2] - center
        _, vectors = np.linalg.eigh(ab.T @ ab)
        axes = ab @ vectors
        widths = np.diff(np.percentile(axes, [5, 95], axis=0), axis=0)[0]
        if len(upper) < 20:
            widths = [None, None]
        long, short = (max(widths), min(widths)) if len(upper) >= 20 else (None, None)
        values = [
            mx,
            q99,
            q95,
            q50,
            q05,
            len(upper),
            main,
            groups,
            dist,
            long,
            short,
            np.linalg.norm(center),
            mx - q99,
            mx - reported,
        ]
        metrics = {
            k: round(float(v), 2) if v is not None else None
            for k, v in zip(FIELDS, values, strict=True)
        }
        metrics["upper_n"] = len(upper)
        metrics["top_groups"] = groups
        if mx - q99 > 2:
            flags.append("peak")
        if mx - reported > 2:
            flags.append("offset")
        if reported - mx > 2:
            flags.append("short")
        if main < 85:
            flags.append("fragmented")
        if dist is not None and dist >= 2:
            flags.append("two_tops")
        if long is not None and long >= 4 and q95 - q05 < 1:
            flags.append("flat")
    if len(points) < 50 or (metrics["upper_n"] or 0) < 20:
        flags.insert(0, "sparse")
    status = "Insufficient" if "sparse" in flags else "Review" if flags else "Supported"
    return {**result, **metrics, "status": status, "flags": "|".join(flags)}
