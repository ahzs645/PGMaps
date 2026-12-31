"""Hold the Stuart–Nechako station set and 26 sets of line anchors fixed on PAVICS."""

import hashlib
import json
from pathlib import Path
from time import perf_counter
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from evaluate import INPUTS, features, grouped, label, metrics, rule
from prepare import manifest, t

OUT = Path("bc_review")
# The digest covers the reviewed 273 nominations before the ground-support filter.
AUDIT = "09088e21992e613966186013e45be916f5abc978d0f448eec3ba0ef9fdb53a26"
OMIT = {
    ("fiss", 61844): "possible former beaver pond",
    ("fiss", 61851): "beaver pond or wetland, no channel to measure",
    ("fiss", 61854): "FSZ ditchline",
    ("fiss", 61855): "wetland and beaver dam complex at crossing",
    ("fiss", 61923): "upstream reach rather than crossing",
    ("psc", 196920): "ephemeral wetland",
}
ID = "STREAM_SAMPLE_SITE_ID"


def external():
    candidates = [r for r in t.read(Path("wide_nominations.json")) if "reason" not in r]
    cols = ["src", "id", "date", "comment", "xy", "target", "branch", "quality"]
    reviewed = sorted([[r[c] for c in cols] for r in candidates])
    assert hashlib.sha256(json.dumps(reviewed).encode()).hexdigest() == AUDIT, (
        "Field evidence changed. Review the new station notes before training."
    )
    data = t.read(Path("bc_extended.json"))
    first = t.read(Path("bc_stations.json"))
    kept = []
    audit = []
    for r in data.pop("rows"):
        key = r["src"], r["id"]
        reason = r.get("reason") or OMIT.get(key, "")
        audit.append(
            {
                k: r.get(k)
                for k in (
                    "src",
                    "id",
                    "date",
                    "target",
                    "sheet",
                    "year",
                    "valid",
                    "snap_m",
                    "edge",
                    "distance_m",
                )
            }
            | {"excluded": reason}
        )
        if not reason:
            assert [r[c] for c in cols] in reviewed
            kept.append(r)
    df = features(pd.DataFrame(kept))
    df["site"] = -1
    assert df.enough.all() and df.distance_m.min() > 5000
    assert (
        not df.duplicated(["src", "id"]).any() and np.isfinite(df[INPUTS]).all().all()
    )
    counts = (
        df.groupby(["src", df.date.str[:4].rename("field_year"), "target"])
        .size()
        .reset_index(name="used")
    )
    counts.to_csv(OUT / "training-years.csv", index=False)
    pd.DataFrame(audit).to_csv(OUT / "station-audit.csv", index=False)
    print(counts.to_string(index=False))
    return df, {
        "small": {k: v for k, v in first.items() if k != "rows"},
        "wide": data,
        "used": len(df),
        "ncd": int(df.target.sum()),
        "edge": int(df.edge.sum()),
        "tiles_used": df.sheet.nunique(),
        "nearest_m": float(df.distance_m.min()),
        "years": sorted(df.year.unique().tolist()),
    }


def load():
    rs = t.read(Path("features/history.json"))
    hist = features(pd.DataFrame(rs))
    hist["target"] = [label(r) for r in rs]
    hist["branch"] = hist.watershed.map(lambda w: "-".join(w.split("-")[:3]))
    train = hist[hist.target.notna() & hist.enough].copy()
    core = features(
        pd.DataFrame([p for i in manifest for p in t.read(Path(f"features/{i}.json"))])
    )
    assert (len(train), train.site.nunique(), train.target.sum()) == (63, 8, 29)
    assert (
        set(core.site) == set(manifest)
        and len(core) == 6226
        and core.enough.sum() == 6205
    )
    return train, core


def check_baseline(frame, reference, keys):
    saved = pd.read_csv(Path("review") / reference)
    merged = frame.merge(
        saved,
        on=keys,
        how="left",
        validate="one_to_one",
        suffixes=("", "_ref"),
        indicator=True,
    )
    assert (merged["_merge"] == "both").all()
    for name in ("rule", "trees", "target" if "target" in frame else "cells"):
        assert np.allclose(merged[name], merged[name + "_ref"], equal_nan=True)


def compare(hist, core, bc):
    assert not (set(hist.branch) & set(bc.branch) - {""})
    assert (
        cKDTree(pd.concat([hist, core])[["x", "y"]]).query(bc[["x", "y"]])[0].min()
        > 5000
    )

    def pool(extra):
        return pd.concat([hist, extra], ignore_index=True)

    variants = {
        "trees": hist,
        "pooled": pool(bc),
        "external": bc,
        "add_fiss": pool(bc[bc.src == "fiss"]),
        "add_psc": pool(bc[bc.src == "psc"]),
        "pre2022": pool(bc[bc.date < "2022"]),
    }
    results = {}
    for scope, frame in [("field", hist), ("lines", core)]:
        frame["rule"] = rule(frame)
        results[scope] = {}
        for name, train in variants.items():
            scores, folds, seconds = grouped(train, frame)
            assert scores.notna().equals(frame.enough)
            frame[name] = (scores >= 0.5).astype(float).where(scores.notna())
            if name == "pooled":
                frame["pooled_vote"] = scores.round(6)
            results[scope][name] = {"seconds": seconds, "folds": folds}
            if name == "trees":
                check_baseline(
                    frame,
                    "historical.csv" if scope == "field" else "measurements.csv",
                    [ID] if scope == "field" else ["site", "k"],
                )
            print(
                scope,
                name,
                round(seconds, 2),
                int(frame[name].sum()),
                int((frame[name] == hist.target).sum()) if scope == "field" else "",
            )
    return ["rule", *variants], results


def report(hist, core, names, summary):
    def bench(part):
        return {n: metrics(part.target, part[n]) for n in names}

    summary["regional"] = bench(hist)
    summary["regional_noedge"] = bench(hist[hist.edge == 0])
    summary["regional_1ha"] = bench(hist[hist.cells >= 10000])
    summary["by_area"] = {str(i): bench(part) for i, part in hist.groupby("site")}
    vis = pd.read_csv("review/visibility.csv")[
        ["site", "k", "survey", "distance", "target"]
    ].merge(
        core[["site", "k", *names]],
        how="left",
        on=["site", "k"],
        validate="many_to_one",
    )
    vis.to_csv(OUT / "visibility.csv", index=False)
    near = vis[vis.distance <= 20]
    assert len(near) == 31
    summary["visibility20"] = bench(near)
    summary["visibility_without_gold"] = bench(near[near.site != 621])
    in_core = hist[hist[ID].isin(vis.survey)]
    summary["in_core"] = bench(in_core)
    hist[["site", ID, "target", "edge", "cells", *names, "pooled_vote"]].to_csv(
        OUT / "field.csv", index=False
    )
    core["changed"] = core.enough & core.pooled.ne(core.rule)
    core["contact"] = core.fish_m.ge(0)
    core["review"] = np.select(
        [
            ~core.enough,
            core.contact & (core.rule.eq(1) | core.pooled.eq(1)),
            core.changed,
            core.rule.eq(1),
        ],
        ["insufficient", "check_fish_access", "disagreement", "check_link"],
        default="stream_like",
    )
    cols = [
        "site",
        "k",
        "valid",
        "edge",
        "fish_m",
        "obstacle_m",
        "followed_m",
        *names,
        "pooled_vote",
        "changed",
        "review",
    ]
    core[cols].to_csv(OUT / "lines.csv", index=False)

    def stats(part):
        return {
            "lines": len(part),
            "scored": int(part.enough.sum()),
            **{n: int(part[n].sum()) for n in names},
            "disagree_rule": int(part.changed.sum()),
            "both": int((part.rule.eq(1) & part.pooled.eq(1)).sum()),
            "both_fish": int(
                (part.rule.eq(1) & part.pooled.eq(1) & part.contact).sum()
            ),
            "pooled_fish": int((part.pooled.eq(1) & part.contact).sum()),
            "since_2022_changes": int(
                (part.enough & part.pooled.ne(part.pre2022)).sum()
            ),
        }

    summary["map"] = stats(core)
    pd.DataFrame(
        [{"site": i, **stats(part)} for i, part in core.groupby("site")]
    ).to_csv(OUT / "by-site.csv", index=False)
    geo = t.read(Path("review/screen.geojson"))
    lookup = {
        (p["site"], p["k"]): p for p in json.loads(core[cols].to_json(orient="records"))
    }
    for f in geo["features"]:
        p = f["properties"]
        f["properties"] = lookup.pop((p["site"], p["k"]))
    assert not lookup
    t.save(OUT / "screens.geojson", geo)
    print("map", summary["map"])


def main():
    start = perf_counter()
    OUT.mkdir(exist_ok=True)
    hist, core = load()
    bc, sources = external()
    names, summary = compare(hist, core, bc)
    summary["sources"] = sources
    report(hist, core, names, summary)
    summary["elapsed_to_export_s"] = perf_counter() - start
    t.save(OUT / "summary.json", summary)
    with ZipFile("Stuart-Nechako-BC-Drainage.zip", "w", ZIP_DEFLATED) as bundle:
        for name in (
            "summary.json",
            "screens.geojson",
            "field.csv",
            "visibility.csv",
            "lines.csv",
            "by-site.csv",
            "training-years.csv",
            "station-audit.csv",
        ):
            bundle.write(OUT / name, name)
        bundle.write("BC-GUIDE.md")
    print("total", perf_counter() - start)


if __name__ == "__main__":
    main()
