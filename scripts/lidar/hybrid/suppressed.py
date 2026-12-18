"""Geographically held-out checks for suppressed live stems above 10 m."""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
from calibrate import aba, itc
from sklearn.ensemble import ExtraTreesRegressor
from sklearn.linear_model import PoissonRegressor
from sklearn.preprocessing import StandardScaler


def compare_suppression(plots, out):
    # Predictions for the new regions must exclude the complete geographic
    # component. Benchmark against a zero count since many plots have no target.
    if not plots["plot"].is_unique or plots.suppressed.lt(0).any() or plots.ha.le(0).any():
        raise ValueError("Expected distinct plots, positive hectares and nonnegative stems/ha")
    new = plots.loc[plots.newRegion].copy()
    if new.empty or set(plots[plots.pilot].group) & set(new.group):
        raise ValueError("Test groups must be outside the pilot")
    new["zero"] = 0.0
    new["hybrid"] = new.Forest_suppressed
    for group, b in new.groupby("group"):
        a = plots[plots.group != group]
        y = a.suppressed
        new.loc[b.index, "median"] = y.median()
        for name, cols in [("canopy", aba), ("structure", aba + itc)]:
            scale = StandardScaler()
            x = scale.fit_transform(a[cols])
            z = scale.transform(b[cols])
            new.loc[b.index, name + "_poisson"] = (
                PoissonRegressor(alpha=0.8).fit(x, y, sample_weight=a.ha).predict(z)
            )
            forest = ExtraTreesRegressor(
                n_estimators=80, max_features=0.8, min_samples_leaf=4, random_state=57
            )
            # Log fitting dampens high densities. Check the bias on positive plots.
            forest.fit(x, np.log1p(y))
            new.loc[b.index, name + "_log"] = np.expm1(forest.predict(z))
            forest.fit(x, y)
            new.loc[b.index, name + "_mean"] = forest.predict(z)
    cols = ["zero", "median", "hybrid"] + [
        f"{k}_{s}" for k in ["canopy", "structure"] for s in ["mean", "log", "poisson"]
    ]
    rows = []
    for k in cols:
        e = new[k] - new.suppressed
        positive = new.suppressed > 0
        rows.append(
            dict(
                method=k,
                n=len(e),
                positive=int(positive.sum()),
                mae=abs(e).mean(),
                bias=e.mean(),
                positive_mae=abs(e[positive]).mean(),
                zero_mae=abs(e[~positive]).mean(),
                rmse=np.sqrt(np.mean(e * e)),
            )
        )
    out.mkdir(exist_ok=True, parents=True)
    new[["plot", "group", "zone", "suppressed", *cols]].to_csv(
        out / "suppression_folds.csv", index=False
    )
    result = pd.DataFrame(rows)
    result.to_csv(out / "suppression_scores.csv", index=False)
    print(result.round(2).to_string(index=False))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folds", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    compare_suppression(pd.read_csv(args.folds), args.out)
