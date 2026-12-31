"""Reference-free alternate masks to audit lower returns and concealed neighbours."""

import numpy as np
from bench import groups
from scipy.spatial import cKDTree


def support(q):
    # Repeated vertical support near a tip. This is not a measured stem position.
    z = q[:, 2]
    h = z.max()
    axis = np.median(q[z >= h - 0.75, :2], axis=0)
    narrow = np.linalg.norm(q[:, :2] - axis, axis=1) <= 0.55
    levels = np.unique(np.floor(z[narrow] * 2)) * 0.5
    return axis, h, len(levels) >= 6 and np.any(levels < 0.65 * h)


def variants(p, rank, fiv):
    """Fill only unassigned lower returns. Test splitting as a separate treatment."""
    if len(rank) != len(p) or len(fiv) != len(p):
        raise ValueError("Bad point order")
    fill = rank.copy()
    pieces = {}
    n = np.bincount(rank)
    for tag, ix in zip(*groups(p[:, 2], fiv)):
        counts = np.bincount(rank[ix])
        counts[0] = 0
        best = counts.argmax()
        overlap = counts[best]
        if best == 0 or overlap < 0.60 * len(ix) or overlap < 30:
            continue
        same = ix[rank[ix] == best]
        axis, h, valid = support(p[same])
        if not valid:
            continue
        pieces.setdefault(best, []).append((tag, axis, h, same))
        # Mutual agreement on the main crown plus two nearby assigned returns.
        if overlap < 0.55 * n[best]:
            continue
        free = ix[(rank[ix] == 0) & (p[ix, 2] < 0.70 * h)]
        if not len(free):
            continue
        dist = cKDTree(p[same]).query(p[free], k=2)[0]
        fill[free[dist[:, 1] <= 0.5]] = best
    split = fill.copy()
    nextid = int(rank.max()) + 1
    for owner, candidates in pieces.items():
        accepted = []
        for _, axis, h, ix in sorted(candidates, key=lambda row: -len(row[-1])):
            if len(ix) < 0.10 * n[owner]:
                continue
            if any(np.linalg.norm(axis - other) < 0.9 for other in accepted):
                continue
            if accepted:
                split[ix] = nextid
                nextid += 1
            accepted.append(axis)
    return fill, split
