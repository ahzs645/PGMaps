"""Screen only. The old field comments can support a binary comparison, never HC-NCD truth."""

from collections import Counter
from pathlib import Path
from time import perf_counter
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree
from sklearn.ensemble import ExtraTreesClassifier

from prepare import lines, manifest, t

OUT = Path("review")
METHODS = ["rule", "shape", "trees"]
INPUTS = [
    "logha",
    "slope",
    "deep",
    "shallow",
    "run",
    "relief3",
    "relief5",
    "valley",
    "asymmetry",
]
# Frozen after reading survey comments and before scoring. Exclude adjacent reaches,
# transitions and width-only mentions. Two mixed comments explicitly classify the site S6.
OMIT = {20093, 42381, 27279, 42790}
SITE_S6 = {40879, 26301}


def label(r):
    site = r["STREAM_SAMPLE_SITE_ID"]
    if site in OMIT:
        return None
    if site in SITE_S6:
        return 0
    codes = set(r["codes"])
    assert len(codes) == 1 and "HC-NCD" not in codes, codes
    return int(
        codes.pop() in ("NCD", "NON CLASSIFIED DRAINAGE", "NON-CLASSIFIED DRAINAGE")
    )


def metrics(y, p):
    good = p.notna()
    y, p = y[good].astype(int), p[good].astype(int)
    tp = int(((y == 1) & (p == 1)).sum())
    tn = int(((y == 0) & (p == 0)).sum())
    a, b = int(y.sum()), int((y == 0).sum())
    return {
        "matched": len(good),
        "scored": len(y),
        "tp": tp,
        "fn": a - tp,
        "tn": tn,
        "fp": b - tn,
        "accuracy": (tp + tn) / len(y) if len(y) else None,
        "balanced": (tp / a + tn / b) / 2 if a and b else None,
    }


def features(df):
    df["logha"] = np.log1p(df.cells / 10000)
    df["enough"] = df.valid.ge(8)
    return df


def rule(df):
    return df.deep.lt(0.5).astype(float).where(df.enough)


def shape(df):
    # Alternative: sustained banks close to the channel and surrounding concavity.
    channel = (df.shallow.ge(0.4) & df.run.ge(4) & df.valley.ge(0.15)) | df.deep.ge(
        0.75
    )
    return (~channel).astype(float).where(df.enough)


def grouped(train, test):
    # Withhold the source operating area, related watershed branches and nearby stations.
    start = perf_counter()
    results = pd.Series(np.nan, index=test.index)
    folds = []
    for area, part in test.groupby("site"):
        region = train[train.site == area]
        blocked = set(region.branch) - {""}
        nearby = cKDTree(part[["x", "y"]]).query(train[["x", "y"]])[0] <= 5000
        fold = train[(train.site != area) & (~train.branch.isin(blocked)) & (~nearby)]
        part = part[part.enough]
        folds.append(
            {
                "site": int(area),
                "train": len(fold),
                "positive": int(fold.target.sum()),
                "test": len(part),
            }
        )
        if fold.target.nunique() < 2 or not len(part):
            continue
        clf = ExtraTreesClassifier(
            n_estimators=200,
            min_samples_leaf=3,
            class_weight="balanced",
            random_state=47,
            n_jobs=1,
        )
        clf.fit(fold[INPUTS], fold.target)
        results.loc[part.index] = clf.predict_proba(part[INPUTS])[:, 1]
    return results, folds, perf_counter() - start


def test_methods(df, train):
    times = {}
    for name, func in [("rule", rule), ("shape", shape)]:
        start = perf_counter()
        for _ in range(50):
            s = func(df)
        times[name] = (perf_counter() - start) / 50
        df[name] = s
    scores, folds, times["trees"] = grouped(train, df)
    df["vote"] = scores.round(5)
    df["trees"] = (scores >= 0.5).astype(float).where(scores.notna())
    return times, folds


def bench(df):
    return {name: metrics(df.target, df[name]) for name in METHODS}


def network(core):
    obs = []
    for i in manifest:
        prep = t.read(Path(f"prep/{i}.json"))
        for r in prep["observations"]:
            if (
                r["in_pair"]
                and r["kind"] == "fiss"
                and r.get("VISIBLE_CHANNEL_IND") in ("Yes", "No")
            ):
                obs.append(
                    {
                        "site": i,
                        "k": r["k"],
                        "survey": r["STREAM_SAMPLE_SITE_ID"],
                        "distance": r["distance"],
                        "target": int(r["VISIBLE_CHANNEL_IND"] == "No"),
                    }
                )
    vis = pd.DataFrame(obs).merge(
        core[["site", "k", *METHODS]],
        on=["site", "k"],
        how="left",
        validate="many_to_one",
    )
    vis.to_csv(OUT / "visibility.csv", index=False)
    return {str(d): bench(vis[vis.distance <= d]) for d in (10, 20, 50)} | {
        "20_no621": bench(vis[(vis.distance <= 20) & (vis.site != 621)])
    }


def recommend(df):
    hits = df.fish_m >= 0
    impediment = df.obstacle_m >= 0
    df["link"] = np.select(
        [
            hits & impediment & (df.obstacle_m < df.fish_m),
            hits,
            impediment,
            df.fwa_m >= 0,
        ],
        [
            "barrier_before_fish",
            "check_fish_access",
            "obstacle_only",
            "mapped_line_only",
        ],
        default="unknown",
    )
    for name in METHODS:
        df[name + "_review"] = np.select(
            [df[name].isna(), df[name] == 0, df.link == "barrier_before_fish", hits],
            ["insufficient", "stream_like", "check_hc_ncd", "check_hc_or_fsz"],
            default="check_ncd_link_unknown",
        )


def save_map(df):
    cols = [
        "site",
        "k",
        "segment_m",
        "snap_m",
        "cells",
        "edge",
        "valid",
        "trace_m",
        "deep",
        "shallow",
        "run",
        "fish_m",
        "obstacle_m",
        "fwa_m",
        "followed_m",
        "link",
        "vote",
        *[name + "_review" for name in METHODS],
    ]
    features = []
    summary = []
    for i, part in df.groupby("site"):
        fs = lines(i)
        assert list(part.k) == list(range(len(fs)))
        for f, props in zip(
            fs,
            part[cols]
            .astype(object)
            .where(part[cols].notna(), None)
            .to_dict("records"),
            strict=True,
        ):
            features.append(
                {"type": "Feature", "geometry": f["geometry"], "properties": props}
            )
        summary.append(
            {
                "site": i,
                "segments": len(part),
                "edge": int(part.edge.sum()),
                "under_8": int((~part.enough).sum()),
                **{
                    f"{m}_{k}": int(n)
                    for m in METHODS
                    for k, n in Counter(part[m + "_review"]).items()
                },
            }
        )
    assert len(features) == 6226
    pd.DataFrame(summary).fillna(0).astype(int).to_csv(OUT / "by-site.csv", index=False)
    import json

    (OUT / "screen.geojson").write_text(
        json.dumps(
            {"type": "FeatureCollection", "features": features},
            allow_nan=False,
            separators=(",", ":"),
        )
    )


def main():
    OUT.mkdir(exist_ok=True)
    core = features(
        pd.DataFrame([p for i in manifest for p in t.read(Path(f"features/{i}.json"))])
    )
    rs = t.read(Path("features/history.json"))
    assert len(rs) == 75 and len({r["STREAM_SAMPLE_SITE_ID"] for r in rs}) == 75
    assert OMIT | SITE_S6 <= {r["STREAM_SAMPLE_SITE_ID"] for r in rs}
    hist = features(pd.DataFrame(rs))
    hist["target"] = [label(r) for r in rs]
    hist["branch"] = hist.watershed.map(lambda w: "-".join(w.split("-")[:3]))
    train = hist[hist.target.notna() & hist.enough].copy()
    hist_times, folds = test_methods(train, train)
    core_times, map_folds = test_methods(core, train)
    recommend(core)
    visibility = network(core)
    core.to_csv(OUT / "measurements.csv", index=False)
    audit = hist[
        [
            "site",
            "sheet",
            "STREAM_SAMPLE_SITE_ID",
            "SURVEY_DATE",
            "x",
            "y",
            "watershed",
            "codes",
            "target",
            "valid",
            "edge",
            "snap_m",
            "cells",
        ]
    ].join(train[[*METHODS, "vote"]])
    audit.to_csv(OUT / "historical.csv", index=False)
    dates = train.SURVEY_DATE.dropna()
    record = {
        "prep": t.read(Path("preparation.json")),
        "extract": t.read(Path("extraction.json")),
        "core_seconds": core_times,
        "historical_seconds": hist_times,
        "held_out": folds,
        "map_folds": map_folds,
        "years": [dates.min(), dates.max()],
        "dated": len(dates),
        "sites": train.site.nunique(),
        "branches": train.branch.nunique(),
        "regional": bench(train),
        "regional_1ha": bench(train[train.cells >= 10000]),
        "regional_no_edge": bench(train[train.edge == 0]),
        "regional_by_site": {str(i): bench(part) for i, part in train.groupby("site")},
        "visibility": visibility,
        "links": dict(Counter(core.link)),
        "reviews": {m: dict(Counter(core[m + "_review"])) for m in METHODS},
        "edge": int(core.edge.sum()),
        "all_3": int((core[METHODS] == 1).all(axis=1).sum()),
        "all_3_fish": int(
            ((core[METHODS] == 1).all(axis=1) & (core.fish_m >= 0)).sum()
        ),
    }
    save_map(core)
    t.save(OUT / "summary.json", record)
    for key in [
        "core_seconds",
        "historical_seconds",
        "years",
        "dated",
        "sites",
        "branches",
        "regional",
        "links",
        "reviews",
        "edge",
        "all_3",
        "all_3_fish",
    ]:
        print(key, record[key])
    with ZipFile("Stuart-Nechako-Drainage-Pilot.zip", "w", ZIP_DEFLATED) as z:
        for item in [
            "summary.json",
            "by-site.csv",
            "screen.geojson",
            "historical.csv",
            "visibility.csv",
            "measurements.csv",
        ]:
            z.write(OUT / item, item)
        z.write("NOTES.md")


if __name__ == "__main__":
    main()
