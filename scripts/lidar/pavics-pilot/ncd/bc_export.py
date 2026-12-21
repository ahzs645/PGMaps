"""Verify the map joins and benchmark. Keep administrative evidence in its own columns."""

import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np
import pandas as pd

from bc_compare import ID, OUT
from evaluate import metrics
from prepare import manifest, t


def include(frame, keys, path, name):
    right = pd.read_csv(path)
    assert len(frame) == len(right)
    output = frame.merge(
        right,
        on=keys,
        how="left",
        suffixes=("", "_check"),
        validate="one_to_one",
        indicator=True,
    )
    assert output._merge.eq("both").all()
    assert np.allclose(output.rule, output.rule_check, equal_nan=True)
    return output.drop(columns=["_merge", "rule_check"]).rename(
        columns={k: name + k for k in ("permits", "plus_permits")}
    )


def main():
    folder = Path("combined")
    folder.mkdir(exist_ok=True)
    field = pd.read_csv(OUT / "field.csv")
    lines = pd.read_csv(OUT / "lines.csv")
    summary = t.read(OUT / "summary.json")
    for run, prefix in [("permit_check", "small_"), ("permit_full", "")]:
        root = Path(run)
        summary[run] = t.read(root / "summary.json")
        field = include(field, ["site", ID, "target"], root / "field.csv", prefix)
        lines = include(lines, ["site", "k"], root / "lines.csv", prefix)
    assert len(field) == 63 and len(lines) == 6226 and set(lines.site) == set(manifest)
    assert lines.rule.notna().sum() == 6205
    names = [
        *summary["regional"],
        "small_permits",
        "small_plus_permits",
        "permits",
        "plus_permits",
    ]
    scores = []
    for name in names:
        assert lines[name].isna().equals(lines.rule.isna())
        assert set(lines[name].dropna()) == {0, 1} and set(field[name]) == {0, 1}
        result = metrics(field.target, field[name])
        if name in summary["regional"]:
            assert result == summary["regional"][name]
        else:
            src = summary[
                "permit_check" if name.startswith("small_") else "permit_full"
            ]
            assert all(
                src["field"][name.removeprefix("small_")][k] == v
                for k, v in result.items()
            )
        correct = field[name] == field.target
        baseline = field.rule == field.target
        diff = (correct.astype(int) - baseline.astype(int)).groupby(field.site).sum()
        scores.append(
            {
                "method": name,
                **result,
                "correct": int(correct.sum()),
                "gained": int((correct & ~baseline).sum()),
                "lost": int((~correct & baseline).sum()),
                "areas_up": int((diff > 0).sum()),
                "areas_down": int((diff < 0).sum()),
                "lines_flagged": int(lines[name].sum()),
            }
        )
    scores = pd.DataFrame(scores)
    scores.to_csv(folder / "scores.csv", index=False)
    print(
        scores[
            [
                "method",
                "tp",
                "tn",
                "correct",
                "gained",
                "lost",
                "areas_up",
                "areas_down",
                "lines_flagged",
            ]
        ].to_string(index=False)
    )
    field.to_csv(folder / "field.csv", index=False)
    lines.to_csv(folder / "lines.csv", index=False)
    by_site = pd.read_csv(OUT / "by-site.csv").merge(
        lines.groupby("site")[names[-4:]].sum().astype(int).reset_index(),
        on="site",
        validate="one_to_one",
    )
    assert len(by_site) == 26 and by_site.scored.sum() == 6205
    by_site.to_csv(folder / "by-site.csv", index=False)
    geo = t.read(OUT / "screens.geojson")
    prior = t.read(Path("review/screen.geojson"))
    lookup = {
        (p["site"], p["k"]): p for p in json.loads(lines.to_json(orient="records"))
    }
    for f, old in zip(geo["features"], prior["features"], strict=True):
        p = f["properties"]
        new = lookup.pop((p["site"], p["k"]))
        assert f["geometry"] == old["geometry"] and new["review"] == p["review"]
        f["properties"] = new
    assert not lookup
    t.save(folder / "screens.geojson", geo)
    t.save(folder / "summary.json", summary)
    with ZipFile("Stuart-Nechako-BC-Review.zip", "w", ZIP_DEFLATED) as z:
        for name in (
            "scores.csv",
            "by-site.csv",
            "field.csv",
            "lines.csv",
            "summary.json",
            "screens.geojson",
        ):
            z.write(folder / name, name)
        for name in ("training-years.csv", "station-audit.csv", "visibility.csv"):
            z.write(OUT / name, name)
        for run in ("permit_check", "permit_full"):
            z.write(Path(run) / "sample.csv", run + "/sample.csv")
        z.write("BC-GUIDE.md")
    with ZipFile("Stuart-Nechako-BC-Review.zip") as z:
        assert not z.testzip()


if __name__ == "__main__":
    main()
