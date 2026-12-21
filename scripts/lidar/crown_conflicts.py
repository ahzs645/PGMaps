"""Screen alternative inventories against upper-canopy peaks on one 50 m block.

XYZ is in local metres relative to the SW corner, with height above terrain.
A label is an assignment to the original point row, with -1 for abstentions.
Never use the marked evaluation interiors as inputs, or change a tree's label.
"""

from collections import defaultdict
from dataclasses import dataclass
from itertools import combinations

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from scipy.spatial.distance import pdist
from skimage.morphology import h_maxima


@dataclass(frozen=True)
class Settings:
    sigma: float = 0.5
    prominence: float = 0.45
    spacing: float = 3
    radius: float = 2.25
    depth: float = 5
    min_height: float = 8
    min_points: int = 30


DEFAULT = Settings()
STRICT = Settings(0.6, 0.5, 4, 1.75, 4, 10, 60)


@dataclass(frozen=True)
class Peaks:
    point_count: int
    centers: np.ndarray
    # Sparse index of upper returns. Rows outside the probes never vote.
    rows: np.ndarray
    groups: np.ndarray
    sizes: np.ndarray


def find_peaks(xyz, settings=DEFAULT):
    """Build a single spatial index for all methods on this point cloud."""
    xyz = np.asarray(xyz, dtype=float)
    if xyz.ndim != 2 or xyz.shape[1] != 3 or not np.isfinite(xyz).all():
        raise ValueError("Expected finite local XYZ")
    # The browser's rounded geographic coordinates may drift by a millimetre.
    if np.any(xyz[:, :2] < -0.001) or np.any(xyz[:, :2] >= 50.001):
        raise ValueError("Expected a 50 m block")
    x, y, h = xyz.T
    envelope = np.zeros((200, 200), dtype="f4")
    ij = ((y * 4).astype(int).clip(0, 199), (x * 4).astype(int).clip(0, 199))
    np.maximum.at(envelope, ij, h)
    smooth = ndi.gaussian_filter(ndi.maximum_filter(envelope, 3), settings.sigma * 4)
    maxima = h_maxima(smooth, settings.prominence) & (smooth >= settings.min_height)
    patches, count = ndi.label(maxima)
    centers = []
    if count:
        positions = ndi.maximum_position(smooth, patches, range(1, count + 1))
        for r, c in sorted(positions, key=lambda rc: (-smooth[rc], *rc)):
            a, b = (c + 0.5) / 4, (r + 0.5) / 4
            if min(a, b, 50 - a, 50 - b) < 1:
                continue
            if all(
                (a - u) ** 2 + (b - v) ** 2 >= settings.spacing**2
                for u, v, _ in centers
            ):
                centers.append((a, b, smooth[r, c]))
    centers = np.asarray(centers, dtype=float).reshape(-1, 3)
    if not len(centers):
        empty = np.empty(0, dtype=int)
        return Peaks(len(xyz), centers, empty, empty, empty)
    rows = np.flatnonzero(h >= max(2, settings.min_height - settings.depth))
    distances, groups = cKDTree(centers[:, :2]).query(xyz[rows, :2])
    # Nearest peak only. Even when neighbourhoods overlap, one return gets one vote.
    use = (distances <= settings.radius) & (
        h[rows] >= centers[groups, 2] - settings.depth
    )
    sizes = np.bincount(groups[use], minlength=len(centers))
    use &= sizes[groups] >= settings.min_points
    return Peaks(len(xyz), centers, rows[use], groups[use], sizes)


def screen(peaks, labels):
    """Return evidence per candidate, including symmetric within-method split links.

    Keep unassigned returns in each denominator. A merge needs two distinct
    peaks dominated by this ID. A split needs two substantial IDs at one peak.
    """
    labels = np.asarray(labels)
    if labels.shape != (peaks.point_count,) or labels.dtype.kind not in "iu":
        raise ValueError("Expected one integer label per source return")
    votes = labels[peaks.rows]
    ok = votes >= 0
    if not np.any(ok):
        return {}
    # Compact only observed IDs. A sheet ID may be sparse or zero.
    ids, col = np.unique(votes[ok], return_inverse=True)
    keys, counts = np.unique(peaks.groups[ok] * len(ids) + col, return_counts=True)
    take = counts >= 10
    row, col = np.divmod(keys[take], len(ids))
    dominant, nearby, links = defaultdict(list), defaultdict(list), defaultdict(dict)
    tested = set()
    for i, j, count in zip(row, col, counts[take], strict=True):
        label, n, size = int(ids[j]), int(count), int(peaks.sizes[i])
        tested.add(label)
        if n * 100 >= 60 * size:
            dominant[label].append(i)
        if n * 100 >= 16 * size:
            nearby[i].append((label, n))
    for i, group in nearby.items():
        size = int(peaks.sizes[i])
        for (a, na), (b, nb) in combinations(group, 2):
            # When the same pair occurs at several peaks, show the strongest
            # shared evidence, keeping both shares from the same neighbourhood.
            strength = min(na, nb) / size
            if b not in links[a] or strength > links[a][b][0]:
                links[a][b] = strength, na, nb, size
                links[b][a] = strength, nb, na, size
    result = {}
    for label in sorted(tested):
        strong = dominant[label]
        result[label] = {
            "peaks": len(strong),
            "span_m": round(float(pdist(peaks.centers[strong, :2]).max()), 2)
            if len(strong) > 1
            else None,
            "peers": [
                {"label": peer, "own": a, "other": b, "total": n}
                for peer, (_, a, b, n) in sorted(links[label].items())
            ],
        }
    return result


def assignments(size, items):
    """Use the inventory's exact point lists. Abstain on shared polygon boundaries."""
    labels = np.full(size, -1, dtype=np.int64)
    for label, rows in items:
        if label < 0 or np.any(rows < 0) or np.any(rows >= size):
            raise ValueError("Invalid label or source row")
        labels[rows] = np.where(labels[rows] == -1, label, -2)
    return labels


def inventory_checks(xyz, methods):
    peaks = find_peaks(xyz)
    checks = {}
    for items in methods.values():
        ids = [(f["properties"]["label"], rows) for f, rows in items]
        labels = assignments(len(xyz), ids)
        result = screen(peaks, labels)
        for f, _ in items:
            p = f["properties"]
            checks[p["id"]] = result.get(p["label"])
    return checks


def grouping_fields(check):
    """Blank fields distinguish unsupported crowns from zero dominant peaks."""
    return {
        "dominant_peaks": check["peaks"] if check else None,
        "peak_span_m": check["span_m"] if check else None,
        "split_peer_labels": "|".join(str(p["label"]) for p in check["peers"])
        if check
        else None,
    }
