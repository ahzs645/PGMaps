"""Blind stem search on the expanded BC replay. No fitted plot translation.

Build the candidates and limits before using the field rows. Score the first
pass once, then lock those assignments. A rotation changes the angle only of
the extra candidates and is a diagnostic for coincidental proximity.
"""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
from calibrate import detect, features, weights
from return_peaks import clean, normalize, peaks
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist


def match(x, y, r=2, dz=3):
    if not len(x) or not len(y):
        return np.array([], int), np.array([], int)
    d = cdist(x[:, :2], y[:, :2])
    v = np.abs(x[:, None, 2] - y[None, :, 2])
    penalty = (len(x) + 1) * (r + dz + 1)
    cost = np.c_[
        np.where((d <= r) & (v <= dz), d + 0.08 * v, penalty * 2),
        np.full((len(x), len(x)), penalty),
    ]
    a, b = linear_sum_assignment(cost)
    keep = b < len(y)
    return a[keep], b[keep]


def shoulders(h, x0, y0):
    z = h[1:-1, 1:-1]
    near = np.stack(
        [
            h[1 + dy : h.shape[0] - 1 + dy, 1 + dx : h.shape[1] - 1 + dx]
            for dy in [-1, 0, 1]
            for dx in [-1, 0, 1]
            if dx or dy
        ]
    )
    axes = (z - np.maximum(near[:4], near[:3:-1]) >= 0.5).sum(0)
    lower = (near < z).sum(0)
    i, j = np.where((z > 10) & (axes >= 2) & (lower >= 6) & np.isfinite(near).all(0))
    return np.c_[x0 + j + 1, y0 - i - 1, z[i, j], lower[i, j], np.zeros(len(i))]


def select(pool, base, budget, space=2):
    selected = []
    if budget < 1:
        return np.empty((0, 3))
    for p in pool:
        if len(base) and np.min(np.linalg.norm(base[:, :2] - p[:2], axis=1)) < space:
            continue
        if any(np.linalg.norm(q[:2] - p[:2]) < space for q in selected):
            continue
        selected.append(p[:3])
        if len(selected) >= budget:
            break
    return np.array(selected).reshape(-1, 3)


def ranked(pool):
    return pool[np.lexsort((-pool[:, 2], -pool[:, 3]))]


def proposals(signal, shoulder, base, budget):
    strong = ranked(signal[(signal[:, 3] >= 5) & (signal[:, 4] == 0)])
    lower = ranked(signal[(signal[:, 3] >= 5) & (signal[:, 4] > 0)])
    free = ranked(signal)
    mixed = np.concatenate([strong, lower])
    return {
        "Original": np.empty((0, 3)),
        "Shoulders": select(ranked(shoulder), base, budget),
        "Fine peaks": select(strong, base, budget),
        "Lower layers": select(lower, base, budget),
        "Combined": select(mixed, base, budget),
        "Combined uncapped": select(mixed, base, np.inf),
        "Relaxed": select(free, base, budget, 1.5),
    }


def score(first, added, ref, hidden, r=2, dz=3):
    u, v = match(first, ref, r, dz)
    remaining = np.delete(ref, v, axis=0)
    i, j = match(added, remaining, r, dz)
    control = []
    for t in np.arange(1, 12) * np.pi / 6:
        c, s = np.cos(t), np.sin(t)
        test = added.copy()
        test[:, :2] = added[:, :2] @ np.array([[c, s], [-s, c]])
        control.append(len(match(test, remaining, r, dz)[0]))
    return {
        "plots": 1,
        "reference": len(ref),
        "original": len(first),
        "base": len(u),
        "extra": len(added),
        "matched": len(i),
        "suppressed": np.delete(hidden, v)[j].sum(),
        "rotated": np.mean(control),
    }


def metrics(table):
    a = table.groupby(["set", "radius", "method"], sort=False).sum()
    a["precision"] = (a.base + a.matched) / (a.original + a.extra)
    a["recall"] = (a.base + a.matched) / a.reference
    a["F1"] = 2 * (a.base + a.matched) / (a.reference + a.original + a.extra)
    a["extra_match_rate"] = a.matched / a.extra
    return a.reset_index()


def run(folder):
    train = pd.read_csv(folder / "map/donors.csv")
    plots = pd.read_csv(folder / "pool.csv")
    rows = pd.read_csv(folder / "trees.csv")
    hits = pd.read_csv(folder / "hits.csv").set_index("site")
    results = []
    for q in plots.itertuples():
        path = folder / "points" / f"{q.site}.npz"
        if not path.exists() or q.site not in hits.index:
            continue
        raw = normalize(clean(np.load(path)["a"]))
        h = np.full((82, 82), np.nan)
        x, y = (
            np.floor(raw[:, 0] + 41).astype(int),
            np.floor(41 - raw[:, 1]).astype(int),
        )
        np.fmax.at(h, (y.clip(0, 81), x.clip(0, 81)), raw[:, 2])
        i, j = np.indices(h.shape)
        z = h[np.hypot(j - 40.5, i - 40.5) <= q.rad]
        if np.isfinite(z).mean() < 0.9:
            continue
        c, _ = detect(h, -40.5, 40.5)
        c = c[np.hypot(c.x, c.y) <= q.rad]
        first = c[["x", "y", "h"]].to_numpy()
        signal = peaks(raw)
        a = train[train.group != q.group]
        w = weights(a, pd.DataFrame([features(z, c, q.ha)]), "Forest")[0]
        budget = max(0, int(np.floor((w @ a.sph.values) * q.ha - len(first))))

        def clip(pool, rad=q.rad):
            return pool[np.hypot(pool[:, 0], pool[:, 1]) <= rad]

        methods = proposals(
            clip(signal), clip(shoulders(h, -40.5, 40.5)), first, budget
        )
        stand = rows[
            (rows.site == q.site)
            & (rows.TREE_WT == 1)
            & (rows.DBH >= 2)
            & (rows.LV_D == "L")
            & (rows.S_F == "S")
            & (rows.HEIGHT > 10)
        ]
        valid = stand.dropna(subset=["AZIMUTH", "DISTANCE"])
        if not len(stand) or len(valid) < 0.95 * len(stand):
            continue
        for key, t in [
            ("All mapped", valid),
            (
                "Measured height",
                valid[
                    (valid.HEIGHT_SOURCE == "Field measured")
                    & (valid.BROKEN_TOP_IND == "N")
                ],
            ),
        ]:
            if len(t) == 0:
                continue
            ang = np.radians(t.AZIMUTH - hits.loc[q.site, "conv"])
            ref = np.c_[np.sin(ang) * t.DISTANCE, np.cos(ang) * t.DISTANCE, t.HEIGHT]
            for r in (1, 1.5, 2):
                for name, d in methods.items():
                    results.append(
                        {
                            "set": key,
                            "method": name,
                            "radius": r,
                            **score(first, d, ref, (t.CR_CL == "S").values, r),
                        }
                    )
    return metrics(pd.DataFrame(results))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("replay", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    table = run(args.replay)
    table.to_csv(args.output, index=False)
    print(table[table.radius == 2].round(3).to_string(index=False))
