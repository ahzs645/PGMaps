"""Extract local peak evidence from BC point returns in a metric frame.

Inputs for the three public examples are ground-classified LidarBC LAZ
tiles. XY in a packed example is relative to its BC Albers centre. No
inventory, training coordinates or tree IDs enter this step.
"""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree


def clean(a):
    return a[np.isfinite(a[:, :4]).all(axis=1) & ~np.isin(a[:, 3], [7, 18])]


def normalize(a):
    g = a[a[:, 3] == 2]
    if len(g) < 25:
        raise ValueError("Missing ground support")
    tree = cKDTree(g[:, :2])
    parts = []
    for start in range(0, len(a), 200000):
        p = a[start : start + 200000]
        dist, ids = tree.query(p[:, :2], k=4)
        w = (dist + 0.1) ** -2
        h = p[:, 2] - (g[ids, 2] * w).sum(1) / w.sum(1)
        ok = (dist[:, 0] < 10) & (h >= -1) & (h <= 80)
        parts.append(np.c_[p[ok, :2], np.maximum(0, h[ok])].astype("f"))
    return np.concatenate(parts)


def peaks(points, threshold=10):
    """Highest return per half-metre pixel and separated lower layers.

    A local top has no taller returns inside a 1 m radius and 4 m up.
    Require nearby support immediately below it. A higher, detached return
    within the column assigns a lower-layer flag, never a species or status.
    """
    p = points[points[:, 2] > threshold - 2]
    if not len(p):
        return np.empty((0, 5))
    ix, iy = np.floor(p[:, :2] * 2).astype(int).T
    s = np.lexsort((-p[:, 2], iy, ix))
    take = np.r_[
        True, (np.diff(ix[s]) != 0) | (np.diff(iy[s]) != 0) | (np.diff(p[s, 2]) < -4)
    ]
    top = p[s[take]]
    top = top[top[:, 2] > threshold]
    if not len(top):
        return np.empty((0, 5))
    # Pool duplicates at equal elevations on the later spacing pass.
    tree = cKDTree(top[:, :2])
    out = []
    for block in np.array_split(top, 1 + len(top) // 25000):
        near = tree.query_ball_point(block[:, :2], 1.0)
        n = np.array([len(j) for j in near])
        ii = np.repeat(np.arange(len(n)), n)
        jj = np.concatenate(near)
        dz = top[jj, 2] - block[ii, 2]
        hi = np.bincount(ii[(dz > 0) & (dz <= 4)], minlength=len(n))
        above = np.bincount(ii[dz > 4], minlength=len(n))
        support = np.bincount(ii[(dz >= -2) & (dz <= 0)], minlength=len(n))
        k = (hi == 0) & (support >= 3)
        out.append(np.c_[block[k], support[k], above[k]])
    return np.concatenate(out)


def crop(file, epsg, centre):
    import laspy
    from pyproj import Transformer

    transform = Transformer.from_crs(epsg, 3005, always_xy=True)
    a, b = Transformer.from_crs(3005, epsg, always_xy=True).transform(*centre)
    with laspy.open(file) as f:
        for p in f.chunk_iterator(500000):
            keep = (np.abs(np.asarray(p.x) - a) < 260) & (
                np.abs(np.asarray(p.y) - b) < 260
            )
            if not keep.any():
                continue
            q = p[keep]
            x, y = transform.transform(np.asarray(q.x), np.asarray(q.y))
            x -= centre[0]
            y -= centre[1]
            k = (abs(x) < 180) & (abs(y) < 180)
            if k.any():
                yield np.c_[
                    x[k], y[k], np.asarray(q.z)[k], np.asarray(q.classification)[k]
                ].astype("f")


def pack(a, source, path):
    a = clean(a)
    pts = normalize(a)
    signals = peaks(pts)
    rows = np.rint(signals * [100, 100, 100, 1, 1]).astype(int)
    obj = {"url": source, "returns": len(a), "peaks": rows.tolist()}
    path.write_bytes(
        gzip.compress(json.dumps(obj, separators=(",", ":")).encode(), mtime=0)
    )
    print(path, len(a), len(rows), int((rows[:, 4] > 0).sum()))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("tile", type=Path)
    cli.add_argument("epsg", type=int)
    cli.add_argument("centre", nargs=2, type=int)
    cli.add_argument("url")
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    pack(
        np.concatenate(list(crop(args.tile, args.epsg, args.centre))),
        args.url,
        args.output,
    )
