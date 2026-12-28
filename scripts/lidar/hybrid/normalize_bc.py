"""Sensitivity of the BC field comparison to relative illumination and temperature.

Estimate per-band distributions from unlabelled image pixels, never from field
labels. Use one histogram per field crop, including a new site's own pixels.
"""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from sklearn.metrics import f1_score

from compare_bc import classify, subsets

BANDS = ("blue", "green", "red", "edge", "nir", "thermal")
STATS = ("q25", "median", "q75")


def ranks(pixels, values):
    a = np.asarray(pixels)
    if a.dtype != np.uint16 or not a.size:
        raise ValueError("Expected a nonempty uint16 channel")
    hist = np.bincount(a.ravel(), minlength=65536)
    cdf = (np.cumsum(hist) - 0.5 * hist) / a.size
    return np.interp(values, np.arange(65536), cdf)


def transform(d, folder):
    d = d.copy()
    names = [f"{k}_{j}" for k in BANDS for j in STATS]
    for site, subset in d.groupby("site"):
        with rasterio.open(folder / "chips" / f"{site}_field.tif") as f:
            ok = f.read(7) == 65535
            for i, k in enumerate(BANDS):
                band = f.read(i + 1)[ok]
                cols = [k + "_" + stat for stat in STATS]
                d.loc[subset.index, ["rank_" + x for x in cols]] = ranks(
                    band, subset[cols].to_numpy()
                )
    for k in BANDS[:-1]:
        d["spread_" + k] = (d[k + "_q75"] - d[k + "_q25"]) / np.maximum(
            1, d[k + "_q75"] + d[k + "_q25"]
        )
    for size in [3, 5]:
        cols = [k + "_median" for k in BANDS[:size]]
        sums = d[cols].sum(axis=1).clip(lower=1.0)
        for k in BANDS[:size]:
            d[f"share{size}_" + k] = d[k + "_median"] / sums
    rank = ["rank_" + n for n in names]
    models = {
        "RGB": names[:9],
        "MS": names[:15] + ["ndvi", "ndre"],
        "MS_thermal": names[:15] + ["ndvi", "ndre"] + names[15:],
        "rank_RGB": rank[:9],
        "rank_MS": rank[:15],
        "rank_MS_thermal": rank,
        "ratio_RGB": ["spread_" + k for k in BANDS[:3]]
        + ["share3_" + k for k in BANDS[:3]],
        "ratio_MS": ["spread_" + k for k in BANDS[:5]]
        + ["share5_" + k for k in BANDS[:5]]
        + ["ndvi", "ndre"],
    }
    return d, models


def select_settings(train, models):
    """Choose a radius and feature set by inner leave-one-site-out accuracy."""
    trials = []
    for radius, d in train.groupby("radius"):
        scores, _ = classify(d, models, "RGB", 2)
        trials.append(scores[scores.fold == "All"].assign(radius=radius))
    scores = pd.concat(trials).sort_values(
        ["correct", "radius", "model"], ascending=[False, True, True]
    )
    return {
        family: scores[scores.model.isin(options)].iloc[0]
        for family, options in {
            "RGB": ["RGB", "rank_RGB", "ratio_RGB"],
            "MS": ["MS", "MS_thermal", "rank_MS", "rank_MS_thermal", "ratio_MS"],
        }.items()
    }


def nested_validation(a, models, predictions):
    """Reuse predictions fitted on the outer training sites only."""
    if a.fold.nunique() < 3:
        raise ValueError("Nested validation needs at least three sites")
    records = []
    for i, j in subsets(a):
        site = a.iloc[j].fold.iloc[0]
        selected = select_settings(a.iloc[i], models)
        for family, choice in selected.items():
            p = predictions[
                (predictions.fold == site) & (predictions.radius == choice.radius)
            ]
            if set(p.stem) != set(a.iloc[j].stem) or p.stem.duplicated().any():
                raise ValueError("Mismatched outer predictions")
            records.append(
                p[["fold", "stem", "species", "seen", "radius"]].assign(
                    family=family,
                    setting=choice.model,
                    inner_correct=int(choice.correct),
                    inner_n=int(choice.n),
                    predicted=p[choice.model],
                )
            )
    p = pd.concat(records, ignore_index=True)
    scores = []
    for fold, d in [("All", p), *p.groupby("fold")]:
        for name, q in d.groupby("family", sort=False):
            matched = q.species == q.predicted
            scores.append(
                {
                    "fold": fold,
                    "model": name,
                    "n": len(q),
                    "correct": matched.sum(),
                    "accuracy": matched.mean(),
                    "macro_f1": f1_score(
                        q.species,
                        q.predicted,
                        labels=sorted(q.species.unique()),
                        average="macro",
                        zero_division=0,
                    ),
                }
            )
    return pd.DataFrame(scores), p


def run(root, results):
    a = pd.read_csv(results / "gps_pixels.csv")
    a = a[(a.coverage >= 0.8) & (a.dbh > 0)].copy()
    if a.duplicated(["stem", "radius"]).any():
        raise ValueError("Duplicate samples")
    common = a.groupby("stem").radius.nunique()
    a = a[a.stem.isin(common[common == a.radius.nunique()].index)].copy()
    a["plot"] = a["group"] = a["fold"] = a.site
    a, models = transform(a, root)
    scores = []
    predictions = []
    for radius, d in a.groupby("radius"):
        s, p = classify(d, models, "RGB", 2)
        predictions.append(p.assign(radius=radius, stem=d.stem.to_numpy()))
        scores.append(s.assign(radius=radius))
    s = pd.concat(scores)
    ref = pd.read_csv(results / "drone_scores.csv")
    ref = ref[ref.target == "species"]
    keys = ["fold", "model", "radius"]
    check = s.merge(ref, on=keys, validate="one_to_one")
    if (
        len(check) != len(ref)
        or not check.n_x.equals(check.n_y)
        or not check.correct_x.equals(check.correct_y)
    ):
        raise ValueError(
            "The reference experiment has changed. Regenerate the scores first."
        )
    s.to_csv(results / "normalization.csv", index=False)
    print(
        s.query("fold=='All'").pivot(index="model", columns="radius", values="correct")
    )
    predictions = pd.concat(predictions, ignore_index=True)
    predictions.to_csv(results / "normalized_predictions.csv", index=False)
    if a.fold.nunique() >= 3:
        summary, chosen = nested_validation(a, models, predictions)
        summary.to_csv(results / "nested_scores.csv", index=False)
        chosen.to_csv(results / "nested_predictions.csv", index=False)
        print(summary.to_string(index=False))
    else:
        for name in ("nested_scores.csv", "nested_predictions.csv"):
            (results / name).unlink(missing_ok=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("results", type=Path)
    args = parser.parse_args()
    run(args.root, args.results)
