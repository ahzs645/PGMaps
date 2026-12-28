"""Transfer a drone-trained scorer onto separate airborne plots. No field locations used to fit or generate IDs."""

from time import perf_counter

import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist

from common import area, col, f, ids, read, save, score, sheet, slope, strcol
from rescue import ExtraTreesRegressor, assign, axes, geometry, load
from rescue import plots as trainkeys
from unlabelled import propose


def peaks(p, labels, r):
    ix = np.flatnonzero(labels > 0)
    tags, u = np.unique(labels[ix], return_inverse=True)
    h = p[ix, 2]
    height = np.zeros(len(tags))
    np.maximum.at(height, u, h)
    peak = np.full(len(tags), len(p))
    top = height[u] == h
    np.minimum.at(peak, u[top], ix[top])
    t = p[peak]
    return t[(np.linalg.norm(t[:, :2], axis=1) <= r) & (t[:, 2] >= 5)]


def match(obs, det, angle=0):
    a = np.deg2rad(angle)
    u, v = np.cos(a), np.sin(a)
    d = cdist(obs[:, :2], det[:, :2] @ np.array([[u, v], [-v, u]]))
    valid = (d <= 2) & (
        abs(obs[:, None, 2] - det[None, :, 2]) <= np.maximum(3, 0.25 * obs[:, None, 2])
    )
    i, j = linear_sum_assignment(np.where(valid, d, (min(d.shape) + 1) * 3))
    return i[valid[i, j]]


def fit_models():
    data = [load(k) for k in trainkeys]
    for k, a in zip(trainkeys, data):
        a["axis"] = geometry(k, a)
    models = {}
    for mode in ("score", "context"):
        features = ["geometry", "cross"] + (["axis"] if mode == "context" else [])
        xx = np.vstack([np.column_stack([a[k] for k in features]) for a in data])
        m = ExtraTreesRegressor(
            n_estimators=128,
            random_state=17,
            max_features=0.75,
            min_samples_leaf=3,
            n_jobs=1,
        )
        models[mode] = (features, m.fit(xx, np.concatenate([a["iou"] for a in data])))
    return models


def run():
    models = fit_models()
    radii = {r["site"]: float(r["radius_m"]) for r in read("BC-plots")}
    rows = []
    z = np.load("inputs/peaks.npz")
    for k in ids:
        with np.load("inputs/air/" + k + ".npz") as raw:
            m = dict(raw)
        p = m.pop("xyz")
        ti = perf_counter()
        a, ix = propose(p, m)
        a["axis"] = axes(p, ix, a)
        for mode, (features, model) in models.items():
            a[mode] = model.predict(np.column_stack([a[q] for q in features]))
        pred = {
            name: peaks(p, assign(a, ix, p, mode, t), radii[k])
            for name, mode, t in [
                ("base", "shape", 0.3),
                ("context", "context", 0.3),
                ("column", "column", 0.3),
                ("near", "near", 0.3),
                ("relaxed", "context", 0.18),
                ("strict", "context", 0.45),
            ]
        }
        duration = perf_counter() - ti
        # Original baselines use all 80 m of context. Repeat using the 4 m crop as a sensitivity check.
        for label in ["col05", "col25", "wb05_raw", "grid"]:
            pred[label] = z[k + "_" + label][:, :3]
            pred["crop_" + label] = peaks(p, m[label], radii[k])
        ground = [t for t in f if t["site"] == k]
        obs = np.column_stack(
            [col(ground, t) for t in ("x", "y", "height", "dbh", "volume")]
        )
        low = np.isin(strcol(ground, "tier"), ["I", "S"])
        for name, t in pred.items():
            i = match(obs, t)
            null = np.mean([len(match(obs, t, v)) for v in range(15, 360, 15)])
            rows.append(
                {
                    "site": k,
                    "method": name,
                    "nt": len(t),
                    "matched": len(i),
                    "rotation_mean": null,
                    "low": sum(low[i]),
                    "nt_low": sum(low),
                    "amt": sum(obs[i, 4]),
                    "all_m3": sum(obs[:, 4]),
                    "merchant": sum(obs[i, 3] >= 17.5),
                    "h3": sum(t[:, 2] ** 3),
                    "seconds_for_six": duration,
                }
            )
    save("air-matches", rows)
    metrics = []
    for label in pred:
        a = [t for t in rows if t["method"] == label]
        total = lambda k, a=a: sum(r[k] for r in a)

        def volume(v):
            est = np.array([slope(sheet != s, x=v) * v[j] for j, s in enumerate(sheet)])
            return score(est)["wape"]

        out = {
            "method": label,
            "n": total("nt"),
            "matched": total("matched"),
            "f1": 200 * total("matched") / (total("nt") + len(f)),
            "null": total("rotation_mean"),
            "low": 100 * total("low") / total("nt_low"),
            "merchant": total("merchant"),
            "volume_linked": 100 * total("amt") / total("all_m3"),
            "density_wape": volume(col(a, "nt") / area),
            "height3_wape": volume(col(a, "h3") / area),
        }
        metrics.append(out)
        print(label, *(round(float(out[k]), 2) for k in list(out)[1:]), flush=True)
    assert next(t for t in metrics if t["method"] == "col25")["matched"] == 542
    save("air-transfer", metrics)


if __name__ == "__main__":
    run()
