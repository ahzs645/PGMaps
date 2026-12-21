"""Exploratory comparison of replacing only borderline paired-bank decisions."""

from pathlib import Path

import numpy as np
import pandas as pd

from evaluate import metrics
from prepare import t
from score4 import METHODS, OUT


def trial(df):
    borderline = df.deep.between(0.4, 0.6) & df.support
    results = {}
    for name in METHODS:
        pred = df.rule.where(~borderline, df[name].fillna(df.rule))
        changed = pred.ne(df.rule) & pred.notna()
        row = {"changed": int(changed.sum()), "flagged": int(pred.sum())}
        if df.target.notna().all():
            row.update(metrics(df.target, pred))
            row["rescued"] = int((changed & (pred == df.target)).sum())
            row["lost"] = int((changed & (pred != df.target)).sum())
        results[name] = row
    return {"borderline": int(borderline.sum()), "methods": results}


if __name__ == "__main__":
    field = pd.read_csv(OUT / "field.csv")
    core = pd.read_csv(OUT / "lines.csv")
    # Confirm the new records remain traceable to the earlier station set and line IDs.
    original = pd.read_csv("review/historical.csv")
    truth = (
        original[original.target.notna() & original.valid.ge(8)]
        .set_index("STREAM_SAMPLE_SITE_ID")
        .target
    )
    assert (
        field.set_index("id")
        .target.sort_index()
        .equals(truth.sort_index().astype(field.target.dtype))
    )
    prior = (
        pd.read_csv("review/measurements.csv")
        .rename(columns={"k": "id"})
        .set_index(["site", "id"])
    )
    for col in ["cells", "edge", "rule", "fish_m", "deep"]:
        np.testing.assert_allclose(
            core.set_index(["site", "id"])[col].sort_index(),
            prior[col].sort_index(),
            equal_nan=True,
        )
    results = {"field": trial(field), "core": trial(core)}
    before = core.fish_m.ge(0)
    after = core.linked_fish_m.ge(0)
    results["lost_fish_contacts"] = int((before & ~after).sum())
    results["added_fish_contacts"] = int((~before & after).sum())
    results["changed_line_rules"] = int(
        (core.support & core.linked_rule.ne(core.rule)).sum()
    )
    results["culvert_rule_changes"] = int(
        (core.support & core.linked_rule.ne(core.wide_rule)).sum()
    )
    results["culvert_routing_changes"] = int(
        (
            (core.wide_cells != core.linked_cells)
            | (core.wide_followed_m != core.linked_followed_m)
        ).sum()
    )
    results["concentrated_labels"] = (
        field.groupby("site").target.agg(["sum", "size"]).to_dict("index")
    )
    results["thresholds_ha"] = core.local_ha.value_counts().to_dict()
    for k, v in results["field"]["methods"].items():
        print(k, v["tp"], v["tn"], v["rescued"], v["lost"])
    print(results["field"]["borderline"], results["core"]["borderline"])
    print({k: v for k, v in results.items() if k not in ("core", "field")})
    t.save(Path("sensitivity.json"), results)
