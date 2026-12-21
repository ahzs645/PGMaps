"""Spatial holdout of inventory transfer against field-derived mass estimates.

Use the expanded BC replay folder. With --dots, detect peaks in the original
plot rasters and refit diameter in each fold. Reference and predictions share
allometry, so this cannot validate dry mass or the carbon fraction.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from calibrate import detect, features, local, score, weights
from inventory import expanded_calibration

CURVES = (
    Path(__file__).resolve().parents[3]
    / "src/pages/dev-lidar/inventory/property/treeMass.json"
)


def kg(curve, d, h):
    coefs = np.array(curve)
    x = np.c_[np.ones(len(d)), np.log(d), np.log(h)]
    return np.maximum(0, np.exp(x @ coefs[:, :3].T) + coefs[:, 3]).sum(axis=1)


def candidates(folder, plots):
    # The replay numbers donor rows in order of accepted plots. Check every
    # descriptor before using that order to associate crowns with a plot.
    dots = []
    for q in pd.read_csv(folder / "pool.csv").itertuples():
        path = folder / "surfaces" / f"{q.site}.dem.npz"
        if not path.exists():
            continue
        with np.load(path) as a, np.load(path.with_name(f"{q.site}.dsm.npz")) as b:
            if (
                a["zone"] != b["zone"]
                or max(abs(a["x"] - b["x"]), abs(a["y"] - b["y"])) > 0.01
            ):
                raise ValueError("Mismatched ground and surface grids")
            h = b["a"] - a["a"]
            x, y = float(a["x"]), float(a["y"])
        h[(h < -1) | (h > 80)] = np.nan
        h = np.maximum(h, 0)
        i, j = np.indices(h.shape)
        inside = h[np.hypot(x + j, y - i) <= q.rad]
        if np.isfinite(inside).mean() < 0.95:
            continue
        peaks, _ = detect(h, x, y)
        peaks = peaks[np.hypot(peaks.x, peaks.y) <= q.rad]
        if len(dots) >= len(plots):
            raise ValueError("Unexpected extra plot in replay")
        p = plots.iloc[len(dots)]
        if (
            len(peaks) != p.candidates
            or not np.isclose(p.ha, q.ha)
            or q.group != p.group
            or any(
                not np.isclose(p[k], v)
                for k, v in features(inside, peaks, q.ha).items()
            )
        ):
            raise ValueError("Recomputed crown descriptors disagree with donor plot")
        dots.append(peaks)
    if len(dots) != len(plots):
        raise ValueError("Incomplete plot surfaces")
    return dots


def mapped(curves, fit, peaks, mix):
    if not len(peaks):
        return 0.0  # Empty sum for the plot-level detection benchmark.
    if mix.sum() <= 0:
        raise ValueError("No supported species for detected crowns")
    d = local(fit, peaks)
    return sum(
        share * kg(curve, d, peaks.h).sum()
        for curve, share in zip(curves.values(), mix / mix.sum(), strict=True)
        if share
    )


def check(folder, with_dots=False):
    plots, stems, links = expanded_calibration(folder)
    if (
        plots.group.isna().any()
        or plots.group.nunique() < 2
        or not (links["plot"].map(plots.set_index("site").group) == links.group).all()
        or not (stems.sph == 1).all()
        or not (stems.HEIGHT > 10).all()
        or not (stems.DBH > 0).all()
    ):
        raise ValueError("Check plot groups, stem weights and units")
    curves = json.loads(CURVES.read_text())
    stems["kg"] = np.nan
    for sp, curve in curves.items():
        take = stems.SPECIES.eq(sp)
        stems.loc[take, "kg"] = kg(
            curve, stems.loc[take, "DBH"], stems.loc[take, "HEIGHT"]
        )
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
    plots["ref"] = plots.site.map(stems.groupby("site").kg.sum()).fillna(0) / (
        1000 * plots.ha
    )
    baselines = ["Area only"]
    if with_dots:
        baselines.append("Dots")
        dots = candidates(folder, plots)
        print(
            "Peaks", sum(map(len, dots)), "empty plots", sum(not len(p) for p in dots)
        )
        sph = (
            pd.crosstab(stems.site, stems.SPECIES)
            .reindex(index=plots.site, columns=list(curves), fill_value=0)
            .to_numpy()
            / plots.ha.to_numpy()[:, None]
        )
    for group in plots.group.unique():
        train, test = plots[plots.group != group], plots[plots.group == group]
        w = weights(train, test, "Forest")
        plots.loc[test.index, "Hybrid"] = w @ train.ref.values
        plots.loc[test.index, "Area only"] = (
            weights(train, test, "WeightedABA") @ train.ref.values
        )
        if with_dots:
            fit = links[links.group != group]
            for i, mix in zip(test.index, w @ sph[train.index], strict=True):
                plots.loc[i, "Dots"] = mapped(curves, fit, dots[i], mix) / (
                    1000 * plots.at[i, "ha"]
                )
    stats, intervals = [], []
    for scope, sample in [
        ("All", plots),
        ("Outside pilot regions", plots[plots.newRegion]),
    ]:
        if sample.empty:
            continue
        for k in [*baselines, "Hybrid"]:
            stats.append(
                dict(
                    scope=scope,
                    groups=sample.group.nunique(),
                    estimated_mean=sample[k].mean(),
                    **score(k, "dry tonnes per hectare", sample[k], sample.ref),
                )
            )
        # Keep whole groups together when resampling paired plot errors.
        for k in baselines:
            rng = np.random.default_rng(47)
            diff = abs(sample[k] - sample.ref) - abs(sample.Hybrid - sample.ref)
            grouped = diff.groupby(sample.group).agg(["size", "sum"])
            draw = rng.integers(len(grouped), size=(10000, len(grouped)))
            change = grouped["sum"].values[draw].sum(axis=1) / grouped["size"].values[
                draw
            ].sum(axis=1)
            lo, hi = np.quantile(change, [0.025, 0.975])
            intervals.append(
                {
                    "scope": scope,
                    "baseline": k,
                    "plot_wins": int((diff > 0).sum()),
                    "n": len(sample),
                    "mae_reduction": diff.mean(),
                    "low95": lo,
                    "high95": hi,
                }
            )
    return {
        "plot-validation": pd.DataFrame(stats),
        "paired-check": pd.DataFrame(intervals),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("replay", type=Path)
    parser.add_argument(
        "--dots", action="store_true", help="Also replay the LiDAR surfaces"
    )
    parser.add_argument("--output", type=Path, help="Write aggregate results as CSVs")
    args = parser.parse_args()
    for name, df in check(args.replay, args.dots).items():
        if args.output:
            args.output.mkdir(exist_ok=True, parents=True)
            df.to_csv(args.output / (name + ".csv"), index=False)
        print(df.round(3).to_string(index=False))
