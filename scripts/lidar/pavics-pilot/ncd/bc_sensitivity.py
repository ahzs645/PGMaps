"""Check whether the permit result is driven by one approval batch or test area."""

from pathlib import Path

import pandas as pd

from bc_compare import ID, load
from evaluate import features, grouped, metrics
from prepare import t


def main():
    out = Path("combined")
    region, _ = load()
    samples = pd.read_csv("permit_full/sample.csv")
    dates = samples.date.value_counts()
    drop = set(samples[samples.date == dates.index[0]].pair)
    data = features(
        pd.DataFrame(
            [
                r
                for p in sorted(Path("permit_full/cache").glob("*.json"))
                for r in t.read(p)["rows"]
                if r["id"] in set(samples.id)
            ]
        )
    )
    assert len(data) == len(samples) and data.id.is_unique and data.enough.all()
    train = data[~data.pair.isin(drop)].sort_values(["pair", "target"])
    assert train.target.nunique() == 2 and train.groupby("pair").size().eq(2).all()
    scores, _, seconds = grouped(train, region)
    assert scores.notna().all()
    region["omit_date"] = scores.ge(0.5).astype(int)
    field = pd.read_csv(out / "field.csv").merge(
        region[[ID, "omit_date"]], on=ID, validate="one_to_one"
    )
    rows = []
    methods = ["rule", "pooled", "permits", "plus_permits", "omit_date"]
    for omit in [None, *sorted(field.site.unique())]:
        part = field if omit is None else field[field.site != omit]
        rows.append(
            {
                "omitted": omit or "none",
                "n": len(part),
                **{m: int((part[m] == part.target).sum()) for m in methods},
            }
        )
    pd.DataFrame(rows).to_csv(out / "sensitivity.csv", index=False)
    report = {
        "approval_date": str(dates.index[0]),
        "on_date": int(dates.iloc[0]),
        "pairs_left": len(train) // 2,
        "seconds": seconds,
        "omit_date": metrics(field.target, field.omit_date),
    }
    t.save(out / "sensitivity.json", report)
    print(report)
    print(pd.DataFrame(rows).to_string(index=False))


if __name__ == "__main__":
    main()
