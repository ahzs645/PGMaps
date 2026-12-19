"""Held-out DBH, utilization, and expected gross volume for paired intact stems."""

import csv
import io
import os
import subprocess
from pathlib import Path

import numpy as np
from sklearn.ensemble import ExtraTreesRegressor

from common import col, ids, read, save, strcol


def run():
    rows = read("diameter-detail")
    pairs = {t["site"] + "-" + t["number"]: t for t in read("paired")}
    assert len(rows) == 512
    a = [pairs[t["id"]] for t in rows]
    g = col(rows, "ref")
    d = col(rows, "dbh")
    col(rows, "lidar")
    assert np.array_equal(d, col(a, "dbh"))
    assert np.array_equal(g, np.where(d >= 17.5, col(a, "gross"), 0))
    z = col(rows, "zone_curve")
    keys = [
        "H",
        "diam",
        "r90",
        "count",
        "rho",
        "height_mean",
        "height_sd",
        "f_low",
        "f_high",
        "first",
        "single",
    ]
    lidar = np.column_stack([col(a, j) for j in keys] + [z])
    opt = {
        (t["site"], t["month"]): t
        for t in read("s2", "result")
        if t["dx"] == t["dy"] == "0"
    }
    season = np.array(
        [
            [
                float(opt[r["site"], month][n])
                for month in ("06", "08", "09")
                for n in ("NDRE", "NDVI", "NDMI")
            ]
            for r in a
        ]
    )
    sp = strcol(a, "species")
    predictors = {"shape": lidar, "shape_sat": np.column_stack([lidar, season])}
    sheets = strcol(a, "sheet")
    est = []
    overall = []
    stems = []
    distrib = []
    for fold, groups in [
        ("sheet", sheets),
        ("region", np.array([s[:4] for s in sheets])),
    ]:
        outputs = {"BEC": z, "BC": col(rows, "bc")}
        gross = {"BEC expectations": col(rows, "expected")}
        probabilities = {
            "BEC": np.column_stack([col(rows, "p_merch"), col(rows, "p_large")])
        }
        for name, X in predictors.items():
            pred = np.zeros((len(d), 4))
            for k in sorted(set(groups)):
                tr = groups != k
                te = ~tr
                assert not set(strcol(a, "site")[te]) & set(strcol(a, "site")[tr])
                model = ExtraTreesRegressor(
                    n_estimators=128,
                    min_samples_leaf=5,
                    max_features=0.75,
                    n_jobs=1,
                    random_state=17,
                )
                # A common scaled four-component response gives merchantability a role in splitting.
                target = np.column_stack(
                    [d / 10, g * 3, (d >= 17.5).astype(float), (d >= 30).astype(float)]
                )
                pred[te] = model.fit(X[tr], target[tr]).predict(X[te])
            outputs[name] = pred[:, 0] * 10
            outputs[name + "_blend"] = (outputs[name] + z) / 2
            gross[name + " expectations"] = pred[:, 1] / 3
            probabilities[name] = pred[:, 2:4]
        for k, v in probabilities.items():
            for j, cut in enumerate([17.5, 30]):
                true = d >= cut
                sc = v[:, j]
                top = np.argsort(-sc, kind="stable")[:52]
                distrib.append(
                    {
                        "fold": fold,
                        "method": k,
                        "cut": cut,
                        "observed": true.sum(),
                        "expected": sc.sum(),
                        "brier": np.mean((true - sc) ** 2),
                        "in_top_52": true[top].sum(),
                        "predicted_dbh_count": sum(outputs[k] >= cut),
                    }
                )
        # Hold the measured species and field-list height fixed to isolate the hard DBH cutoff.
        inp = Path("result") / ("taper-" + fold + ".csv")
        with inp.open("w") as fp:
            w = csv.writer(fp)
            w.writerow(["id", "zone", "code", "dbh", "height"])
            for key, p in outputs.items():
                for i, r in enumerate(a):
                    w.writerow(
                        [key + "_" + str(i), r["zone"], sp[i], p[i], r["height"]]
                    )
        s = subprocess.run(
            [os.environ["EXE"], "KBEC", inp, "3", "10", "17.5"],
            capture_output=True,
            text=True,
            check=True,
        )
        vals = {
            r["id"]: float(r["eligible_m3"])
            for r in csv.DictReader(io.StringIO(s.stdout))
        }
        for name, p in outputs.items():
            gross[name] = np.array([vals[name + "_" + str(i)] for i in range(len(d))])
            for sub, m in [
                ("all", d > 0),
                ("large", d >= 30),
                ("merchant", d >= 17.5),
                ("close", col(a, "offset") <= 1),
            ]:
                est.append(
                    {
                        "method": name,
                        "fold": fold,
                        "subset": sub,
                        "n": sum(m),
                        "mae": abs(d[m] - p[m]).mean(),
                        "bias": (p[m] - d[m]).mean(),
                        "tp": sum((d[m] >= 17.5) & (p[m] >= 17.5)),
                        "fp": sum((d[m] < 17.5) & (p[m] >= 17.5)),
                    }
                )
        assert np.allclose(gross["BEC"], col(rows, "gross_zone_curve"))
        for name, v in gross.items():
            err = v - g
            gap = [err[strcol(a, "site") == k].sum() for k in ids]
            overall.append(
                {
                    "method": name,
                    "fold": fold,
                    "ref": sum(g),
                    "gross": sum(v),
                    "wape": 100 * sum(abs(err)) / sum(g),
                    "plot_wape": 100 * sum(abs(np.array(gap))) / sum(g),
                    "bias": 100 * sum(err) / sum(g),
                    "large_bias": 100 * sum(err[d >= 30]) / sum(g[d >= 30]),
                }
            )
        stems.extend(
            dict(
                id=t["id"],
                fold=fold,
                observed=d[i],
                gross=g[i],
                **{k: v[i] for k, v in outputs.items()},
                **{"vol_" + k: v[i] for k, v in gross.items()},
            )
            for i, t in enumerate(rows)
        )
    save("diameters", est)
    save("gross", overall)
    save("classes", distrib)
    save("paired-estimates", stems)
    for t in est:
        if t["subset"] == "all":
            print(t["method"], t["fold"], round(t["mae"], 2), round(t["bias"], 2))


if __name__ == "__main__":
    run()
