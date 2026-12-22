"""Tables from conifer_broadleaf.py."""

import workdir  # noqa: F401  moves to TREE_WORK

import pickle, numpy as np
from collections import Counter

O, y, B, pg, area, site, R = pickle.load(open("reg.pkl", "rb"))
I = np.nonzero(pg)[0]
yy, bb, ar, st = (y[I], B[I], area[I], site[I])
EXP = ["spruce", "fir", "pine", "Douglas-fir", "aspen/poplar", "birch"]
ua = np.unique(ar)
J = {a: np.nonzero(ar == a)[0] for a in ua}
rng = np.random.default_rng(0)
bs = [np.concatenate([J[a] for a in rng.choice(ua, len(ua))]) for _ in range(1000)]
ci = lambda d: np.percentile([d[i].mean() for i in bs], [2.5, 97.5]).round(3)


def pr(n, only=None):
    q = O[n]
    g = [k for k in q if only is None or k in only]
    M = np.array([q[k][I] for k in g]).T
    return (np.array(g, object)[M.argmax(1)], M.max(1) / np.maximum(M.sum(1), 1e-09))


print(len(I), "trees", len(set(st)), "plots", len(ua), "areas")
for n in ("c/b LiDAR", "c/b LiDAR+sat", "c/b LiDAR+sat, PG only"):
    p, s = pr(n)
    print(
        "\n" + n,
        "right",
        round((p == bb).mean(), 3),
        ci(p == bb),
        {(a, b): int(((bb == a) & (p == b)).sum()) for a in ("conifer", "broadleaf") for b in ("conifer", "broadleaf")},
        "found b",
        round((p == bb)[bb == "broadleaf"].mean(), 2),
        "found c",
        round((p == bb)[bb == "conifer"].mean(), 2),
        "said b right",
        round((bb == p)[p == "broadleaf"].mean(), 2),
        "said c right",
        round((bb == p)[p == "conifer"].mean(), 2),
    )
p, s = pr("c/b LiDAR+sat")
sp = np.array([R[i]["species"] for i in I])
db = np.array([float(R[i]["dbh"] or 0) for i in I])
cc = np.array([R[i]["cc"] for i in I])
print("by species", {k: (int((sp == k).sum()), round((p == bb)[sp == k].mean(), 2)) for k in sorted(set(sp))})
for a, b in ((0, 12.5), (12.5, 17.5), (17.5, 25), (25, 35), (35, 999)):
    k = (db >= a) & (db < b)
    print(
        " dbh",
        a,
        b,
        int(k.sum()),
        "right",
        round((p == bb)[k].mean(), 3),
        "broadleaf",
        int((k & (bb == "broadleaf")).sum()),
        "found",
        round((p == bb)[k & (bb == "broadleaf")].mean(), 2),
    )
for a, b in ((0.5, 0.6), (0.6, 0.7), (0.7, 0.8), (0.8, 0.9), (0.9, 1.01)):
    k = (s >= a) & (s < b)
    print(" confidence", a, b, int(k.sum()), "right", round((p == bb)[k].mean(), 3))
t = [
    (
        q,
        int((st == q).sum()),
        round((bb[st == q] == "broadleaf").mean(), 2),
        round((p[st == q] == "broadleaf").mean(), 2),
    )
    for q in np.unique(st)
]
d = np.array([abs(a[2] - a[3]) for a in t])
print(
    "plot broadleaf share: mean abs error",
    d.mean().round(3),
    "max",
    d.max(),
    "plots with any broadleaf",
    sum((a[2] > 0 for a in t)),
)
print(sorted(t, key=lambda a: -abs(a[2] - a[3]))[:6])
print("errors by plot", Counter(st[p != bb]).most_common(5))
cl = np.array([R[i]["off"] <= 2 for i in I])
print("matches within 2 m", int(cl.sum()), round((p == bb)[cl].mean(), 3))
print("\nSPECIES; always spruce", round((yy == "spruce").mean(), 3))
keep = {}


def rep(n, p):
    keep[n] = p
    ok = p == yy
    m = lambda v: np.where((v == "spruce") | (v == "fir"), "spruce/fir", v)
    five = m(p) == m(yy)
    print(
        f"{n:44s} right {ok.mean():.3f} {ci(ok)} mean-group {np.mean([ok[yy == g].mean() for g in EXP]):.3f} | spruce+fir merged {five.mean():.3f}",
        {
            g: (round(ok[yy == g].mean(), 2), round((yy[p == g] == g).mean(), 2) if (p == g).any() else None)
            for g in EXP
        },
    )


rep("ten groups, all BC", pr("ten groups, all BC")[0])
rep("ten groups, choices cut to six", pr("ten groups, all BC", EXP)[0])
for n in O:
    if n[:3] == "six":
        rep(n, pr(n)[0])
q = O["c/b LiDAR+sat"]
bl = (q["broadleaf"] > q["conifer"])[I]
a, _ = pr("six + satellite", ["aspen/poplar", "birch"])
b, _ = pr("six + satellite", EXP[:4])
rep("two steps: c/b first, then species", np.where(bl, a, b))
base = keep["ten groups, all BC"] == yy
for n in keep:
    print("  vs ten groups:", n, round(((keep[n] == yy) * 1.0 - base).mean(), 3), ci((keep[n] == yy) * 1.0 - base))
n = "six + satellite"
p, s = pr(n)
print("\nconfusion", n)
[print(f"{g:13s}", {h: int(((yy == g) & (p == h)).sum()) for h in EXP}) for g in EXP]
for a in (0.3, 0.4, 0.5, 0.6, 0.7):
    k = s >= a
    print("  confidence >=", a, f"{k.mean():.0%} of trees, right {(p == yy)[k].mean():.2f}")
m = lambda v: np.where((v == "spruce") | (v == "fir"), "spruce/fir", v)
print("always spruce/fir", round((m(yy) == "spruce/fir").mean(), 3))
p5 = m(p)
print(
    "five groups found/right",
    {
        g: (int((m(yy) == g).sum()), round((p5 == g)[m(yy) == g].mean(), 2), round((m(yy) == g)[p5 == g].mean(), 2))
        for g in ("spruce/fir", "pine", "Douglas-fir", "aspen/poplar", "birch")
    },
)
