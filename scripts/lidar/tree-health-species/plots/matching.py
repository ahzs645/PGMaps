"""How much of each score survives a wrong (rotated) stem map, by matching distance; and which plots are demonstrably lined up."""

import workdir  # noqa: F401  moves to TREE_WORK

import csv
import glob
import json
import pickle
from multiprocessing import Pool
import numpy as np, laspy
from scipy.optimize import linear_sum_assignment
import gt_score as S


def match(f, d, r):
    if not len(f) or not len(d):
        return (np.zeros(0, int), np.zeros(0, int), np.zeros(0))
    D = np.hypot(f[:, None, 0] - d[None, :, 0], f[:, None, 1] - d[None, :, 1])
    ok = (D <= r) & (np.abs(f[:, None, 2] - d[None, :, 2]) <= np.maximum(3, 0.25 * f[:, 2])[:, None])
    C = np.where(ok, D - 1000.0, 0)
    a, b = linear_sum_assignment(C)
    k = ok[a, b]
    return (a[k], b[k], D[a[k], b[k]])


def one(s):
    m = json.load(open(f"field/{s}.json"))
    las = laspy.read(f"plots/{s}.laz")
    x, y, h = S.normalise(las)
    lab = np.load(f"labels/{s}.npz")["labels"].astype(int)
    R = float(m["radius"])
    c = np.array([m["centre_x"], m["centre_y"]])
    ix = np.nonzero((lab > 0) & (h >= 2))[0]
    o = ix[np.lexsort((-h[ix], lab[ix]))]
    t = o[np.r_[True, lab[o][1:] != lab[o][:-1]]]
    det = np.c_[x[t], y[t], h[t]]
    det = det[(det[:, 2] >= 5) & (np.hypot(*(det[:, :2] - c).T) <= R + 3)]
    F = [
        q
        for q in csv.DictReader(open(f"field/{s}.csv"))
        if q["height"]
        and float(q["height"]) >= 5
        and (np.hypot(float(q["x"]) - c[0], float(q["y"]) - c[1]) <= R + 0.05)
    ]
    f = np.array([[float(q["x"]), float(q["y"]), float(q["height"])] for q in F])
    n = int(2 * (R + 22) / 0.5)
    g = np.zeros((n, n))
    i = ((x - c[0] + R + 22) / 0.5).astype(int)
    j = ((y - c[1] + R + 22) / 0.5).astype(int)
    k = (i >= 0) & (i < n) & (j >= 0) & (j < n)
    np.maximum.at(g, (j[k], i[k]), h[k])
    from scipy.ndimage import maximum_filter

    g = maximum_filter(g, 3)
    big = np.argsort(-f[:, 2])[: max(12, len(f) // 4)]

    def fit(p):
        u = ((p[:, 0] - c[0] + R + 22) / 0.5).astype(int).clip(0, n - 1)
        v = ((p[:, 1] - c[1] + R + 22) / 0.5).astype(int).clip(0, n - 1)
        return np.median(np.abs(g[v, u] - p[:, 2]))

    A = [0] + list(range(15, 346, 15))
    out = {
        "site": s,
        "gap": m["lidar_gap"],
        "pg": "Prince George" in m["tsa"],
        "n": len(f),
        "det": len(det),
        "ha": np.pi * R * R / 10000.0,
    }
    fits = []
    for a in A:
        q = np.radians(a)
        r = f.copy()
        r[:, :2] = (f[:, :2] - c) @ np.array([[np.cos(q), np.sin(q)], [-np.sin(q), np.cos(q)]]) + c
        fits.append(fit(r[big]))
        for rad in (1, 1.5, 2, 3):
            out.setdefault(rad, []).append(len(match(r, det, rad)[0]))
    out["fit"] = fits
    best = []
    for a in A[::2]:
        q = np.radians(a)
        r = f.copy()
        r[:, :2] = (f[:, :2] - c) @ np.array([[np.cos(q), np.sin(q)], [-np.sin(q), np.cos(q)]]) + c
        B = (9000000000.0, 0, 0)
        for dx in np.arange(-10, 10.1, 1):
            for dy in np.arange(-10, 10.1, 1):
                w = r[big].copy()
                w[:, 0] += dx
                w[:, 1] += dy
                v = fit(w) + 0.02 * np.hypot(dx, dy)
                B = min(B, (v, dx, dy))
        best.append(B)
    out["best"] = best
    return out


if __name__ == "__main__":
    with Pool(4) as P:
        Q = P.map(one, sorted((p[-11:-4] for p in glob.glob("labels/*.npz"))), chunksize=3)
    pickle.dump(Q, open("chance2.pkl", "wb"))
    N = [q for q in Q if q["gap"] > 1]
    for t, L in (("all new", N), ("PG new", [q for q in N if q["pg"]]), ("PG tested", [q for q in Q if q["gap"] <= 1])):
        n = sum((q["n"] for q in L))
        print(t, len(L), "plots, stems/ha", round(n / sum((q["ha"] for q in L))))
        for r in (1, 1.5, 2, 3):
            print(
                f"   within {r} m: true {sum((q[r][0] for q in L)) / n:.3f}  rotated {sum((np.mean(q[r][1:]) for q in L)) / n:.3f}"
            )
    rk = np.array([(np.array(q["fit"][1:]) < q["fit"][0]).mean() for q in N])
    print(
        "canopy-height fit at the tall stems: share of rotations that fit better than the true position; plots <5%",
        (rk < 0.05).sum(),
        "<20%",
        (rk < 0.2).sum(),
        ">50%",
        (rk > 0.5).sum(),
        "of",
        len(N),
    )
    r2 = np.array([np.argmin([b[0] for b in q["best"]]) == 0 for q in N])
    d = [np.hypot(*q["best"][0][1:]) for q in N]
    print(
        "true orientation is best of 12 once shifts to 10 m allowed:",
        r2.sum(),
        "of",
        len(N),
        "(chance ~",
        len(N) // 12,
        ") shift there median",
        np.median([a for a, b in zip(d, r2) if b]),
        "all",
        np.percentile(d, [25, 50, 75]),
    )
