"""Within-plot density and 30 ha sensitivity. No crown-level volume assignments."""

import numpy as np

from common import area, col, folds, ids, plots, read, save, score, sheet, slope, x, y

p = np.load("inputs/peaks.npz")
ha = read("Gaffney-hectares")
std = col(read("units"), "predictor")
b = np.load("inputs/block-peaks.npz")


def fromtops(m):
    H = b[m]
    count = np.array(
        [
            sum(
                (H[:, 0] >= int(t["easting_sw"]) - 1123900)
                & (H[:, 0] < int(t["easting_sw"]) - 1123800)
                & (H[:, 1] >= int(t["northing_sw"]) - 1148400)
                & (H[:, 1] < int(t["northing_sw"]) - 1148300)
            )
            for t in ha
        ]
    )
    assert count.sum() == len(H)
    return count


methods = {"canopy": (x, std)}
for name in b.files:
    methods[name] = (
        np.array([len(p[k + "_" + name]) for k in ids]) / area,
        fromtops(name),
    )
assert np.allclose(methods["col05"][0], col(plots, "npeak"))
assert np.array_equal(methods["col05"][1], col(ha, "candidate_tops"))
results = []
details = []
project = []
for fold, groups in folds.items():
    preds = {}
    for name, (v, q) in methods.items():
        preds[name] = (
            np.array([slope(groups != s, x=v) * v[j] for j, s in enumerate(groups)]),
            slope(np.ones(len(ids), bool), x=v) * q,
            np.array([slope(groups != s, x=v) * q.sum() for s in sorted(set(groups))]),
        )
    for frac in [0.25, 0.5, 0.75]:
        preds["raw-share-" + str(frac)] = tuple(
            (1 - frac) * a + frac * b
            for a, b in zip(preds["canopy"], preds["wb05_raw"])
        )
    for name, (est, total, omit) in preds.items():
        dif = area * (est - y)
        ref = area * (preds["canopy"][0] - y)
        results.append(
            dict(
                fold=fold,
                name=name,
                **score(est),
                better_plots=sum(abs(dif) < abs(ref) - 1e-8),
                better_groups=sum(
                    sum(abs(dif[groups == g])) < sum(abs(ref[groups == g])) - 1e-8
                    for g in set(groups)
                ),
                block=total.sum(),
                lo=min(omit),
                hi=max(omit),
            )
        )
        if fold == "sheet":
            project.extend(
                {"cell": t["cell"], "method": name, "m3": v} for t, v in zip(ha, total)
            )
        details.extend(
            {
                "fold": fold,
                "model": name,
                "site": k,
                "group": groups[i],
                "truth_m3ha": y[i],
                "pred_m3ha": est[i],
                "error_m3": dif[i],
                "gain_m3": abs(ref[i]) - abs(dif[i]),
            }
            for i, k in enumerate(ids)
        )
save("counts", results)
save("counts-holdouts", details)
save("blocks", project)
# 6^6 equally likely sheet bootstrap draws, using the already held-out paired losses.
from itertools import product

samples = np.array(list(product(range(6), repeat=6)))
unc = []
for name in preds:
    d = np.array(
        [
            [
                sum(
                    t["gain_m3"]
                    for t in details
                    if t["fold"] == "sheet" and t["group"] == s and t["model"] == name
                ),
                sum((area * y)[sheet == s]),
            ]
            for s in sorted(set(sheet))
        ]
    )
    a = d[samples].sum(axis=1)
    val = 100 * a[:, 0] / a[:, 1]
    unc.append(
        {
            "name": name,
            "p025": np.percentile(val, 2.5),
            "p975": np.percentile(val, 97.5),
            "fraction_better": np.mean(val > 1e-9),
        }
    )
save("fold-sensitivity", unc)
