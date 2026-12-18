"""Spatial holdout of inventory transfer against field-derived mass estimates.

Use the same replay folder as property_assets.py. Dimensions and species come
from the donor list. Reference and predictions share allometry, so this check
cannot validate dry mass or carbon fraction. Outputs are aggregates only.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from calibrate import score, weights

CURVES = (
    Path(__file__).resolve().parents[3]
    / "src/pages/dev-lidar/inventory/property/treeMass.json"
)


def check(folder):
    plots = pd.read_csv(folder / "map/donors.csv")
    stems = pd.read_csv(folder / "map/list.csv")
    if (
        plots.group.isna().any()
        or plots.group.nunique() < 2
        or not plots.site.is_unique
        or not (plots.ha > 0).all()
        or not stems.site.isin(plots.site).all()
        or not (stems.sph == 1).all()
        or not (stems.HEIGHT > 10).all()
        or not (stems.DBH > 0).all()
    ):
        raise ValueError("Check plot IDs, groups, area, stem weights and units")
    coefficients = json.loads(CURVES.read_text())
    stems["kg"] = np.nan
    for sp, values in coefficients.items():
        take = stems.SPECIES.eq(sp)
        x = np.c_[np.ones(take.sum()), np.log(stems.loc[take, ["DBH", "HEIGHT"]])]
        p = np.array(values)
        stems.loc[take, "kg"] = np.maximum(0, np.exp(x @ p[:, :3].T) + p[:, 3]).sum(1)
    print(
        "Plots",
        len(plots),
        "groups",
        plots.group.nunique(),
        "stems",
        len(stems),
        "omitted",
        stems.loc[stems.kg.isna(), "SPECIES"].value_counts().to_dict(),
    )
    plots["stock"] = plots.site.map(stems.groupby("site").kg.sum()).fillna(0) / (
        1000 * plots.ha
    )
    methods = ["WeightedABA", "Forest"]
    for group in plots.group.unique():
        train = plots[plots.group != group]
        test = plots[plots.group == group]
        for method in methods:
            plots.loc[test.index, method] = (
                weights(train, test, method) @ train.stock.values
            )
    for scope, sample in [
        ("All", plots),
        ("Outside pilot regions", plots[plots.newRegion]),
    ]:
        if sample.empty:
            continue
        for name in methods:
            print(
                scope, score(name, "aboveground dry t/ha", sample[name], sample.stock)
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("replay", type=Path)
    check(parser.parse_args().replay)
