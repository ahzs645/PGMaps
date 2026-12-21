"""Test tree delineation on frozen aerial returns. Prompts use known labels only when explicitly marked assisted."""

import csv
import itertools
import os
import time
from pathlib import Path

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from score_crown_review import _index, _match

where = Path(os.getenv("EVIDENCE", "evidence"))
results = Path(os.getenv("PREVIOUS", "result"))
plots = sorted(f.name.split("-")[0] for f in (where / "pilot").glob("*-cloud.npz"))


def save(name, rows):
    with open(name + ".csv", "w") as f:
        w = csv.DictWriter(f, list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def inputs(k):
    d = np.load(where / "pilot" / (k + "-cloud.npz"))
    lab = {
        "raw": d["wb05_raw"],
        "coarse": d["wb25_raw"],
        "grid": d["grid"],
        "sam": d["sam"],
    }
    lab.update(
        {
            j: v
            for j, v in np.load(results / (k + "-rescue.npz")).items()
            if j in ("base", "column", "near")
        }
    )
    inv = np.load(where / "out" / (k + "-voxels.npz"))["inverse"]
    for j in ("sat", "fora"):
        lab[j] = np.load(where / "out" / (k + "-" + j + ".npz"))["standard"][inv]
    return d["xyz"], d["ref"], lab


def groups(z, ids):
    tags, i = _index(z, ids)
    order = np.argsort(i, kind="stable")
    ranges = np.searchsorted(i, np.arange(len(tags) + 1), sorter=order)
    return tags, [order[lo:hi] for lo, hi in itertools.pairwise(ranges)]


def tips(p, l):
    _tags, rows = groups(p[:, 2], l)
    return np.array([ix[p[ix, 2].argmax()] for ix in rows], dtype=int)


def graph(p, step=0.16, scale=0.65, n=14):
    # Shared voxel centroids. No labels or site identifiers.
    u = np.floor((p - p.min(axis=0)) / step).astype("i8")
    key = (u[:, 0] * 1024 + u[:, 1]) * 1024 + u[:, 2]
    _, inv, N = np.unique(key, return_inverse=True, return_counts=True)
    centers = np.column_stack([np.bincount(inv, weights=t) / N for t in p.T])
    v = centers * [1, 1, scale]
    d, ix = cKDTree(v).query(v, k=n + 1)
    return inv, centers, d[:, 1:].astype("f4"), ix[:, 1:].astype("i4")


def paths(g, exponent=2.3):
    _inv, _centers, d, ix = g
    W = csr_matrix(
        (
            d.ravel() ** exponent,
            ix.ravel(),
            np.arange(0, ix.size + 1, ix.shape[1], dtype="i4"),
        ),
        shape=(len(ix), len(ix)),
    )
    return W.maximum(W.T)


def spread(g, W, p, seeds, mode="single"):
    inv, v = g[:2]
    if not len(seeds):
        return np.zeros(len(p), "i4")
    start, which = np.unique(inv[seeds], return_index=True)
    ind = np.zeros(len(v), dtype="i4")
    ind[start] = which + 1
    if mode == "core":
        dist, j = cKDTree(p[seeds, :2]).query(v[:, :2])
        ht = p[seeds[j], 2]
        ix = (
            (dist < 0.28)
            & (v[:, 2] < ht + 0.25)
            & (v[:, 2] > ht - np.maximum(2.0, ht * 0.25))
        )
        ind[ix] = j[ix] + 1
        ind[start] = which + 1
        start = np.flatnonzero(ind)
    _, _, source = dijkstra(
        W, directed=True, indices=start, return_predecessors=True, min_only=True
    )
    out = np.zeros(len(v), "i4")
    ok = source >= 0
    out[ok] = ind[source[ok]]
    return out[inv]


def score_cloud(k, p, y, lab, trees, stats):
    assert p[:, 2].min() >= 2
    tags, gt = _index(p[:, 2], y)
    _, q = groups(p[:, 2], y)
    centers = np.array(
        [
            np.median(p[idx[p[idx, 2] >= np.percentile(p[idx, 2], 90)], :2], axis=0)
            for idx in q
        ]
    )
    pairs = cKDTree(centers).query_pairs(5, output_type="ndarray")
    h = np.array([p[r, 2].max() for r in q])
    near = np.any(
        (np.linalg.norm(centers[:, None] - centers[None], axis=-1) <= 3)
        & (h[None] > h[:, None] + 2),
        axis=1,
    )
    for m, a in lab.items():
        ids, t = _index(p[:, 2], a)
        M = len(ids)
        tab = np.bincount(
            gt * (M + 1) + t, minlength=(len(tags) + 1) * (M + 1)
        ).reshape(len(tags) + 1, -1)
        x = tab[:-1, :-1]
        ref = tab[:-1].sum(1)
        pred = tab[:, :-1].sum(0)
        j = x / (ref[:, None] + pred[None] - x)
        rec = x / ref[:, None]
        prec = x / pred[None]
        s, b = _match(j, 0.50)
        match = np.full(len(tags), -1)
        match[s] = ids[b]
        clean = np.zeros(len(tags), bool)
        clean[s] = (prec[s, b] >= 0.90) & (rec[s, b] >= 0.90)

        def pairs_pass(flag):
            return int(flag[pairs].all(axis=1).sum())

        stats.append(
            {
                "plot": k,
                "method": m,
                "reference": len(tags),
                "predicted": M,
                "matched": len(s),
                "at75": (j[s, b] >= 0.75).sum(),
                "at90": (j[s, b] >= 0.9).sum(),
                "perfect": (j[s, b] == 1).sum(),
                "near": (near[s]).sum(),
                "clean": clean.sum(),
                "pairs": len(pairs),
                "resolved": pairs_pass(match > 0),
                "both_clean": pairs_pass(clean),
                "splits": ((rec >= 0.2).sum(1) > 1).sum(),
                "merges": ((rec >= 0.2).sum(0) > 1).sum(),
                "sum_iou": j[s, b].sum(),
            }
        )
        for i, tag in enumerate(tags):
            best = int(np.argmax(j[i])) if M else -1
            has = best >= 0 and j[i, best] > 0
            trees.append(
                {
                    "plot": k,
                    "tree": tag,
                    "method": m,
                    "matched": match[i],
                    "best": ids[best] if has else -1,
                    "iou": j[i, best] if has else 0,
                    "precision": prec[i, best] if has else 0,
                    "recall": rec[i, best] if has else 0,
                    "clean": int(clean[i]),
                    "near": int(near[i]),
                    "height": h[i],
                    "x": centers[i, 0],
                    "y": centers[i, 1],
                    "points": ref[i],
                }
            )


def finish(stats, trees, tag):
    save(tag + "-plots", stats)
    save(tag + "-trees", trees)
    total = []
    for m in sorted({r["method"] for r in stats}):
        a = [r for r in stats if r["method"] == m]
        q = {j: sum(v[j] for v in a) for j in list(a[0])[2:]}
        q["f1"] = round(200 * q["matched"] / (q["reference"] + q["predicted"]), 2)
        q["pq"] = round(200 * q["sum_iou"] / (q["reference"] + q["predicted"]), 2)
        total.append(dict(method=m, **q))
    save(tag + "-summary", total)


def run():
    trees = []
    stats = []
    times = []
    for k in plots:
        p, y, lab = inputs(k)
        start = time.perf_counter()
        g = graph(p)
        W = paths(g)
        grid_s = time.perf_counter() - start
        for m in ("column", "base", "raw", "coarse", "sam", "grid", "known"):
            seeds = tips(p, y if m == "known" else lab[m])
            start = time.perf_counter()
            lab[m + "Graph"] = spread(g, W, p, seeds)
            elapsed = time.perf_counter() - start
            times.append(
                {
                    "plot": k,
                    "method": m,
                    "n": len(p),
                    "graph": grid_s,
                    "delineation": elapsed,
                }
            )
            if m in ("column", "known"):
                lab[m + "Core"] = spread(g, W, p, seeds, "core")
                lab[m + "Flat"] = (
                    cKDTree(p[seeds, :2]).query(p[:, :2])[1] + 1
                    if len(seeds)
                    else np.zeros(len(y), "i4")
                )
        del W, g
        score_cloud(k, p, y, lab, trees, stats)
        np.savez_compressed(
            k + "-graph.npz",
            **{
                m: v.astype("i2")
                for m, v in lab.items()
                if m.endswith(("Graph", "Core", "Flat"))
            },
        )
        print(k, len(p), round(grid_s, 2), flush=True)
        del p, y, lab
    finish(stats, trees, "bench")
    save("clock", times)


if __name__ == "__main__":
    run()
