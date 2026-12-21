"""Experimental tree IDs from occupied 3D voxels. Input is local, normalized XYZ in metres."""

from dataclasses import dataclass

import numpy as np
from scipy import ndimage as ndi
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

from selective_inventory import _spaced


@dataclass
class Voxels:
    centers: np.ndarray
    node: np.ndarray  # input point -> occupied voxel, or -1 below 2 m
    size: float

    def expand(self, labels):
        """Transfer voxel IDs to original point order, keeping unknowns separate."""
        if np.shape(labels) != (len(self.centers),):
            raise ValueError("Expected one label per occupied voxel")
        return np.append(np.asarray(labels, dtype=np.int32), np.int32(-1))[self.node]


def compress(xyz, size=0.5):
    """Average occupied cells only. No dense 3D scene or per-point graph."""
    xyz = np.asarray(xyz)
    if xyz.ndim != 2 or xyz.shape[1] != 3 or not np.isfinite(xyz).all():
        raise ValueError("Expected finite N x 3 normalized coordinates")
    if not np.isfinite(size) or size <= 0:
        raise ValueError("Expected a positive finite voxel width")
    valid = xyz[:, 2] >= 2
    node = np.full(len(xyz), -1, np.int32)
    if not valid.any():
        return Voxels(np.empty((0, 3)), node, size)
    points = xyz[valid]
    cells = np.floor(points / size).astype(np.int64)
    cells -= cells.min(axis=0)
    codes = np.ravel_multi_index(cells.T, cells.max(axis=0) + 1)
    del cells
    _, inverse, count = np.unique(codes, return_inverse=True, return_counts=True)
    inverse = inverse.ravel()
    node[valid] = inverse
    centers = np.column_stack([np.bincount(inverse, w) / count for w in points.T])
    return Voxels(centers, node, size)


def apexes(xyz, size):
    """Independent surface seeds. Use only on local buffered plots."""
    keep = np.flatnonzero(xyz[:, 2] >= 5)
    if not len(keep):
        return keep
    cells = np.floor(xyz[keep, :2] / size).astype(np.int64)
    cells -= cells.min(axis=0)
    shape = cells.max(axis=0) + 1
    if int(shape[0]) * int(shape[1]) > 16_000_000:
        raise ValueError("Use smaller buffered plots")
    surface = np.zeros(shape)
    ij = tuple(cells.T)
    np.maximum.at(surface, ij, xyz[keep, 2])
    radius = max(1, round(1 / size))
    peaks = ndi.maximum_filter(surface, 1 + 2 * radius)
    candidates = keep[xyz[keep, 2] == peaks[ij]]
    order = candidates[np.argsort(-xyz[candidates, 2], kind="stable")]
    return _spaced(xyz, order, 1.5)


def _graph(voxels):
    """Connect nearby occupied volumes, preferring downward paths within crowns."""
    xyz = voxels.centers
    search = xyz * [1, 1, 0.7]
    tree = cKDTree(search)
    n = len(xyz)
    # Allocate bounded rows. Query in chunks to avoid N x K x 3 temporaries.
    k = min(12, n - 1)
    indices = np.empty(n * k, np.int32)
    weights = np.empty(n * k)
    offsets = np.zeros(n + 1, np.int32)
    for start in range(0, n, 16384):
        end = min(n, start + 16384)
        _, near = tree.query(
            search[start:end],
            k=k + 1,
            distance_upper_bound=max(1.15, 1.85 * voxels.size),
        )
        targets = near[:, 1:]
        row, col = np.nonzero(targets != n)
        dst = targets[row, col]
        dx, dy, dz = (xyz[dst] - xyz[start + row]).T
        cost = np.sqrt(dx * dx + dy * dy + (0.45 * dz) ** 2) + 2 * np.maximum(0, dz)
        lo = offsets[start]
        offsets[start + 1 : end + 1] = lo + np.cumsum(
            np.bincount(row, minlength=end - start)
        )
        indices[lo : lo + len(dst)] = dst
        weights[lo : lo + len(dst)] = cost
    return csr_matrix(
        (weights[: offsets[-1]], indices[: offsets[-1]], offsets), shape=(n, n)
    )


def grow(voxels, seeds):
    """Return 1-based seed IDs. Leave disconnected points unassigned."""
    seeds = np.asarray(seeds)
    if seeds.ndim != 1 or (
        seeds.size
        and (
            seeds.dtype.kind not in "iu"
            or seeds.min() < 0
            or seeds.max() >= len(voxels.node)
        )
    ):
        raise ValueError("Expected input point indices")
    labels = np.full(len(voxels.centers), -1, np.int32)
    if not seeds.size:
        return voxels.expand(labels)
    nodes, first = np.unique(voxels.node[seeds], return_index=True)
    if nodes[0] < 0:
        raise ValueError("Seeds must be at least 2 m above ground")
    labels[nodes] = first + 1
    if len(nodes) < len(labels):
        _, _, source = dijkstra(
            _graph(voxels),
            indices=nodes,
            directed=True,
            min_only=True,
            return_predecessors=True,
        )
        reachable = source >= 0
        labels[reachable] = labels[source[reachable]]
    return voxels.expand(labels)


def descend(voxels, spacing=1.5, radius=1.15):
    """Grow crowns from high to low in voxel layers, allowing new lower peaks.

    Link to the nearest assigned centroid up to 2 m above. A disconnected
    centroid above 5 m can start a new tree if outside all apex exclusion discs.
    This is a local heuristic inspired by top-down ITD, not a paper replication.
    """
    if not np.isfinite([spacing, radius]).all() or spacing <= 0 or radius <= 0:
        raise ValueError("Expected positive spacing and link radius")
    xyz = voxels.centers
    labels = np.full(len(xyz), -1, np.int32)
    seeds = np.empty(0, dtype=int)
    levels = np.floor(xyz[:, 2] / voxels.size).astype(int)
    order = np.argsort(-levels, kind="stable")
    layers = np.split(order, np.flatnonzero(np.diff(levels[order])) + 1)
    recent = np.empty(0, dtype=int)
    for group in layers:
        if not group.size:
            continue
        recent = recent[levels[recent] <= levels[group[0]] + round(2 / voxels.size)]
        if recent.size:
            scale = np.array([1, 1, 0.35])
            d, j = cKDTree(xyz[recent] * scale).query(
                xyz[group] * scale, distance_upper_bound=radius
            )
            ok = np.isfinite(d)
            labels[group[ok]] = labels[recent[j[ok]]]
        free = group[labels[group] < 0]
        if free.size:
            candidates = free[xyz[free, 2] >= 5]
            if seeds.size and candidates.size:
                dist = cKDTree(xyz[seeds, :2]).query(xyz[candidates, :2])[0]
                candidates = candidates[dist >= spacing]
            chosen = _spaced(
                xyz, candidates[np.argsort(-xyz[candidates, 2], kind="stable")], spacing
            )
            seeds = np.concatenate((seeds, chosen))
            if seeds.size:
                d, j = cKDTree(xyz[seeds, :2]).query(
                    xyz[free, :2], distance_upper_bound=spacing
                )
                ok = np.isfinite(d)
                labels[free[ok]] = j[ok] + 1
        recent = np.concatenate((recent, group[labels[group] > 0]))
    return voxels.expand(labels)


def refill(ids, primary, seeds):
    """Relabel a supported cluster by its highest PG seed, then fill gaps from PG."""
    if len(ids) != len(primary) or len(ids) == 0:
        raise ValueError("Expected aligned non-empty inputs")
    # PG seeds are ordered high to low, and labels are one-based.
    anchors = ids[seeds]
    first = np.full(int(max(ids.max(), 0)) + 1, len(seeds) + 1, dtype=np.int32)
    valid = anchors > 0
    np.minimum.at(first, anchors[valid], np.flatnonzero(valid) + 1)
    mapped = first[np.maximum(ids, 0)]
    return np.where(mapped <= len(seeds), mapped, primary)


def main():
    import argparse
    import json
    from pathlib import Path
    from time import perf_counter

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "input", type=Path, help="NPZ containing aligned xyz with height above ground"
    )
    parser.add_argument("output", type=Path, help="Fresh per-point NPZ path")
    parser.add_argument("--size", type=float, choices=[0.25, 0.5, 1.0], default=0.25)
    parser.add_argument(
        "--spacing", type=float, default=1.5, help="Minimum horizontal apex spacing (m)"
    )
    args = parser.parse_args()
    with np.load(args.input, allow_pickle=False) as data:
        points = data["xyz"]
    t = perf_counter()
    vox = compress(points, args.size)
    result = descend(vox, spacing=args.spacing)
    elapsed = perf_counter() - t
    report = {
        "points": len(result),
        "above_2m": int((points[:, 2] >= 2).sum()),
        "assigned": int((result > 0).sum()),
        "voxels": len(vox.centers),
        "candidates": int(result.max(initial=0)),
        "seconds": elapsed,
        "size_m": args.size,
        "spacing_m": args.spacing,
    }
    with args.output.open("xb") as file:
        np.savez_compressed(file, labels=result, metadata=json.dumps(report))
    print(json.dumps(report))


if __name__ == "__main__":
    main()
