"""Paired comparisons with fixed geographic exclusions. Never write a reviewed class."""

import json
from pathlib import Path
from time import perf_counter
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from context4 import jobs
from evaluate import label, metrics
from prepare import lines, manifest, t

OUT = Path("comparison")
BASE = ["deep", "shallow", "run", "valley", "slope", "logarea"]
OPEN = ["open8", "open50", "negative8", "negative50", "twi"]
SOIL = ["DRAIN_1", "MDEP_1", "TEXTURE_1", "hsg"]
RULES = ["rule", "wide_rule", "linked_rule", "one_ha", "local"]
MODELS = ["control", "soil", "openness", "combined"]
METHODS = RULES + MODELS


def load():
    data = []
    for key, site, _, _, rows in jobs():
        new = t.read(Path(f"routed/{key}.json"))["rows"]
        for old, r in zip(rows, new, strict=True):
            field = "-" in key
            ident = old["STREAM_SAMPLE_SITE_ID"] if field else old["k"]
            assert (r["site"], r["id"]) == (site, ident)
            row = {
                "key": key,
                "site": site,
                "id": ident,
                "x": old["x"],
                "y": old["y"],
                "field": field,
                "target": label(old) if field else None,
                "branch": "-".join(old.get("watershed", "").split("-")[:3]),
            }
            for prefix, obs in [
                ("", old),
                ("wide_", r["wide"]),
                ("linked_", r["linked"]),
            ]:
                for col in [
                    *BASE[:-1],
                    "cells",
                    "edge",
                    "valid",
                    "fish_m",
                    "obstacle_m",
                    "followed_m",
                ]:
                    row[prefix + col] = obs[col]
                row[prefix + "logarea"] = np.log1p(obs["cells"] / 10000)
            row.update(r["terrain"])
            data.append(row)
    soils = pd.read_csv("soils4.csv", dtype={"key": str})
    df = pd.DataFrame(data).merge(
        soils.drop(columns=["x", "y"]),
        on=["key", "site", "id"],
        how="left",
        validate="one_to_one",
    )
    assert df.hsg.notna().all()
    df["hsg"] = df.hsg.replace(255, np.nan)
    for col in SOIL:
        df[col] = df[col].replace("-", np.nan)
    df["soil_data"] = df[SOIL].notna().any(axis=1)
    df["full_open"] = df[OPEN].notna().all(axis=1)
    df["support"] = df.valid.ge(8)
    df["rule"] = df.deep.lt(0.5).astype(float).where(df.support)
    for prefix in ["wide_", "linked_"]:
        df[prefix + "rule"] = (
            df[prefix + "deep"]
            .lt(0.5)
            .astype(float)
            .where(df.support & df[prefix + "valid"].ge(8))
        )
    df["one_ha"] = df.cells.lt(10000).astype(float).where(df.support)
    return df


def folds(train, test):
    for i, g in test.groupby("site"):
        excluded = set(train[train.site == i].branch) - {""}
        tree = cKDTree(g[["x", "y"]])
        near = tree.query(train[["x", "y"]])[0] <= 5000
        fold = train[(train.site != i) & (~train.branch.isin(excluded)) & (~near)]
        assert fold.target.nunique() == 2 and not set(fold.index).intersection(g.index)
        yield i, fold, g[g.support]


def local_cut(fold):
    # Maximise balanced agreement. Resolve ties toward the historical 1 ha trigger.
    a = fold.cells.to_numpy()
    y = fold.target.to_numpy()
    cuts = np.array([1, 0.5, 2, 0.25, 4, 0.125, 8, 16, 32, 64])
    yes = a[:, None] < cuts[None, :] * 10000
    score = yes[y == 1].mean(axis=0) - yes[y == 0].mean(axis=0)
    return float(cuts[score.argmax()])


def local(fold, part):
    # Fall back to the pooled training cutoff for a sparsely sampled slope stratum.
    result = pd.Series(local_cut(fold), index=part.index)
    for steep in [True, False]:
        group = fold[fold.slope.abs().ge(0.03) == steep]
        if (group.target == 1).sum() >= 3 and (group.target == 0).sum() >= 3:
            result.loc[part.slope.abs().ge(0.03) == steep] = local_cut(group)
    return result


def matrix(df, method):
    cols = BASE if method != "combined" else ["linked_" + c for c in BASE]
    if method in ("openness", "combined"):
        cols = cols + OPEN
    x = df[cols].copy()
    if method in ("soil", "combined"):
        # Missing categories activate no indicator. No station or project identifiers.
        indicators = pd.get_dummies(df[SOIL].astype("string"), dtype=float)
        x = pd.concat([x, indicators], axis=1)
    return x


def run_model(fold, part, method):
    x = matrix(fold, method)
    z = matrix(part, method).reindex(columns=x.columns, fill_value=0.0)
    clf = make_pipeline(
        SimpleImputer(strategy="median", keep_empty_features=True),
        StandardScaler(),
        LogisticRegression(C=0.1, class_weight="balanced", max_iter=500),
    )
    clf.fit(x, fold.target)
    return clf.predict_proba(z)[:, 1]


def compare(train, test):
    out = test.copy()
    times = {}
    start = perf_counter()
    splits = list(folds(train, test))
    times["split"] = perf_counter() - start
    for i, fold, part in splits:
        thresholds = local(fold, part)
        out.loc[part.index, "local_ha"] = thresholds
        out.loc[part.index, "local"] = (part.cells < thresholds * 10000).astype(float)
    times["local"] = perf_counter() - start - times["split"]
    for method in MODELS:
        start = perf_counter()
        for i, fold, part in splits:
            if method == "combined":
                # Use out-of-area calibrated area cutoffs in the training fold too.
                # Build them without the current training row's area to avoid fitting its own target.
                sub = fold.copy()
                ratios = pd.Series(np.nan, index=fold.index)
                for j, group in fold.groupby("site"):
                    source = fold[fold.site != j]
                    if source.target.nunique() == 2:
                        ratios.loc[group.index] = local(source, group)
                sub["linked_logarea"] = np.log1p(
                    fold.linked_cells / (10000 * ratios.fillna(1.0))
                )
                part = part.copy()
                part["linked_logarea"] = np.log1p(
                    part.linked_cells / (10000 * out.loc[part.index, "local_ha"])
                )
                fold = sub
            score = run_model(fold, part, method)
            out.loc[part.index, method] = (score >= 0.5).astype(float)
        times[method] = perf_counter() - start
    # A switched trial uses the paired-bank result whenever the added source is missing.
    out.loc[~out.soil_data, "soil"] = out.loc[~out.soil_data, "control"]
    out.loc[~out.full_open, "openness"] = out.loc[~out.full_open, "control"]
    out.loc[out.linked_valid < 8, "combined"] = np.nan
    return out, times


def scores(df):
    return {m: metrics(df.target, df[m]) for m in METHODS}


def diagnostics(df):
    res = {}
    for prefix in ["", "wide_", "linked_"]:
        fish = df[prefix + "fish_m"]
        barrier = df[prefix + "obstacle_m"]
        res[prefix + "edge"] = int(df[prefix + "edge"].sum())
        res[prefix + "fish"] = int((fish >= 0).sum())
        res[prefix + "evidence"] = int(
            ((fish >= 0) & (barrier >= 0) & (barrier < fish)).sum()
        )
    res["changed_area"] = int((df.cells != df.linked_cells).sum())
    res["culvert_change"] = int((df.wide_cells != df.linked_cells).sum())
    res["culvert_fish_change"] = int(
        ((df.wide_fish_m >= 0) != (df.linked_fish_m >= 0)).sum()
    )
    res["new_edge"] = int(((df.edge == 0) & (df.linked_edge == 1)).sum())
    res["cleared_edge"] = int(((df.edge == 1) & (df.linked_edge == 0)).sum())
    res["soil_coverage"] = int(df.soil_data.sum())
    res["drainage"] = int(df.DRAIN_1.notna().sum())
    res["deposit"] = int(df.MDEP_1.notna().sum())
    res["hsg"] = int(df.hsg.notna().sum())
    res["openness"] = int(df.full_open.sum())
    return res


def save_map(core):
    fs = []
    counts = []
    for i, group in core.groupby("site"):
        geom = lines(i)
        group = group.sort_values("id")
        assert list(group.id) == list(range(len(geom)))
        keys = [
            "site",
            "id",
            *METHODS,
            "local_ha",
            "linked_edge",
            "linked_fish_m",
            "linked_obstacle_m",
            "soil_data",
            "full_open",
            "link_review",
        ]
        props = (
            group[keys]
            .astype(object)
            .where(group[keys].notna(), None)
            .to_dict("records")
        )
        for f, p in zip(geom, props, strict=True):
            fs.append({"type": "Feature", "properties": p, "geometry": f["geometry"]})
        counts.append(
            {
                "site": i,
                "segments": len(group),
                **diagnostics(group),
                **{m: int(group[m].sum()) for m in METHODS},
            }
        )
    assert len(fs) == 6226 and len(counts) == 26
    pd.DataFrame(counts).to_csv(OUT / "by-site.csv", index=False)
    (OUT / "screens.geojson").write_text(
        json.dumps(
            {"type": "FeatureCollection", "features": fs},
            allow_nan=False,
            separators=(",", ":"),
        )
    )


def main():
    OUT.mkdir(exist_ok=False)
    df = load()
    field = df[df.field & df.target.notna() & df.support]
    core = df[~df.field]
    assert (
        len(field) == 63
        and len(core) == 6226
        and field.target.sum() == 29
        and len(manifest) == 26
    )
    test, seconds = compare(field, field)
    mapped, production = compare(field, core)
    baseline = t.read(Path("review/summary.json"))
    assert scores(test)["rule"] == baseline["regional"]["rule"]
    assert mapped.rule.sum() == 4086
    assert len(mapped[mapped.support]) == 6205
    for i, fold, _ in folds(field, field):
        assert len(fold) == next(
            x["train"] for x in baseline["held_out"] if x["site"] == i
        )
    vis = pd.read_csv("review/visibility.csv")[
        ["site", "k", "survey", "distance", "target"]
    ].merge(
        mapped[["site", "id", *METHODS]],
        left_on=["site", "k"],
        right_on=["site", "id"],
        validate="many_to_one",
    )
    assert len(vis) == 42
    mapped["link_review"] = np.select(
        [
            mapped.linked_fish_m.lt(0),
            mapped.linked_obstacle_m.ge(0)
            & mapped.linked_obstacle_m.lt(mapped.linked_fish_m),
        ],
        ["unknown", "verify_barrier"],
        default="verify_fish_access",
    )
    common = test.dropna(subset=METHODS)
    report = {
        "field": scores(test),
        "common": scores(common),
        "historical_s": seconds,
        "map_s": production,
        "core": diagnostics(mapped),
        "regional": diagnostics(test),
        "routing": t.read(Path("routing4.json")),
        "soils": t.read(Path("soil-timing.json")),
        "by_area": {str(i): scores(p) for i, p in test.groupby("site")},
        "visibility": {str(d): scores(vis[vis.distance <= d]) for d in (10, 20, 50)},
        "ncd_review": {m: int(mapped[m].sum()) for m in METHODS},
        "fish_review": {
            m: int(((mapped[m] == 1) & mapped.linked_fish_m.ge(0)).sum())
            for m in METHODS
        },
    }
    for k, v in report["field"].items():
        print(
            k,
            v["scored"],
            v["tp"],
            v["tn"],
            round(v["accuracy"], 4),
            round(v["balanced"], 4),
            flush=True,
        )
    print("diagnostics", report["core"], report["regional"], flush=True)
    print("scoring", production, flush=True)
    t.save(OUT / "summary.json", report)
    test.to_csv(OUT / "field.csv", index=False)
    mapped.to_csv(OUT / "lines.csv", index=False)
    vis.to_csv(OUT / "visibility.csv", index=False)
    save_map(mapped)
    with ZipFile("Stuart-Nechako-Drainage-Comparison.zip", "w", ZIP_DEFLATED) as z:
        for f in sorted(OUT.iterdir()):
            z.write(f, f.name)
        z.write("GUIDE4.md")


if __name__ == "__main__":
    main()
