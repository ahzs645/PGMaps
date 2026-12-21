"""Experimental plot inventory. Inputs are local X, Y and height above ground in metres.

The first pass needs only NumPy, SciPy and scikit-image. A caller may supply a
SAM 2.1 box predictor. No field stems, reference labels or SAM predictions are
consulted when choosing which boxes to send to the model.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from time import perf_counter
from typing import Protocol

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.segmentation import watershed


class BoxModel(Protocol):
    def encode(self, xyz: np.ndarray, side: float) -> None: ...
    def mask(self, box: np.ndarray, points: np.ndarray) -> np.ndarray: ...


def _raster(xyz, side, dx=0.0, dy=0.0):
    n = int(np.ceil(side * 2)) + 1
    i = np.floor((side - xyz[:, 1] + dy) * 2).astype(np.int32)
    j = np.floor((xyz[:, 0] + dx) * 2).astype(np.int32)
    top = np.zeros((n, n))
    np.maximum.at(top, (i, j), xyz[:, 2])
    return top, i, j


def _peaks(xyz, top, i, j):
    ids, _ = ndi.label((top >= 5) & (top == ndi.maximum_filter(top, 3)))
    pts = np.flatnonzero((ids[i, j] > 0) & (xyz[:, 2] == top[i, j]))
    _, first = np.unique(ids[i[pts], j[pts]], return_index=True)
    return pts[first], ids


def _spaced(xyz, order, spacing):
    # Only adjacent bins can contain a previously accepted peak within spacing.
    kept = []
    cells = {}
    for p in order:
        x, y = xyz[p, :2]
        a, b = int(x / spacing), int(y / spacing)
        if any(
            (x - u) ** 2 + (y - v) ** 2 < spacing**2
            for i in range(a - 1, a + 2)
            for j in range(b - 1, b + 2)
            for u, v in cells.get((i, j), ())
        ):
            continue
        cells.setdefault((a, b), []).append((x, y))
        kept.append(p)
    return np.asarray(kept, dtype=int)


def _assign(grid, i, j, height):
    vals = grid[i, j]
    return np.where((vals > 0) & (height >= 2), vals, -1).astype(np.int32)


def _grids(xyz, side):
    top, i, j = _raster(xyz, side)
    peaks, markers = _peaks(xyz, top, i, j)
    clouds = [peaks]
    for dx, dy in [(0, 0.25), (0.25, 0), (0.25, 0.25)]:
        pts, _ = _peaks(xyz, *_raster(xyz, side, dx, dy))
        clouds.append(pts)
    proposals = np.unique(np.concatenate(clouds))
    votes = np.zeros(len(proposals), dtype=np.int8)
    for pts in clouds:
        votes += cKDTree(xyz[pts, :2]).query(xyz[proposals, :2])[0] <= 0.45
    accepted = proposals[votes >= 3]
    order = accepted[np.argsort(-xyz[accepted, 2], kind="stable")]
    seeds = _spaced(xyz, order, 1.1)
    ids = np.zeros_like(markers)
    ids[i[seeds], j[seeds]] = np.arange(1, len(seeds) + 1)
    stable = watershed(-ndi.gaussian_filter(top, 0.55), ids, mask=top >= 2)
    fine = watershed(-top, markers, mask=top >= 2)
    return (
        _assign(stable, i, j, xyz[:, 2]),
        _assign(fine, i, j, xyz[:, 2]),
        seeds,
        peaks,
        np.bincount(fine.ravel(), minlength=len(peaks) + 1),
    )


def _column(xyz, peak):
    """Look for a vertical concentration in the measured returns near a competing peak."""
    # A cue only. Branches and understorey can also form a column.
    x, y, h = peak
    bands = min(10, int(np.floor(h)) - 3)
    if bands < 5:
        return None
    xlim = (np.abs(xyz[:, 0] - x) <= 1.8) & (np.abs(xyz[:, 1] - y) <= 1.8)
    pts = xyz[xlim & (xyz[:, 2] >= 2) & (xyz[:, 2] < 2 + bands)]
    if len(pts) < bands:
        return None
    d = np.arange(-0.75, 0.76, 0.15)
    grid = np.stack(np.meshgrid(d, d), axis=-1).reshape(-1, 2)
    grid = grid[(grid**2).sum(axis=1) <= 0.75**2] + [x, y]
    b = np.floor(pts[:, 2] - 2).astype(int)
    cnt = np.stack(
        [
            cKDTree(pts[b == j, :2]).query_ball_point(grid, 0.35, return_length=True)
            for j in range(bands)
        ],
        axis=1,
    )
    inside = cnt.sum(axis=1)
    outside = (
        cKDTree(pts[:, :2]).query_ball_point(grid, 1.0, return_length=True) - inside
    )
    occupied = (cnt > 0).sum(axis=1)
    valid = (occupied >= np.ceil(0.85 * bands)) & (
        inside * (1 - 0.35**2) >= 3 * 0.35**2 * np.maximum(outside, 1)
    )
    if not valid.any():
        return None
    best = np.argmax(
        np.where(valid, occupied * 100 + np.minimum(cnt, 3).sum(axis=1), -1)
    )
    return {
        "x": float(grid[best, 0]),
        "y": float(grid[best, 1]),
        "bands": bands,
        "occupied": int(occupied[best]),
        "returns": int(inside[best]),
    }


def _groups(labels):
    ix = np.flatnonzero(labels > 0)
    if not len(ix):
        return {}
    ordered = ix[np.argsort(labels[ix], kind="stable")]
    ids, start = np.unique(labels[ordered], return_index=True)
    return dict(zip(ids, np.split(ordered, start[1:])))


def review_variants(labels, review):
    """Compare stricter or more permissive policies on the same candidates.

    The column policy requires independent vertical support before adding a
    fine region. The fallback policy uses a full CPU proposal on a SAM rejection,
    giving priority to the winning SAM logits where proposals overlap.
    """
    base = labels["stable"]
    cpu = labels["cpu_columns"]
    columns = [r["id"] for r in review if r["column"] is not None]
    result = {"supported": np.where(np.isin(cpu, columns), cpu, base).astype(np.int32)}
    if "sam_columns" in labels:
        sam = labels["sam_columns"]
        rejected = [r["id"] for r in review if not r["accepted"]]
        result["fallback"] = np.where(
            (sam == base) & np.isin(cpu, rejected), cpu, sam
        ).astype(np.int32)
    return result


class _PlotIndex:
    """One plot's geometry, shared only within a single in-memory review."""

    def __init__(self, xyz, side):
        self.xyz = xyz
        self.side = side
        self._grid = None
        self._spatial = None

    def grid(self, xyz, side):
        if xyz is not self.xyz or side != self.side:
            raise ValueError("Plot index belongs to different input")
        if self._grid is None:
            self._grid = _grids(xyz, side)
        return self._grid

    @property
    def spatial(self):
        if self._spatial is None:
            self._spatial = cKDTree(self.xyz[:, :2])
        return self._spatial


def inventory(xyz, side, model: BoxModel | None = None, *, radius=None, _index=None):
    """Inventory one buffered square plot, with an optional central review radius.

    Returns point-aligned int32 arrays, a review list and pass timings. The
    stable result is always retained. A missed or rejected mask leaves it intact.
    The fallback comparison retains CPU proposals on rejection.
    A negative ID denotes an unassigned point. IDs are local to this plot.
    """
    xyz = np.asarray(xyz, dtype=np.float64)
    if (
        xyz.ndim != 2
        or xyz.shape[1] != 3
        or not np.isfinite(xyz).all()
        or not np.isfinite(side)
        or not 0 < side <= 256
        or np.any((xyz[:, :2] < 0) | (xyz[:, :2] >= side))
    ):
        raise ValueError(
            "Expected finite local (X,Y,height) points in [0,side) and a plot side up to 256 m"
        )
    if radius is not None and not 0 < radius <= side / 2:
        raise ValueError("Invalid review radius")
    t = perf_counter()
    stable, fine, seeds, peaks, cells = (
        _index.grid(xyz, side) if _index is not None else _grids(xyz, side)
    )
    grid_time = perf_counter() - t
    labels = {name: stable.copy() for name in ["cpu_geometry", "cpu_columns"]}
    labels["stable"] = stable
    if model is not None:
        labels.update(sam_geometry=stable.copy(), sam_columns=stable.copy())
    groups = _groups(fine)
    dist = cKDTree(xyz[seeds, :2]).query(xyz[peaks, :2])[0]
    inside = (
        np.ones(len(xyz), bool)
        if radius is None
        else np.linalg.norm(xyz[:, :2] - side / 2, axis=1) < radius
    )
    available = np.unique(fine[inside & (fine > 0)])
    audit = []
    candidates = []
    for q in available:
        p = peaks[q - 1]
        points = groups[q]
        if dist[q - 1] < 1.25 or len(points) < 30 or cells[q] < 4:
            continue
        values, counts = np.unique(stable[points], return_counts=True)
        valid = values > 0
        values, counts = values[valid], counts[valid]
        if not len(values):
            continue
        owner = int(values[np.argmax(counts)])
        drop = float(xyz[seeds[owner - 1], 2] - xyz[p, 2])
        overlap = bool((counts >= 0.2 * len(points)).sum() >= 2)
        lower = drop >= 2.5
        if _index is not None and xyz[p, 2] >= 8:
            # _column reads a 3.6 m square. Reuse the buffered plot index
            # rather than scanning every return for every competing peak.
            local = _index.spatial.query_ball_point(xyz[p, :2], 1.81, p=np.inf)
            axis = _column(xyz[local], xyz[p])
        else:
            axis = _column(xyz, xyz[p])
        if not (overlap or lower or axis):
            continue
        # Candidate IDs exclude any original seed to protect adjacent trees.
        if np.any(fine[seeds] == q):
            continue
        new_id = int(len(seeds) + q)
        if overlap or lower:
            labels["cpu_geometry"][points] = new_id
        labels["cpu_columns"][points] = new_id
        record = {
            "id": new_id,
            "original": owner,
            "fine_id": int(q),
            "x": float(xyz[p, 0]),
            "y": float(xyz[p, 1]),
            "height": float(xyz[p, 2]),
            "offset": float(dist[q - 1]),
            "drop": drop,
            "lower": bool(lower),
            "overlap": overlap,
            "column": axis,
            "points": len(points),
            "accepted": False,
            "mask_iou": None,
        }
        audit.append(record)
        candidates.append((points, p, record))
    cpu_time = perf_counter() - t
    encoded = 0.0
    if model is not None and candidates:
        t1 = perf_counter()
        model.encode(xyz, side)
        encoded = perf_counter() - t1
        # Local windows limit competition. Each proposed ID has to recover its
        # own peak and agree with its fine region before it can claim any point.
        weights = np.zeros(len(xyz), dtype=np.float32)
        geometry_weights = np.zeros_like(weights)
        protected = np.zeros(len(xyz), bool)
        protected[seeds] = True
        xy_tree = cKDTree(xyz[:, :2])
        for indices, peak, record in candidates:
            region = xyz[indices, :2]
            low = region.min(axis=0)
            high = region.max(axis=0)
            margin = side * 6 / 1024
            ix = np.asarray(
                xy_tree.query_ball_point(
                    (low + high) / 2, max(high - low) / 2 + margin, p=np.inf
                ),
                int,
            )
            xy = xyz[ix, :2]
            ix = ix[
                (xyz[ix, 2] >= 2)
                & np.all((xy >= low - margin) & (xy <= high + margin), axis=1)
            ]
            score = np.asarray(model.mask(np.r_[low, high], xyz[ix, :2]))
            if score.shape != (len(ix),) or not np.isfinite(score).all():
                raise ValueError("Box predictor must return one finite logit per point")
            proposed = (
                (score > 0) & (~protected[ix]) & (xyz[ix, 2] <= record["height"] + 0.5)
            )
            hits = ix[proposed]
            common = np.count_nonzero(fine[hits] == record["fine_id"])
            iou = common / (len(indices) + len(hits) - common)
            record["mask_iou"] = float(iou)
            if iou < 0.5 or len(hits) < 30 or peak not in hits:
                continue
            record["accepted"] = True
            record["mask_points"] = len(hits)
            use = proposed & (score > weights[ix])
            labels["sam_columns"][ix[use]] = record["id"]
            weights[ix[use]] = score[use]
            if record["overlap"] or record["lower"]:
                use = proposed & (score > geometry_weights[ix])
                labels["sam_geometry"][ix[use]] = record["id"]
                geometry_weights[ix[use]] = score[use]
    labels.update(review_variants(labels, audit))
    meta = {
        "grid_s": grid_time,
        "cpu_s": cpu_time,
        "encode_s": encoded,
        "total_s": perf_counter() - t,
        "seeds": len(seeds),
        "possible_prompts": len(available),
        "flagged": len(candidates),
        "prompted": len(candidates) if model is not None else 0,
        "passed": sum(z["accepted"] for z in audit),
    }
    return labels, audit, meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "input",
        type=Path,
        help="NPZ containing xyz (local X, Y and height) and scalar L (square side in metres)",
    )
    parser.add_argument("output", type=Path, help="New output NPZ")
    parser.add_argument(
        "--sam",
        type=Path,
        help="Directory containing unquantized SAM 2.1 Tiny ONNX weights",
    )
    parser.add_argument("--radius", type=float)
    args = parser.parse_args()
    predictor = None
    if args.sam:
        from selective_sam import SamBoxes

        predictor = SamBoxes(args.sam)
    with np.load(args.input, allow_pickle=False) as f:
        labels, review, meta = inventory(
            f["xyz"], float(f["L"]), predictor, radius=args.radius
        )
    with args.output.open("xb") as stream:
        np.savez_compressed(
            stream, **labels, review=json.dumps(review), metrics=json.dumps(meta)
        )
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
