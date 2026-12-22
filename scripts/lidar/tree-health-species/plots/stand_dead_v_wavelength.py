"""How each Sentinel-2 measure tracks the dead share of a plot's standing wood, and whether the link survives checks: other stand traits, single areas dropped, ecological zone."""

import workdir  # noqa: F401  moves to TREE_WORK

import numpy as np
from scipy.stats import rankdata, spearmanr
from stand_table import *
from collections import Counter

bec = np.array([M[r["s"]]["bec"] for r in R])
T = []
for r in R:
    t = V[r["s"]]
    lv = [a for a in t if not a[0]]
    big = np.percentile([np.sqrt(a[3]) for a in t], 50) ** 2
    can = [a for a in t if a[3] >= 0.6 * np.percentile([b[3] for b in lv], 90)]
    T.append(
        (
            np.percentile([a[3] for a in lv], 90),
            len(t),
            sum((a[1] for a in can if a[0])) / max(1e-09, sum((a[1] for a in can))),
        )
    )
T = np.array(T)
J = K.index("summer_NDMI")
v = X[:, J]


def pc(a, b, C):
    a, b = (rankdata(a), rankdata(b))
    Z = np.c_[np.ones(len(a)), *[rankdata(c) for c in C]]
    e = lambda q: q - Z @ np.linalg.lstsq(Z, q, rcond=None)[0]
    return np.corrcoef(e(a), e(b))[0, 1]


I = np.nonzero(pg)[0]
print("PG plots", len(I), "areas", len(set(g[I])), "sizes", Counter(g[I].tolist()).most_common())
print(
    "NDMI v dead share",
    round(spearmanr(v[I], y[I])[0], 2),
    "| given broadleaf, height, stem count",
    round(pc(v[I], y[I], [bl[I], T[I, 0], T[I, 1]]), 2),
    "| height alone v dead",
    round(spearmanr(T[I, 0], y[I])[0], 2),
    "stems v dead",
    round(spearmanr(T[I, 1], y[I])[0], 2),
    "| canopy-size dead share",
    round(spearmanr(v[I], T[I, 2])[0], 2),
)
A = sorted(set(g[I]))
m = lambda q: np.array([q[I][g[I] == a].mean() for a in A])
print("one value per area", len(A), round(spearmanr(m(v), m(y))[0], 2))
print("leave one area out", [round(spearmanr(v[I][g[I] != a], y[I][g[I] != a])[0], 2) for a in A])
w = [
    (a, round(spearmanr(v[I][g[I] == a], y[I][g[I] == a])[0], 2), int((g[I] == a).sum()))
    for a in A
    if (g[I] == a).sum() >= 5
]
print("inside single areas", w)
r0 = np.random.default_rng(0)
bs = [
    spearmanr(v[q], y[q])[0]
    for _ in range(2000)
    for q in [np.concatenate([I[g[I] == a] for a in r0.choice(A, len(A))])]
]
print("area bootstrap 95%", np.nanpercentile(bs, [2.5, 97.5]).round(2))
for b in ("SBS", "ESSF", "IDF", "ICH", "BWBS", "MS", "CWH"):
    k = bec == b
    if k.sum() >= 6:
        print(
            "zone",
            b,
            k.sum(),
            "plots, NDMI v dead",
            round(spearmanr(v[k], y[k])[0], 2),
            "canopy dead",
            round(spearmanr(v[k], T[k, 2])[0], 2),
            "| outside PG only",
            (k & ~pg).sum(),
            round(spearmanr(v[k & ~pg], y[k & ~pg])[0], 2) if (k & ~pg).sum() > 5 else "",
        )
print(
    "all BC, canopy-size dead share v NDMI",
    round(spearmanr(v, T[:, 2])[0], 2),
    "rank within zone",
    round(pc(v, T[:, 2], [(bec == b).astype(float) for b in set(bec)]), 2),
)
dm = Counter()
for q in pickle.load(open("visit.pkl", "rb")):
    if (
        q["SITE_IDENTIFIER"] in {R[i]["s"] for i in I}
        and q["LV_D"] == "D"
        and (q["S_F"] == "S")
        and (f(q["DBH"]) >= 12.5)
    ):
        dm[q["SPECIES"], q["DAM_AGNA"]] += 1
print("PG dead, species and recorded cause", dm.most_common(10))
for i in I[np.argsort(-y[I])]:
    print(
        R[i]["s"],
        bec[i],
        "area",
        g[i],
        yr[i],
        "dead",
        round(y[i], 2),
        "canopy dead",
        round(T[i, 2], 2),
        "NDMI",
        round(v[i], 3),
        "ht",
        round(T[i, 0]),
        "broadleaf",
        round(bl[i], 2),
    )
for t in (0.15, 0.2, 0.25, 0.3):
    k = v[I] < t
    print(
        "NDMI <",
        t,
        k.sum(),
        "plots, mean dead",
        y[I][k].mean().round(2) if k.any() else "",
        ">=25% dead",
        (y[I][k] >= 0.25).sum(),
        "of",
        (y[I] >= 0.25).sum(),
    )
print("\n--- within ecological zone")
zz = [(bec == b).astype(float) for b in set(bec)]
o = ~pg


def boot(mask):
    I = np.nonzero(mask)[0]
    A = sorted(set(g[I]))
    q0 = np.random.default_rng(1)
    z = []
    for _ in range(600):
        q = np.concatenate([I[g[I] == a] for a in q0.choice(A, len(A))])
        z.append(pc(v[q], T[q, 2], [c[q] for c in zz if 0 < c[q].sum()]))
    return (
        round(pc(v[I], T[I, 2], [c[I] for c in zz if c[I].any()]), 2),
        np.nanpercentile(z, [2.5, 97.5]).round(2),
        len(I),
        len(A),
    )


print("NDMI v canopy-size dead share, all BC", boot(np.ones(len(y), bool)), "| outside Prince George", boot(o))
for n in ("NDVI", "NDRE", "NDMI", "NBR", "red_green", "TCW", "swir22"):
    w = X[:, K.index("summer_" + n)]
    print(
        n,
        "PG",
        round(spearmanr(w[I], T[I, 2])[0], 2),
        "rest of BC within zone",
        round(pc(w[o], T[o, 2], [c[o] for c in zz if c[o].any()]), 2),
    )
k = v[I] < 0.35
print("PG NDMI<.35 flags", k.sum(), "really >=25% dead", (y[I][k] >= 0.25).sum(), "of", (y[I] >= 0.25).sum())
