import csv
from pathlib import Path

import numpy as np


def read(n, base="inputs"):
    with open(Path(base) / (n + ".csv")) as f:
        return list(csv.DictReader(f))


def save(n, rows):
    with open(Path("result") / (n + ".csv"), "w") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def col(rows, k):
    return np.array([float(t[k]) for t in rows])


def strcol(rows, k):
    return np.array([t[k] for t in rows])


plots = read("plots")
f = read("field")
area = col(plots, "area")
x = col(plots, "p95c")
y = col(plots, "live_net")
sheet = strcol(plots, "sheet")
region = np.array([v[:4] for v in sheet])
zone = strcol(plots, "zone")
bec = strcol(plots, "bec")
ids = strcol(plots, "plot")
folds = {"sheet": sheet, "region": region, "zone": zone}


def score(pred, truth=y, weights=area):
    er = weights * (pred - truth)
    den = weights @ truth
    return {
        "wape": 100 * sum(abs(er)) / den,
        "bias": 100 * sum(er) / den,
        "mae": np.mean(abs(pred - truth)),
        "high": int(sum(er > 0)),
    }


def slope(train, x=x, y=y):
    return (area[train] * x[train]) @ y[train] / (area[train] @ (x[train] ** 2))


def canopy(group=sheet):
    return np.array([x[i] * slope(group != s) for i, s in enumerate(group)])


def fit(features, target, tr, te, weights=None, penalty=2.0):
    # Regression with an unpenalized constant. Centre, scale and select columns only on training observations.
    a = features[tr]
    b = features[te]
    w = np.ones(len(a)) if weights is None else weights[tr]
    w = w / w.sum()
    mu = np.average(a, axis=0, weights=w)
    sd = np.sqrt(w @ (a - mu) ** 2)
    keep = sd > 1e-8
    scale = lambda v: np.clip((v[:, keep] - mu[keep]) / sd[keep], -3, 3)
    a = scale(a)
    b = scale(b)
    v = target[tr]
    base = w @ v
    if not a.shape[1]:
        return np.tile(base, (len(b), 1)) if v.ndim > 1 else np.full(len(b), base)
    mat = a.T * w
    coef = np.linalg.solve(
        mat @ a + np.eye(a.shape[1]) * penalty * a.shape[1], mat @ (v - base)
    )
    return base + b @ coef
