"""Test canopy competition and column evidence with a held-out site and an untouched manual-ID scorer."""

import os
import time
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
from score_crown_review import score
from sklearn.ensemble import ExtraTreesRegressor

from common import read, save

base = Path(os.environ["EVIDENCE"])
plots = [r["site"] + "_" + r["plot"] for r in read("borfit")]
status = {
    (r["plot"], int(r["tree"])): int(r["taller_within_3m"]) > 0 for r in read("overlap")
}


def cloud(k):
    return np.load(base / "pilot" / (k + "-cloud.npz"))


def load(k):
    return dict(np.load(base / "out" / (k + "-features.npz")))


def indexing(raw, a):
    src = {}
    for name in set(a["name"]):
        r = raw[name]
        order = np.argsort(r, kind="stable")
        ids = np.unique(a["tag"][a["name"] == name])
        edges = np.searchsorted(r, ids, sorter=order)
        end = np.searchsorted(r, ids, side="right", sorter=order)
        for t, i, j in zip(ids, edges, end):
            src[name, t] = order[i:j].astype("i4")
    return [src[pair] for pair in zip(a["name"], a["tag"])]


def geometry(k, a):
    with cloud(k) as raw:
        return axes(raw["xyz"], indexing(raw, a), a)


def axes(p, ix, a):
    stats = []
    xy = []
    for u in ix:
        q = p[u]
        z = q[:, 2]
        h = z.max()
        top = np.median(q[z >= np.percentile(z, 90), :2], axis=0)
        xy.append(top)
        t = z < h * 0.77
        v = q[t]
        n = len(v)
        row = [n / len(q), h]
        # Densest 60 cm column in the lower portion, independent of absolute point count.
        if n >= 6:
            xy0 = v[:, :2]
            ij = np.floor((xy0 - top) / 0.6).astype("i4")
            key = (
                (ij[:, 0] - ij[:, 0].min()) * (np.ptp(ij[:, 1]) + 1)
                + ij[:, 1]
                - ij[:, 1].min()
            )
            sel = key == np.bincount(key).argmax()
            c = xy0[sel].mean(0)
            d = np.linalg.norm(xy0 - c, axis=1)
            bins = np.bincount((v[d < 0.42, 2] / 0.75).astype(int))
            run = best = 0
            for b in bins:
                run = run + 1 if b >= 2 else 0
                best = max(best, run)
            row.extend(
                [
                    np.linalg.norm(top - c),
                    sel.mean(),
                    sum(bins >= 2) * 0.75 / h,
                    best * 0.75 / h,
                    (d < 0.42).mean(),
                ]
            )
        else:
            row.extend([-1.0, 0.0, 0.0, 0.0, 0.0])
        stats.append(row)
    h = a["geometry"][:, 1]
    xy = np.array(xy)
    tree = cKDTree(xy)
    for i, u in enumerate(tree.query_ball_tree(tree, 4)):
        j = np.asarray(u)
        d = np.linalg.norm(xy[j] - xy[i], axis=1)
        high = (h[j] - h[i] > 2) & (d <= 3)
        stats[i].extend(
            [
                sum(high),
                d[high].min(initial=4.0),
                h[j].max() - h[i],
                sum((d < 0.7) & (abs(h[j] - h[i]) < 1)),
                sum(d <= 2),
                h[i] / np.percentile(h, 95),
            ]
        )
    return np.array(stats)


def assign(a, ix, p, mode, threshold):
    vals = a["score" if mode == "shape" else "context"]
    lab = np.zeros(len(p), "i2")
    n = 0
    for j in np.argsort(-vals, kind="stable"):
        v = a["axis"][j]
        lower = (mode == "near" and v[7] > 0) or (
            mode == "column" and v[7] > 0 and v[5] * v[1] >= 3
        )
        if vals[j] < (0.18 if lower else threshold):
            continue
        u = ix[j]
        sel = u[lab[u] == 0]
        if len(sel) < len(u) * 0.60:
            continue
        n += 1
        lab[sel] = n
    return lab


if __name__ == "__main__":
    tic = time.perf_counter()
    features = {k: load(k) for k in plots}
    for k, a in features.items():
        a["axis"] = geometry(k, a)
        print(k, len(a["axis"]), flush=True)
    print("features_s", time.perf_counter() - tic, flush=True)
    rec = []
    decisions = []
    summ = []
    for seed in [17, 23, 42]:
        for site in sorted({k[:7] for k in plots}):
            train = [k for k in plots if k[:7] != site]
            test = [k for k in plots if k[:7] == site]
            for choice in ["score", "context"]:
                mat = {
                    k: np.column_stack(
                        [a["geometry"], a["cross"]]
                        + ([a["axis"]] if choice == "context" else [])
                    )
                    for k, a in features.items()
                }
                model = ExtraTreesRegressor(
                    random_state=seed,
                    n_estimators=128,
                    min_samples_leaf=3,
                    max_features=0.75,
                    n_jobs=1,
                ).fit(
                    np.vstack([mat[k] for k in train]),
                    np.hstack([features[k]["iou"] for k in train]),
                )
                for k in test:
                    features[k][choice] = model.predict(mat[k])
            for k in test:
                a = features[k]
                with cloud(k) as raw:
                    p = raw["xyz"]
                    y = raw["ref"]
                    ix = indexing(raw, a)
                lab = {
                    name: assign(a, ix, p, mode, t)
                    for name, mode, t in [
                        ("base", "shape", 0.3),
                        ("context", "context", 0.3),
                        ("column", "column", 0.3),
                        ("near", "near", 0.3),
                        ("relaxed", "context", 0.18),
                        ("strict", "context", 0.45),
                    ]
                }
                if seed == 17:
                    assert np.array_equal(
                        lab["base"],
                        np.load(base / "out" / (k + "-pred.npz"))["shape30"],
                    )
                    np.savez_compressed("result/" + k + "-rescue.npz", **lab)
                for name, result in score(p, y, lab).items():
                    tree = result["trees"]
                    s = result["summary"]
                    near = sum(
                        t["matched_id"] > 0 and status[k, t["tree"]] for t in tree
                    )
                    rec.append(dict(seed=seed, method=name, plot=k, near=near, **s))
                    if seed == 17:
                        decisions.extend(dict(plot=k, method=name, **t) for t in tree)
        for name in lab:
            t = [w for w in rec if w["method"] == name and w["seed"] == seed]
            q = {
                k: sum(i[k] for i in t)
                for k in (
                    "matched",
                    "predicted",
                    "extra",
                    "missed",
                    "at75",
                    "near",
                    "splits",
                    "merges",
                    "resolved",
                )
            }
            q.update(
                f1=200 * q["matched"] / (q["predicted"] + 504),
                recall=100 * q["near"] / 217,
            )
            summ.append(dict(seed=seed, method=name, **q))
            print(
                seed,
                name,
                q["matched"],
                q["extra"],
                q["near"],
                round(q["f1"], 3),
                flush=True,
            )
        save("rescue", summ)
        save("rescue-plots", rec)
        save("rescue-trees", decisions)
