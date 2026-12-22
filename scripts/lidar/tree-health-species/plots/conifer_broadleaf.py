"""Prince George: conifer/broadleaf in detail, and species with only the trees expected in the region. Lined-up plots, each area held out, 3 seeds averaged."""

import workdir  # noqa: F401  moves to TREE_WORK

import pickle
from multiprocessing import Pool
from sklearn.ensemble import ExtraTreesClassifier
from satellite_features import *

pick = [
    "summer_tndvi",
    "summer_tnir",
    "summer_ts1",
    "summer_tndmi",
    "spring_tndvi",
    "late_tndvi",
    "fall_tndvi",
    "d_spring_tndvi",
    "d_late_tndvi",
    "d_late_tnir",
]
c = Xt[:, [tn.index(k) for k in pick]]
B = con(y)
pg = tsa == "Prince George TSA"
EXP = ["spruce", "fir", "pine", "Douglas-fir", "aspen/poplar", "birch"]
ex = np.isin(y, EXP)
inl = np.isin([r["bec"] for r in R], ["SBS", "ESSF", "BWBS", "SBPS", "ICH", "IDF"])
L = np.c_[Xs, Xi]
Ls = np.c_[L, c]
LV = np.c_[L, c, Xb, Xv]
V = {
    "ten groups, all BC": (L, None),
    "six expected, all BC trees of those": (L, ex),
    "six, interior zones only": (L, ex & inl),
    "six, Prince George plots only": (L, ex & pg),
    "six + satellite": (Ls, ex),
    "six + satellite, PG only": (Ls, ex & pg),
    "six + satellite + VRI + zone": (LV, ex),
    "c/b LiDAR": (L, None),
    "c/b LiDAR+sat": (Ls, None),
    "c/b LiDAR+sat, PG only": (Ls, pg),
}
pa = np.unique(area[pg])


def job(a):
    n, f, s = a
    X, k = V[n]
    t = B if n[:3] == "c/b" else y
    te = (area == f) & pg
    tr = (area != f) & (np.ones(len(y), bool) if k is None else k)
    m = ExtraTreesClassifier(200, min_samples_leaf=3, class_weight="balanced_subsample", random_state=s, n_jobs=1).fit(
        X[tr], t[tr]
    )
    return (n, np.nonzero(te)[0], m.classes_, m.predict_proba(X[te]))


if __name__ == "__main__":
    O = {}
    with Pool(4) as P:
        for n, i, cl, p in P.imap_unordered(job, [(n, f, s) for n in V for f in pa for s in range(3)]):
            q = O.setdefault(n, {})
            for j, g in enumerate(cl):
                q.setdefault(g, np.zeros(len(y)))[i] += p[:, j] / 3
    pickle.dump(
        (
            O,
            y,
            B,
            pg,
            area,
            site,
            [{k: r[k] for k in ("site", "tree", "species", "dbh", "cc", "fh", "bec", "off", "near")} for r in R],
        ),
        open("reg.pkl", "wb"),
    )
