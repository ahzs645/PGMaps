"""Independent record check. Retention is a separate target from product recovery."""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
from inventory import taper
from scipy.sparse import hstack
from sklearn.linear_model import Ridge
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import OneHotEncoder


def engine(t):
    cases = t.rename(
        columns=dict(BEC_ZONE="bec", HEIGHT="heightM", DBH="dbhCm", SPECIES="species")
    )[["species", "bec", "heightM", "dbhCm"]]
    rows = []
    for i in range(0, len(cases), 3000):
        result = taper(cases.iloc[i : i + 3000])
        for b in result:
            if b is None:
                rows.append({})
                continue
            assert abs(b["merchantableM3"] - b["paid"] - b["trim"] - b["residual"]) < 1e-7
            rows.append(
                {
                    **{k: b[k] for k in ["merchantableM3", "paid", "trim", "residual", "cad"]},
                    "logs": len(b["logs"]),
                }
            )
        if i % 15000 == 0:
            print("tapered", len(rows), flush=True)
    return pd.concat([t, pd.DataFrame(rows)], axis=1)


def main(root, out):
    out.mkdir(exist_ok=True, parents=True)
    ref = pd.read_csv(root / "cruise.csv")
    if ref.TSA.nunique() < 6 or ref.isna().any().any() or (ref[["DBH", "HEIGHT"]] <= 0).any().any():
        raise ValueError(
            "Require complete records, positive dimensions and at least six timber supply areas"
        )
    t = engine(ref)
    print("unsupported", t.paid.isna().sum())
    t = t[t.paid.notna()].copy().reset_index(drop=True)
    assert t.groupby("SITE_IDENTIFIER").TSA.nunique().max() == 1
    prv = (
        pd.read_csv(root / "trees.csv")
        .merge(pd.read_csv(root / "pool.csv")[["site", "bec"]])
        .query(
            "TREE_WT==1 and LV_D=='L' and S_F=='S' and HEIGHT>10 and BROKEN_TOP_IND=='N' and VOL_MER>0"
        )
        .rename(columns={"bec": "BEC_ZONE"})
    )
    print("PSP", len(prv))

    # Predict retained volume share, using training records only.
    def design(v):
        return v[["DBH", "HEIGHT", "BEC_ZONE", "SPECIES"]].copy()

    def fit(a, b, target):
        A = design(a)
        B = design(b)
        enc = OneHotEncoder(handle_unknown="ignore")
        X = enc.fit_transform(A[["BEC_ZONE", "SPECIES"]])
        Y = enc.transform(B[["BEC_ZONE", "SPECIES"]])
        X = hstack([X, np.log(A[["DBH", "HEIGHT"]].values)]).tocsr()
        Y = hstack([Y, np.log(B[["DBH", "HEIGHT"]].values)]).tocsr()
        re = (a[target] / a.VOL_MER).clip(0, 1)
        return Ridge(alpha=10, solver="lsqr").fit(X, re).predict(Y).clip(0, 1)

    t["psp"] = fit(prv, t, "VOL_DWB") * t.merchantableM3
    for k, (i, j) in enumerate(GroupKFold(6).split(t, groups=t.TSA)):
        a = t.iloc[i]
        b = t.iloc[j]
        a = a[a.VOL_MER > 0]
        t.loc[j, "fold"] = k
        t.loc[j, "calibrated"] = fit(a, b, "VOL_NTWB") * b.merchantableM3
        t.loc[j, "constant"] = (a.VOL_NTWB.sum() / a.VOL_MER.sum()) * b.merchantableM3

    def summary(x, zone):
        r = []
        for p, target in [
            ("merchantableM3", "VOL_MER"),
            ("merchantableM3", "VOL_NTWB"),
            ("psp", "VOL_NTWB"),
            ("constant", "VOL_NTWB"),
            ("calibrated", "VOL_NTWB"),
        ]:
            err = x[p] - x[target]
            r.append(
                dict(
                    scope=zone,
                    model=p,
                    ref=target,
                    n=len(x),
                    sites=x.SITE_IDENTIFIER.nunique(),
                    actual=x[target].sum(),
                    pred=x[p].sum(),
                    mae=abs(err).mean(),
                    bias=err.mean(),
                    rmse=np.sqrt(np.mean(err**2)),
                    totalPct=100 * err.sum() / x[target].sum() if x[target].sum() else None,
                )
            )
        return r

    rows = summary(t, "All")
    for zone, g in t.groupby("BEC_ZONE"):
        rows += summary(g, zone)
    r = pd.DataFrame(rows)
    r.to_csv(out / "cruiser.csv", index=False)
    t.groupby("BEC_ZONE").agg(
        n=("paid", "size"),
        logs=("logs", "sum"),
        paid=("paid", "sum"),
        trim=("trim", "sum"),
        residual=("residual", "sum"),
        gross=("merchantableM3", "sum"),
        reported=("VOL_MER", "sum"),
        net=("VOL_NTWB", "sum"),
    ).reset_index().to_csv(out / "bucking_ledger.csv", index=False)
    print(r.head().round(4).to_string(index=False), flush=True)
    print(t[["logs", "paid", "trim", "residual", "merchantableM3"]].sum())


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("replay", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    main(args.replay, args.out)
