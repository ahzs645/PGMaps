"""Matched comparisons for the public BC expedition and the de-identified PSP replay."""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import ExtraTreesClassifier, ExtraTreesRegressor
from sklearn.metrics import f1_score
from sklearn.model_selection import GroupKFold


def gain(delta, groups):
    a = pd.DataFrame({"d": delta, "g": groups}).groupby("g").d.agg(["sum", "size"]).to_numpy()
    if len(a) < 10:
        return np.nan, np.nan
    draws = np.random.default_rng(448).integers(len(a), size=(10000, len(a)))
    b = a[draws].sum(1)
    return np.percentile(100 * b[:, 0] / b[:, 1], [2.5, 97.5])


def subsets(a):
    if a.groupby("group").fold.nunique().max() != 1:
        raise ValueError("A geographic group spans multiple folds")
    if a.fold.isna().any() or a.fold.nunique() < 2:
        raise ValueError("At least two complete folds required")
    for k in sorted(a.fold.unique()):
        yield np.flatnonzero(a.fold != k), np.flatnonzero(a.fold == k)


def classify(a, models, ref, leaf, target="species"):
    a = a.copy().reset_index(drop=True)
    p = a[["plot", "group", "fold", target]].copy()
    p["seen"] = False
    for k in ["prior", *models]:
        p[k] = ""
    for i, j in subsets(a):
        y = a.loc[i, target]
        p.loc[j, "seen"] = a.loc[j, target].isin(y)
        p.loc[j, "prior"] = y.mode().iloc[0]
        for name, cols in models.items():
            model = ExtraTreesClassifier(
                n_estimators=240, min_samples_leaf=leaf, max_features=0.65, random_state=295
            )
            p.loc[j, name] = model.fit(a.loc[i, cols], y).predict(a.loc[j, cols])
    rows = []
    for scope, g in [("All", p), *p.groupby("fold")]:
        for key in ["prior", *models]:
            match = (g[key] == g[target]).astype(int)
            diff = match - (g[ref] == g[target]).astype(int)
            lo, hi = gain(diff, g.group)
            rows.append(
                dict(
                    fold=scope,
                    model=key,
                    reference=ref,
                    n=len(g),
                    plots=g["plot"].nunique(),
                    groups=g.group.nunique(),
                    seen=g.seen.sum(),
                    correct=match.sum(),
                    accuracy=match.mean(),
                    macro_f1=f1_score(
                        g[target],
                        g[key],
                        labels=sorted(g[target].unique()),
                        average="macro",
                        zero_division=0,
                    ),
                    gain_pp=100 * diff.mean(),
                    lo=lo,
                    hi=hi,
                )
            )
    return pd.DataFrame(rows), p


def stress_test(d, models, offsets):
    # Only move the held-out sampling windows. This measures positional
    # sensitivity, not actual survey error or a correction for the site.
    d = d[d.radius == 1].reset_index(drop=True)
    u = pd.read_csv(offsets).query("coverage>=0.8")
    if u.duplicated(["stem", "offset"]).any():
        raise ValueError("Repeated shifted sample")
    good = u.groupby("stem").offset.nunique()
    testable = d.stem.isin(good[good == 4].index)
    trials = {"centre": d}
    for name in ["north", "south", "east", "west"]:
        trials[name] = u[u.offset == name].set_index("stem").reindex(d.stem).reset_index()
    rows = []
    for i, j in subsets(d):
        j = j[testable.iloc[j].to_numpy()]
        if not len(j):
            continue
        for model, cols in models.items():
            reg = ExtraTreesClassifier(
                n_estimators=240, min_samples_leaf=2, max_features=0.65, random_state=295
            )
            reg.fit(d.loc[i, cols], d.loc[i, "species"])
            for name, trial in trials.items():
                labels = reg.predict(trial.loc[j, cols])
                rows.append(
                    dict(
                        site=d.loc[j[0], "site"],
                        model=model,
                        offset=name,
                        n=len(j),
                        correct=(labels == d.loc[j, "species"]).sum(),
                    )
                )
    return pd.DataFrame(rows)


def expedition(gps, out):
    d = pd.read_csv(gps)
    d = d[(d.coverage >= 0.8) & (d.dbh > 0)].copy()
    if d.duplicated(["stem", "radius"]).any():
        raise ValueError("One record per stem and radius required")
    common = d.groupby("stem").radius.nunique()
    d = d[d.stem.isin(common[common == d.radius.nunique()].index)]
    d["plot"] = d["group"] = d["fold"] = d.site
    if d.site.nunique() < 2:
        raise ValueError("Need multiple sites")
    d["genus"] = d.species.str.split().str[0]
    rgb = [k for k in d if k.startswith(("red_", "green_", "blue_"))]
    ms = rgb + [k for k in d if k.startswith(("nir_", "edge_"))] + ["ndvi", "ndre"]
    full = ms + [k for k in d if k.startswith("thermal_")]
    offsets = gps.with_name("offset_pixels.csv")
    if offsets.exists():
        stress_test(d, {"RGB": rgb, "MS": ms, "MS_thermal": full}, offsets).to_csv(
            out / "position_stress.csv", index=False
        )
    scores = []
    pred = []
    for r, a in d.groupby("radius"):
        for label in ["species", "genus"]:
            q, p = classify(a, {"RGB": rgb, "MS": ms, "MS_thermal": full}, "RGB", 2, label)
            scores.append(q.assign(radius=r, target=label))
            if label == "species":
                pred.append(p.assign(radius=r, stem=a.stem.to_numpy()))
    s = pd.concat(scores)
    s.to_csv(out / "drone_scores.csv", index=False)
    pd.concat(pred).to_csv(out / "drone_predictions.csv", index=False)
    print(
        s.query("fold=='All' and target=='species'")[
            ["radius", "model", "n", "seen", "correct", "accuracy", "macro_f1"]
        ]
        .round(3)
        .to_string(index=False)
    )


def context(a):
    # Avoid treating a fine-resolution channel as an individual-tree observation.
    rgb = ["blue", "green", "red"]
    ms = rgb + ["nir", "rededge1", "rededge2", "rededge3", "swir16", "swir22"]
    if not np.isfinite(a[ms]).all().all():
        raise ValueError("Missing satellite values")
    a["NDVI"] = (a.nir - a.red) / np.maximum(a.nir + a.red, 0.001)
    a["NDRE"] = (a.nir - a.rededge1) / np.maximum(a.nir + a.rededge1, 0.001)
    a["NDMI"] = (a.nir - a.swir16) / np.maximum(a.nir + a.swir16, 0.001)
    hot = pd.get_dummies(a.zone, prefix="zone", dtype=float)
    return pd.concat([a, hot], axis=1), list(hot), rgb, ms + ["NDVI", "NDRE", "NDMI"]


def blocks(reference, im):
    # Any shared scene *or* existing geographic group links plots transitively.
    from scipy.sparse.csgraph import connected_components

    a = reference[["plot", "group"]].merge(im[["plot", "scene"]], on="plot", validate="one_to_one")
    if a.isna().any().any():
        raise ValueError("Missing scene or group")
    g = a.group.to_numpy()
    s = a.scene.to_numpy()
    _, a["group"] = connected_components((g[:, None] == g) | (s[:, None] == s), directed=False)
    if a.group.nunique() < 6:
        raise ValueError("At least six independent components required")
    a["fold"] = -1
    for k, (_, j) in enumerate(GroupKFold(6).split(a, groups=a.group)):
        a.loc[j, "fold"] = k
    return a[["plot", "group", "fold"]]


def replay(root, images, out, blocked=False):
    out.mkdir(parents=True, exist_ok=True)
    im = pd.read_csv(images)
    if im["plot"].duplicated().any():
        raise ValueError("Multiple scenes per plot")
    a = pd.read_csv(root / "out/candidate_folds.csv").merge(im, on="plot", validate="many_to_one")
    reference = pd.read_csv(root / "out/plot_folds.csv")
    if blocked:
        fixed = blocks(reference, im)
        a = a.drop(columns=["group", "fold"]).merge(fixed, on="plot", validate="many_to_one")
    vri = pd.read_csv(root / "out/vri_context.csv")
    a = a.merge(vri, on="plot", how="left", validate="many_to_one")
    v = [k for k in a if k.startswith("pct_")]
    a[v] = a[v].fillna(0)
    a, z, rgb, ms = context(a)
    c = ["p95", "cover10", "peaks", "mean", "sd", "peakMean", "peakSD"]
    x = z + c + ["h", "area", "width", "rim", "relief", "core"]
    models = {
        "lidar": x,
        "lidar_RGB": x + rgb,
        "lidar_RGB_NIR": x + rgb + ["nir", "NDVI"],
        "lidar_MS": x + ms,
        "lidar_VRI": x + v,
        "lidar_VRI_MS": x + v + ms,
    }
    scores, pred = classify(a, models, "lidar", 5, "SPECIES")
    scores.to_csv(out / "candidate_scores.csv", index=False)
    pred.to_csv(out / "candidate_predictions.csv", index=False)
    print(
        scores.query("fold=='All'")[
            [
                "model",
                "n",
                "plots",
                "groups",
                "correct",
                "accuracy",
                "macro_f1",
                "gain_pp",
                "lo",
                "hi",
            ]
        ]
        .round(3)
        .to_string(index=False)
    )
    # The plot experiment uses all qualifying inventory stems, without crown assignment.
    p = reference.merge(im, on="plot", validate="one_to_one").query("n>0").reset_index(drop=True)
    t = pd.read_csv(root / "map/list.csv")
    counts = pd.crosstab(t.site, t.SPECIES).reindex(p["plot"])
    if not np.array_equal(counts.sum(1).values, p.n.values):
        raise ValueError("Wrong field list for the plot totals")
    y = counts.div(counts.sum(1), axis=0).to_numpy()
    p, z, rgb, ms = context(p)
    if blocked:
        p = p.drop(columns="group").merge(fixed, on="plot", validate="one_to_one")
    else:
        p["fold"] = -1
        for k, (_, j) in enumerate(GroupKFold(6).split(p, groups=p.group)):
            p.loc[j, "fold"] = k
    x = z + c + ["cover3", "areaMean"]
    rows = p[["plot", "group", "zone", "fold", "n"]].copy()
    for key, cols in [("lidar", x), ("lidar_RGB", x + rgb), ("lidar_MS", x + ms)]:
        yhat = np.zeros_like(y)
        for i, j in subsets(p):
            model = ExtraTreesRegressor(
                n_estimators=320, min_samples_leaf=2, max_features=0.65, random_state=295
            )
            yhat[j] = model.fit(p.loc[i, cols], y[i]).predict(p.loc[j, cols])
        rows[key] = np.abs(yhat - y).sum(1) / 2
    rows.to_csv(out / "composition_folds.csv", index=False)
    results = []
    for key in ["lidar", "lidar_RGB", "lidar_MS"]:
        d = rows.lidar - rows[key]
        lo, hi = gain(d, rows.group)
        results.append(
            dict(
                model=key,
                plots=len(p),
                stems=p.n.sum(),
                groups=p.group.nunique(),
                error_pct=100 * rows[key].mean(),
                gain_pp=100 * d.mean(),
                lo=lo,
                hi=hi,
            )
        )
    pd.DataFrame(results).to_csv(out / "composition.csv", index=False)
    print(pd.DataFrame(results).round(3).to_string(index=False))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("out", type=Path)
    p.add_argument("--gps", type=Path)
    p.add_argument("--replay", type=Path)
    p.add_argument("--satellite", type=Path)
    a = p.parse_args()
    if bool(a.replay) != bool(a.satellite) or not (a.replay or a.gps):
        p.error("Supply --gps or both --replay and --satellite")
    a.out.mkdir(parents=True, exist_ok=True)
    if a.replay:
        replay(a.replay, a.satellite, a.out)
        replay(a.replay, a.satellite, a.out / "scene_holdout", True)
    if a.gps:
        expedition(a.gps, a.out)
