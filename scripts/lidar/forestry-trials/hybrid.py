"""Observed neighbouring plots plus an angular sector resampling sensitivity check."""

import numpy as np

from common import (
    area,
    col,
    f,
    folds,
    ids,
    plots,
    read,
    save,
    score,
    sheet,
    slope,
    x,
    y,
)


def donor():
    idx = np.arange(len(ids))
    locations = {a["site"]: a for a in read("BC-plots")}
    pt = np.array(
        [[locations[i][k] for k in ("utm10_e", "utm10_n")] for i in ids], float
    )
    distances = np.linalg.norm(pt[:, None] - pt[None], axis=-1)
    rows = []
    for i, key in enumerate(ids):
        mask = (sheet == sheet[i]) & (idx != i)
        if not mask.any():
            continue
        j = idx[mask][distances[i, mask].argmin()]
        b = slope(sheet != sheet[i])
        v = x[i] * b
        other = x[i] * y[j] / x[j]
        rows.append(
            {
                "plot": key,
                "sheet": sheet[i],
                "donor": ids[j],
                "distance": distances[i, j],
                "observed": y[i],
                "ha": area[i],
                "canopy": v,
                "neighbour": y[j],
                "ratio": other,
                "half": (v + other) / 2,
                "quarter": 0.75 * v + 0.25 * other,
            }
        )
    save("nearby", rows)
    stats = []
    for k in ["canopy", "neighbour", "ratio", "half", "quarter"]:
        s = score(col(rows, k), col(rows, "observed"), col(rows, "ha"))
        print(k, round(s["wape"], 2), round(s["bias"], 2))
        stats.append(dict(method=k, **s))
    save("nearby-summary", stats)


def sectors():
    # Each plot gets an independent random start. Exact expectation is the full uncut list.
    weights = []
    phi = []
    for k in ids:
        stems = [t for t in f if t["site"] == k and float(t["volume"]) > 0]
        weights.append(col(stems, "volume"))
        phi.append(np.arctan2(col(stems, "y"), col(stems, "x")) / (2 * np.pi))
    totals = np.array([w.sum() for w in weights])
    assert np.max(abs(totals - area * col(plots, "standing_vol"))) < 1e-5
    len(ids)
    ref = totals / area

    def ab(i, use):
        return slope(use, y=ref) * x[i]

    c = np.array([ab(i, sheet != s) for i, s in enumerate(sheet)]) * area
    var = []
    proportional = []
    for i, s in enumerate(sheet):
        tr = sheet != s
        errs = [ab(j, tr & (sheet != sheet[j])) - ref[j] for j in np.where(tr)[0]]
        var.append(np.mean(np.square(errs)) * area[i] ** 2)
        proportional.append(
            slope(tr, y=np.array([w @ w for w in weights]) / area) * x[i] * area[i]
        )
    var = np.array(var)
    proportional = np.array(proportional)
    rng = np.random.default_rng(25)
    reps = 5000
    rows = []
    for frac in [0.25, 0.50, 0.75]:
        d = []
        dd = []
        for j, w in enumerate(weights):
            spin = (phi[j][None] - rng.random((reps, 1))) % 1
            d.append((spin < frac) @ w / frac)
            dd.append(((spin * 2) % 1 < frac) @ w / frac)
        for layout, observations in [
            ("one_sector", np.array(d).T),
            ("opposed", np.array(dd).T),
        ]:
            pred_var = proportional * (1 - frac) / frac
            direct = var / (var + pred_var)
            # Learn relative sampling variance from only other sheets with known mapped stem positions.
            sq = np.mean((observations - totals) ** 2, axis=0)
            relative = np.array(
                [sq[sheet != s].sum() / pred_var[sheet != s].sum() for s in sheet]
            )
            empirical = var / (var + relative * pred_var)
            base = np.broadcast_to(c, observations.shape)
            for name, z in [
                ("canopy", base),
                ("sample", observations),
                ("half", (observations + c) / 2),
                ("prior", direct * observations + (1 - direct) * c),
                ("sector_weight", empirical * observations + (1 - empirical) * c),
            ]:
                gap = z - totals
                err = abs(gap).sum(axis=1) * 100 / totals.sum()
                rows.append(
                    {
                        "fraction": frac,
                        "layout": layout,
                        "method": name,
                        "runs": reps,
                        "mean_abs": err.mean(),
                        "p10": np.percentile(err, 10),
                        "p90": np.percentile(err, 90),
                        "net": gap.sum(axis=1).mean() * 100 / totals.sum(),
                        "fraction_better": np.mean(
                            err < abs(c - totals).sum() * 100 / totals.sum() - 1e-8
                        ),
                    }
                )
            print(layout, frac, [round(t["mean_abs"], 2) for t in rows[-5:]])
    save("sectors", rows)


def structure():
    h = np.load("inputs/peaks.npz")
    targets = {
        k: col(plots, v)
        for k, v in [
            ("P95 x cover", "p95c"),
            ("mean canopy", "mean"),
            ("peak density", "npeak"),
        ]
    }
    for m in ["grid", "sam", "col25", "wb05_raw"]:
        peaks = [h[k + "_" + m][:, 2] for k in ids]
        for power in (1, 2, 3):
            targets[m + " H" + str(power)] = (
                np.array([sum(z**power) for z in peaks]) / area
            )
        targets[m + " P90"] = np.array([np.percentile(z, 90) for z in peaks])
    rows = []
    for fold, groups in folds.items():
        for k, feat in targets.items():
            v = np.array(
                [slope(groups != s, x=feat) * feat[j] for j, s in enumerate(groups)]
            )
            rows.append(dict(fold=fold, method=k, **score(v)))
        # Paired ablation, choose best predictor in training folds only.
        vals = []
        votes = []
        for j, s in enumerate(groups):
            tr = groups != s

            def error(feat, tr=tr, groups=groups):
                return sum(
                    area[i]
                    * abs(y[i] - slope(tr & (groups != groups[i]), x=feat) * feat[i])
                    for i in np.where(tr)[0]
                )

            k = min(targets, key=lambda k: error(targets[k]))
            vals.append(slope(tr, x=targets[k]) * targets[k][j])
            votes.append(k)
        rows.append(dict(fold=fold, method="nested selection", **score(np.array(vals))))
        print(
            fold,
            sorted(
                [(round(t["wape"], 1), t["method"]) for t in rows if t["fold"] == fold]
            )[:3],
            round(rows[-1]["wape"], 1),
            set(votes),
        )
    save("structure", rows)


if __name__ == "__main__":
    donor()
    sectors()
    structure()
