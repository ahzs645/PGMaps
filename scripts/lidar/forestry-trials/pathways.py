"""Exploratory adaptations. Four studies with local observations plus a synthetic scale check (Rust CLI)."""

import csv
import os
from pathlib import Path

import numpy as np

base = Path(os.environ.get("PILOT", "inputs"))


def read(n):
    with (base / (n + ".csv")).open() as handle:
        return list(csv.DictReader(handle))


def write(n, t):
    with open("result/" + n + ".csv", "w") as f:
        w = csv.DictWriter(f, list(t[0]))
        w.writeheader()
        w.writerows(t)


r = [x for x in read("transfer-plots") if x["method"] == "col25"]
f = read("field")
peaks = np.load(base / "peaks.npz")


def col(k):
    return np.array([float(t[k]) for t in r])


s = np.array([t["sheet"] for t in r])
area = col("area")
y = col("target")
x = col("x")


def fit(xx, yy, train):
    den = area[train] @ xx[train] ** 2
    return (xx[train] @ yy[train] / den if den else 0) * area * xx


def pred(xx, yy, exclude=None):
    return np.array(
        [fit(xx, yy, (s != q) & (s != exclude))[i] for i, q in enumerate(s)]
    )


def errors(u, yy=y, axis=-1):
    return 100 * np.abs(u - yy).sum(axis=axis) / yy.sum()


def bias(u, yy=y):
    return 100 * (u - yy).sum(axis=-1) / yy.sum()


c = pred(x, y)
assert np.allclose(c, col("canopy_m3"))
assert len(r) == 12 and len(set(s)) == 6
h = [peaks[t["plot"] + "_col25"][:, 2] for t in r]
v = [
    np.array(
        [
            float(a["volume"])
            for a in f
            if a["site"] == t["plot"] and float(a["volume"]) > 0
        ]
    )
    for t in r
]
stem_totals = np.array([w.sum() for w in v])
assert np.allclose(stem_totals, col("field"))


# Compare distributions, never assign a true stem to a detected top using field coordinates.
def hist(w):
    return np.histogram(w, bins=[0, 0.15, 0.35, np.inf], weights=w)[0]


pieces = []
for cut in [0, 10, 15]:
    for power in [0, 1, 2, 3, 4]:
        for i, t in enumerate(r):
            sel = h[i][h[i] >= cut].astype(float) ** power
            alloc = sel / sel.sum() * c[i] if len(sel) else np.zeros(0)
            ref = hist(v[i])
            est = hist(alloc)
            pieces.append(
                dict(
                    plot=t["plot"],
                    sheet=s[i],
                    power=power,
                    height_cut_m=cut,
                    count=len(alloc),
                    true_count=len(v[i]),
                    total=c[i],
                    unassigned=c[i] - sum(alloc),
                    **{
                        q + str(j): w[j]
                        for q, w in [("true_m3_", ref), ("est_m3_", est)]
                        for j in range(3)
                    },
                    abs_m3=sum(abs(est - ref)),
                    tv=0.5 * sum(abs(est / c[i] - ref / ref.sum()))
                    if len(sel)
                    else 1.0,
                )
            )
        print(
            "bins",
            cut,
            power,
            round(100 * sum(z["abs_m3"] for z in pieces[-12:]) / sum(stem_totals), 2),
            round(100 * np.mean([z["tv"] for z in pieces[-12:]]), 2),
            sum(z["count"] for z in pieces[-12:]),
            sum(map(len, v)),
        )
write("distribution", pieces)
# Canopy and two layer splits.
allpred = {"canopy": c, "one": pred(np.array([(u**3).sum() for u in h]) / area, y)}
for j in [55, 70, 85]:
    lo = (
        np.array([(u[u < np.percentile(u, 95) * j / 100] ** 3).sum() for u in h]) / area
    )
    hi = (
        np.array([(u[u >= np.percentile(u, 95) * j / 100] ** 3).sum() for u in h])
        / area
    )
    allpred["layer" + str(j)] = pred(lo, col("field_low")) + pred(
        hi, y - col("field_low")
    )
assert np.allclose(allpred["layer70"], col("layer_m3"))
layers = [
    {
        "model": k,
        "abs_pct": errors(z),
        "bias_pct": bias(z),
        "over": int((z > y).sum()),
        "mae_m3ha": np.mean(abs(z - y) / area),
    }
    for k, z in allpred.items()
]
print("layers", [(t["model"], round(t["abs_pct"], 2)) for t in layers])
write("layers", layers)
write(
    "layer-plots",
    [
        dict(
            plot=t["plot"],
            sheet=s[i],
            field=y[i],
            **{k: float(z[i]) for k, z in allpred.items()},
        )
        for i, t in enumerate(r)
    ],
)
# Exact shared plot IDs. Normalize minor differences in area from circle tessellation.
vri = list(csv.DictReader(Path("inputs/vri.csv").read_text().splitlines()))
common = []
for i, t in enumerate(r):
    part = [a for a in vri if a["plot"] == t["plot"]]
    if not part:
        continue
    ha = sum(float(a["ha"]) for a in part)
    if not 0.98 < ha / area[i] < 1.02:
        continue
    m = sum(float(a["live175_m3"]) for a in part) * area[i] / ha
    common.append(
        {
            "plot": t["plot"],
            "sheet": s[i],
            "area": area[i],
            "ha_vri": ha,
            "field": y[i],
            "vri": m,
            "canopy": c[i],
            "vri_gap": m - y[i],
            "canopy_gap": c[i] - y[i],
        }
    )
write("common", common)
for k in ["vri", "canopy"]:
    yy, zz = [np.array([a[k0] for a in common]) for k0 in ["field", k]]
    print("common", len(common), k, errors(zz, yy), bias(zz, yy), int((zz > yy).sum()))
stands = read("stands")
mix = []
for lead in sorted({t["lead"] for t in stands}):
    z = [a for a in stands if a["lead"] == lead]
    mix.append(
        dict(
            lead=lead,
            **{k: sum(float(a[k]) for a in z) for k in ("ha", "vri", "pg", "gap")},
        )
    )
for t in mix:
    t["share"] = 100 * t["gap"] / sum(a["gap"] for a in mix)
write("disagreement", mix)
print(mix)
# Inspired by direct/synthetic estimators. Simulate Bernoulli stem inclusion, not actual survey design.
# Error rates use the listed stem totals. Weight uses ONLY sampled stems and other sheets.
y = stem_totals
c = pred(x, y)
rng = np.random.default_rng(20261214)
reps = 2000
var = (
    np.array(
        [np.mean(((pred(x, y, q)[s != q] - y[s != q]) / area[s != q]) ** 2) for q in s]
    )
    * area**2
)
sims = []
size2 = pred(x, np.array([w @ w for w in v]))
for p in [0.15, 0.3, 0.5, 0.75]:
    d = []
    u = []
    for i, w in enumerate(v):
        mask = rng.random((reps, len(w))) < p
        d.append(mask @ w / p)
        raw = (1 - p) / p**2 * (mask @ w**2)
        u.append(np.where(mask.any(1), raw, np.inf))
    direct = np.column_stack(d)
    weight = var / (var + np.column_stack(u))
    smooth = var / (var + size2 * (1 - p) / p)
    for source, z in [
        ("canopy", np.broadcast_to(c, direct.shape)),
        ("sample", direct),
        ("equal", (direct + c) / 2),
        ("blend", direct * weight + (1 - weight) * c),
        ("smoothed", direct * smooth + (1 - smooth) * c),
    ]:
        err = errors(z, y)
        sims.append(
            {
                "fraction": p,
                "method": source,
                "reps": reps,
                "mean_abs": err.mean(),
                "p10": np.quantile(err, 0.10),
                "p90": np.quantile(err, 0.90),
                "mean_bias": bias(z, y).mean(),
                "better_than_canopy": np.mean(err < errors(c, y) - 1e-8),
            }
        )
    print("sim", p, [round(a["mean_abs"], 1) for a in sims[-5:]])
write("simulation", sims)
# A constrained, purely synthetic piece distribution. Count and allocation use other sheets only.
count_hat = pred(x, np.array(list(map(len, v))))
trials = []
for how in ("equal", "height3", "training_quantiles"):
    for i, t in enumerate(r):
        n = max(1, round(count_hat[i]))
        hs = np.sort(h[i])[-n:].astype(float)
        if how == "equal":
            w = np.ones(n)
        elif how == "height3":
            w = hs**3
        else:
            w = np.quantile(
                np.concatenate([v[j] for j in range(len(r)) if s[j] != s[i]]),
                (np.arange(n) + 0.5) / n,
            )
        # use original canopy plot forecast for every distributional test
        alloc = w / w.sum() * allpred["canopy"][i]
        est = hist(alloc)
        ref = hist(v[i])
        trials.append(
            dict(
                plot=t["plot"],
                sheet=s[i],
                method=how,
                count=len(w),
                true_count=len(v[i]),
                abs_m3=sum(abs(est - ref)),
                tv=0.5 * sum(abs(est / alloc.sum() - ref / ref.sum())),
                **{
                    q + str(j): w[j]
                    for q, w in [("true_m3_", ref), ("est_m3_", est)]
                    for j in range(3)
                },
            )
        )
    z = trials[-len(r) :]
    print(
        how,
        sum(t["count"] for t in z),
        round(100 * sum(t["abs_m3"] for t in z) / sum(y), 1),
        round(100 * np.mean([t["tv"] for t in z]), 1),
    )
write("constrained", trials)
