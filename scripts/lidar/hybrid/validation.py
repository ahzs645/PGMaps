"""Validate external records. No example is treated as independent evidence."""

import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment
from scipy.spatial.distance import cdist

spec = {
    "stems": "block_id stem_id species bec dbh_cm height_m cruise_gross_m3 cruise_net_m3 actual_log_count",
    "logs": "block_id stem_id log_id sort length_m small_end_cm scaled_m3 lumber_m3",
    "controls": "plot_id stem_id crown_id role stem_e_m stem_n_m measured_h_m survey_rmse_m",
    "census": "plot_id stem_id crown_id role stem_e_m stem_n_m measured_h_m survey_rmse_m status suppressed species",
    "crowns": "plot_id crown_id e_m n_m height_m",
    "imagery": "plot_id zone chip",
}


def template(p):
    p.mkdir(exist_ok=True, parents=True)
    for k, v in spec.items():
        f = p / (k + ".csv")
        if not f.exists():
            pd.DataFrame(columns=v.split()).to_csv(f, index=False)
    if not (p / "sorts.json").exists():
        (p / "sorts.json").write_text(
            json.dumps(
                [
                    dict(sort=n, lengthM=l, trimM=0.1, minEndCm=d, cadPerM3=c)
                    for n, l, d, c in [
                        ("Long", 16.4, 18, 135),
                        ("Saw", 8.2, 14, 100),
                        ("Pulp", 3.0, 10, 45),
                    ]
                ],
                indent=2,
            )
        )


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def read(p, key, uid, allow_empty=False):
    t = pd.read_csv(p / (key + ".csv"), dtype=str, keep_default_na=False)
    check(set(spec[key].split()) <= set(t.columns), "missing columns in " + key)
    t = t[spec[key].split()].apply(lambda s: s.str.strip())
    check(allow_empty or len(t) > 0, "empty " + key)
    check(not t.duplicated(uid.split()).any(), "duplicate keys in " + key)
    for k in t.columns:
        blank = t[k] == ""
        if k != "lumber_m3" and not (key == "census" and k == "crown_id"):
            check(not blank.any(), "missing " + k)
        if k.endswith(("_m3", "_m", "_cm", "_count")):
            t[k] = pd.to_numeric(t[k].replace("", np.nan))
            check(np.isfinite(t.loc[~blank, k]).all(), "invalid " + k)
            if k not in ["e_m", "n_m", "stem_e_m", "stem_n_m"]:
                check((t.loc[~blank, k] >= 0).all(), "negative " + k)
    return t


def wood(p):
    keys = ["block_id", "stem_id"]
    s = read(p, "stems", "block_id stem_id")
    l = read(p, "logs", "block_id stem_id log_id", True)
    check((s.cruise_gross_m3 >= s.cruise_net_m3).all(), "net exceeds gross")
    check((s.dbh_cm > 0).all() and (s.height_m > 1.3).all(), "invalid tree dimensions")
    check((l.length_m > 0).all() and (l.small_end_cm > 0).all(), "invalid log dimensions")
    sorts = json.loads((p / "sorts.json").read_text())
    check(isinstance(sorts, list) and len(sorts) > 0, "provide a nonempty list of product sorts")
    check(
        set(l["sort"]) <= {j["sort"] for j in sorts}, "unknown log sort, supply a matched schedule"
    )
    a = l.groupby(keys).agg(
        count=("log_id", "size"),
        scaled=("scaled_m3", "sum"),
        lumber=("lumber_m3", lambda x: x.sum() if x.notna().all() else np.nan),
    )
    b = s.set_index(keys)
    check(a.index.isin(b.index).all(), "unlinked logs")
    b = b.join(a)
    b["count"] = b["count"].fillna(0)
    b["scaled"] = b.scaled.fillna(0)
    check((b["count"] == b.actual_log_count).all(), "incomplete log ledger")
    root = Path(__file__).resolve().parents[3]
    trees = s.rename(columns={"dbh_cm": "dbhCm", "height_m": "heightM"})[
        ["species", "bec", "dbhCm", "heightM"]
    ].to_dict("records")
    r = json.loads(
        subprocess.run(
            [
                str(root / "node_modules/.bin/tsx"),
                str(Path(__file__).with_name("run.ts")),
                "custom",
            ],
            input=json.dumps(dict(inputs=trees, schedule=sorts)),
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    )
    check(all(r), "unsupported stem or zone")
    b["model_gross"] = [j["merchantableM3"] for j in r]
    b["model_log_volume"] = [j["paid"] for j in r]
    b["model_logs"] = [len(j["logs"]) for j in r]
    b["gross_error"] = b.model_gross - b.cruise_gross_m3
    b["log_volume_error"] = b.model_log_volume - b.scaled
    b["count_error"] = b.model_logs - b["count"]
    b["observed_lumber_per_scaled"] = b.lumber / b.scaled.replace(0, np.nan)
    b.to_csv(p / "checked_stems.csv")
    c = b.groupby(level=0).agg(
        stems=("height_m", "size"),
        gross_MAE=("gross_error", lambda x: x.abs().mean()),
        log_m3_MAE=("log_volume_error", lambda x: x.abs().mean()),
        count_MAE=("count_error", lambda x: x.abs().mean()),
        predicted=("model_log_volume", "sum"),
        scaled=("scaled", "sum"),
        gross=("cruise_gross_m3", "sum"),
        net=("cruise_net_m3", "sum"),
    )
    c.to_csv(p / "checked_blocks.csv")
    actual = l.groupby(["block_id", "sort"]).agg(
        actual_n=("log_id", "size"), actual_m3=("scaled_m3", "sum")
    )
    sim = pd.DataFrame(
        [
            (a["block_id"], q["sort"], q["m3"])
            for a, j in zip(s.to_dict("records"), r)
            for q in j["logs"]
        ],
        columns=["block_id", "sort", "m3"],
    )
    sim = sim.groupby(["block_id", "sort"]).agg(sim_n=("m3", "size"), sim_m3=("m3", "sum"))
    actual.join(sim, how="outer").fillna(0).to_csv(p / "checked_sorts.csv")
    return b


def anchors(p, full=False):
    a = read(p, "census" if full else "controls", "plot_id stem_id")
    c = read(p, "crowns", "plot_id crown_id")
    check(set(a.role) == {"fit", "test"}, "use both fit and test")
    known = a.crown_id.ne("")
    if full:
        check(set(a.plot_id) == set(c.plot_id), "survey and candidates must cover the same plots")
        check(
            (a.status == np.where(known, "linked", "missed")).all(),
            "confirm every detection or omission",
        )
        check(a.suppressed.isin(["yes", "no"]).all(), "suppressed must be yes or no")
        check(known[a.role == "fit"].all(), "fit stems must have confirmed crowns")
    check(not a[known].duplicated(["plot_id", "crown_id"]).any(), "crown used twice")
    l = a.merge(c, on=["plot_id", "crown_id"], how="left", validate="many_to_one")
    check(l.loc[l.crown_id.ne(""), "e_m"].notna().all(), "unknown reference crown")
    results = []
    metrics = []
    for n, v in l.groupby("plot_id"):
        g = v[v.role == "fit"]
        t = v[v.role == "test"]
        check(
            len(g) >= 3 and len(t) > 0, "need 3 or more fit and at least one held-out link for " + n
        )
        X = g[["stem_e_m", "stem_n_m"]].values
        Y = g[["e_m", "n_m"]].values
        off = np.median(X - Y, axis=0)
        choices = c[(c.plot_id == n) & ~c.crown_id.isin(g.crown_id)].reset_index(drop=True)
        A = t[["stem_e_m", "stem_n_m"]].values
        B = choices[["e_m", "n_m"]].values
        for key, o in [("raw", np.zeros(2)), ("fit", off)]:
            start = len(results)
            dis = cdist(A, B + o)
            dz = abs(t.measured_h_m.values[:, None] - choices.height_m.values[None, :])
            m = 10 * (len(t) + 1)
            _, j = linear_sum_assignment(
                np.c_[
                    np.where((dis <= 2) & (dz <= 3), dis + 0.08 * dz, m * 2),
                    np.full((len(t), len(t)), m),
                ]
            )
            for i, row in enumerate(t.itertuples()):
                pick = choices.loc[j[i], "crown_id"] if j[i] < len(choices) else ""
                err = np.linalg.norm(A[i] - np.array([row.e_m, row.n_m]) - o)
                results.append(
                    dict(
                        plot_id=n,
                        method=key,
                        stem_id=row.stem_id,
                        truth=row.crown_id,
                        picked=pick,
                        correct=int(bool(pick) and row.crown_id == pick),
                        outcome=(
                            "unmatched"
                            if not pick
                            else "correct"
                            if row.crown_id == pick
                            else "wrong"
                        ),
                        true_offset_residual_m=err,
                        dx=o[0],
                        dy=o[1],
                        survey_rmse=row.survey_rmse_m,
                    )
                )
            if full:
                rows = results[start:]
                visible = t.crown_id.ne("").sum()
                right = sum(r["correct"] for r in rows)
                for entry, ref in zip(rows, t.itertuples()):
                    entry.update(status=ref.status, suppressed=ref.suppressed, species=ref.species)
                sub = [r for r in rows if r["suppressed"] == "yes"]
                metrics.append(
                    dict(
                        plot_id=n,
                        method=key,
                        test_stems=len(t),
                        candidates=len(choices),
                        confirmed=visible,
                        omitted=len(t) - visible,
                        extras=len(choices) - visible,
                        detection_precision=visible / len(choices) if len(choices) else np.nan,
                        detection_recall=visible / len(t),
                        detection_f1=2 * visible / (len(t) + len(choices)),
                        correct=right,
                        wrong=sum(r["outcome"] == "wrong" for r in rows),
                        unmatched=sum(r["outcome"] == "unmatched" for r in rows),
                        identity_recall=right / len(t),
                        suppressed_stems=len(sub),
                        suppressed_detected=sum(r["status"] == "linked" for r in sub),
                        suppressed_correct=sum(r["correct"] for r in sub),
                    )
                )
    result = pd.DataFrame(results)
    if full:
        pd.DataFrame(metrics).to_csv(p / "checked_plots.csv", index=False)
    result.to_csv(p / ("checked_census.csv" if full else "checked_controls.csv"), index=False)
    return result


def test():
    with TemporaryDirectory() as tmp:
        p = Path(tmp)
        template(p)

        def save(k, r):
            pd.DataFrame(r, columns=spec[k].split()).to_csv(p / (k + ".csv"), index=False)

        save(
            "stems",
            [
                ["A", "01", "PL", "SBS", 30, 25, 0.8, 0.7, 1],
                ["A", "02", "PL", "SBS", 13, 12, 0.08, 0.05, 0],
            ],
        )
        save("logs", [["A", "01", "L1", "Saw", 8.2, 18, 0.38, 0.18]])
        x = wood(p)
        check(len(x) == 2 and x.iloc[1].scaled == 0, "ledger check")
        save("logs", [])
        try:
            wood(p)
            raise RuntimeError("accepted missing log")
        except ValueError:
            pass
        save(
            "controls",
            [
                ["P", str(i), "C" + str(i), "fit" if i < 3 else "test", 10 * i, 10, 25, 0.04]
                for i in range(5)
            ],
        )
        save("crowns", [["P", "C" + str(i), 10 * i - 3, 11, 25] for i in range(5)])
        x = anchors(p)
        check(
            x[x.method == "fit"].correct.sum() == 2 and x[x.method == "raw"].correct.sum() == 0,
            "fit check",
        )
    print("Synthetic checks passed. No real controls or mill output used.")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["template", "mill", "survey", "census", "test"])
    parser.add_argument("folder", nargs="?", type=Path, default=Path("intake"))
    args = parser.parse_args()
    if args.action == "test":
        test()
    elif args.action == "census":
        anchors(args.folder, full=True)
    else:
        {"mill": wood, "survey": anchors, "template": template}[args.action](args.folder)
