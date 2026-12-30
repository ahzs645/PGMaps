"""Line each stem map up on the canopy (shift <= 10 m, canopy height at the tall stems only), confirm it against 11 wrong orientations given the same freedom, rescore, and rebuild species rows from the lined-up matches."""

import workdir  # noqa: F401  moves to TREE_WORK

import csv
import glob
import json
import pickle
from multiprocessing import Pool
import numpy as np, laspy
from scipy.ndimage import maximum_filter
import matching as C2, tree_features as FE

S = C2.S
match = C2.match


def one(s):
    m = json.load(open(f"field/{s}.json"))
    las = laspy.read(f"plots/{s}.laz")
    x, y, h = S.normalise(las)
    z = np.asarray(las.z)
    lab = np.load(f"labels/{s}.npz")["labels"].astype(int)
    R = float(m["radius"])
    c = np.array([m["centre_x"], m["centre_y"]])
    ix = np.nonzero((lab > 0) & (h >= 2))[0]
    o = ix[np.lexsort((-h[ix], lab[ix]))]
    t = o[np.r_[True, lab[o][1:] != lab[o][:-1]]]
    sc = np.c_[x[t], y[t], h[t]]
    L = lab[t]
    k = sc[:, 2] >= 5
    sc, L = (sc[k], L[k])
    ft = np.array(
        [
            [float(q["x"]), float(q["y"]), float(q["h"])]
            for q in csv.DictReader(open(f"tops/{s}.csv"))
            if float(q["h"]) >= 5
        ]
    ).reshape(-1, 3)
    F = [
        q
        for q in csv.DictReader(open(f"field/{s}.csv"))
        if q["height"]
        and float(q["height"]) >= 5
        and (np.hypot(float(q["x"]) - c[0], float(q["y"]) - c[1]) <= R + 0.05)
    ]
    f = np.array([[float(q["x"]), float(q["y"]), float(q["height"])] for q in F])
    W = R + 24
    n = int(2 * W / 0.5)
    g = np.zeros((n, n))
    i = ((x - c[0] + W) / 0.5).astype(int)
    j = ((y - c[1] + W) / 0.5).astype(int)
    k = (i >= 0) & (i < n) & (j >= 0) & (j < n)
    np.maximum.at(g, (j[k], i[k]), h[k])
    g = maximum_filter(g, 3)
    big = np.argsort(-f[:, 2])[: max(12, len(f) // 4)]
    dd = np.arange(-10, 10.01, 0.5)
    DX, DY = np.meshgrid(dd, dd)
    ok = np.hypot(DX, DY) <= 10
    DX, DY = (DX[ok], DY[ok])
    B = []
    pos = []
    for a in range(0, 360, 30):
        q = np.radians(a)
        r = f.copy()
        r[:, :2] = (f[:, :2] - c) @ np.array([[np.cos(q), np.sin(q)], [-np.sin(q), np.cos(q)]]) + c
        p = r[big]
        u = ((p[:, 0] - c[0] + W + DX[:, None]) / 0.5).astype(int)
        v = ((p[:, 1] - c[1] + W + DY[:, None]) / 0.5).astype(int)
        e = np.median(np.abs(g[v, u] - p[:, 2]), 1) + 0.02 * np.hypot(DX, DY)
        b = e.argmin()
        B.append(e[b])
        r[:, 0] += DX[b]
        r[:, 1] += DY[b]
        pos.append((r, np.array([DX[b], DY[b]])))
    res = {
        "site": s,
        "gap": m["lidar_gap"],
        "pg": "Prince George" in m["tsa"],
        "n": len(f),
        "conf": int(np.argmin(B) == 0),
        "shift": float(np.hypot(*pos[0][1])),
        "cc": [q["crown_class"] for q in F],
    }
    for nm, D in (("SCATR", sc), ("FT", ft)):
        for kind, PS in (("rec", [(f, np.zeros(2))]), ("recrot", None), ("fit", pos[:1]), ("fitrot", pos[1:])):
            if PS is None:
                PS = [
                    (
                        (
                            lambda q: np.c_[
                                (f[:, :2] - c) @ np.array([[np.cos(q), np.sin(q)], [-np.sin(q), np.cos(q)]]) + c,
                                f[:, 2],
                            ]
                        )(np.radians(a)),
                        np.zeros(2),
                    )
                    for a in range(30, 360, 30)
                ]
            for rad in (2, 3):
                H = []
                fp = []
                for r, sh in PS:
                    cc = c + sh
                    d = D[np.hypot(*(D[:, :2] - cc).T) <= R + 3]
                    a, b, _ = match(r, d, rad)
                    H.append(np.isin(np.arange(len(f)), a))
                    un = np.setdiff1d(np.arange(len(d)), b)
                    fp.append((np.hypot(*(d[un, :2] - cc).T) <= R).sum())
                res[nm, kind, rad] = (np.mean(H, 0), float(np.mean(fp)))
    r, sh = pos[0]
    d = np.hypot(*(sc[:, :2] - c - sh).T) <= R + 3
    D, LL = (sc[d], L[d])
    a, b, dist = match(r, D, 3)
    rn, nr = (np.asarray(las.return_number).astype(int), np.asarray(las.number_of_returns).astype(int))
    I = np.asarray(las.intensity).astype(float)
    cl = np.asarray(las.classification)
    gs = (cl == 2) & (nr == 1)
    ig = np.median(I[gs]) if gs.sum() > 50 else np.median(I[cl == 2])
    ic = np.median(I[(h > 2) & (rn == 1)])
    rows = []
    for i, j, e in zip(a, b, dist):
        k = np.nonzero((lab == LL[j]) & (h >= 2) & ~np.isin(cl, (7, 18)))[0]
        if len(k) < 10:
            continue
        fs, g_ = FE.tree(x[k], y[k], z[k], h[k], rn[k], nr[k], I[k], ig, ic)
        q = F[i]
        w = np.hypot(*(r[:, :2] - D[j, :2]).T) <= 3.5
        w &= r[:, 2] >= 0.6 * D[j, 2]
        near = sorted({F[v]["species"] for v in np.nonzero(w)[0]})
        rows.append(
            dict(
                site=s,
                tree=q["tree"],
                species=q["species"],
                dbh=q["dbh"],
                cc=q["crown_class"],
                fh=q["height"],
                off=float(e),
                dh=float(D[j, 2] - r[i, 2]),
                near=near,
                conf=res["conf"],
                bec=m["bec"],
                tsa=m["tsa"],
                gap=m["lidar_gap"],
                lon=m["lon"],
                lat=m["lat"],
                s=fs,
                i=g_,
            )
        )
    return (res, rows)


if __name__ == "__main__":
    with Pool(4) as P:
        Q = P.map(one, sorted((p[-11:-4] for p in glob.glob("labels/*.npz"))), chunksize=2)
    pickle.dump([q[0] for q in Q], open("align.pkl", "wb"))
    json.dump([r for q in Q for r in q[1]], open("trees_aligned.json", "w"))
    A = [q[0] for q in Q]
    print(
        "confirmed new",
        sum((q["conf"] for q in A if q["gap"] > 1)),
        "of 123; PG new",
        sum((q["conf"] for q in A if q["gap"] > 1 and q["pg"])),
        "of 24; old PG",
        sum((q["conf"] for q in A if q["gap"] <= 1)),
        "of 7; shift quartiles",
        np.percentile([q["shift"] for q in A if q["conf"]], [25, 50, 75, 90]).round(1),
    )
    for t, L_ in (
        ("all 123 new", [q for q in A if q["gap"] > 1]),
        ("confirmed new", [q for q in A if q["gap"] > 1 and q["conf"]]),
        ("confirmed PG new", [q for q in A if q["gap"] > 1 and q["conf"] and q["pg"]]),
    ):
        print("\n" + t, len(L_), "plots", sum((q["n"] for q in L_)), "stems")
        for nm in ("SCATR", "FT"):
            for rad in (2, 3):
                o = []
                for kind in ("rec", "recrot", "fit", "fitrot"):
                    H = np.concatenate([q[nm, kind, rad][0] for q in L_])
                    fp = sum((q[nm, kind, rad][1] for q in L_))
                    cc = np.concatenate([q["cc"] for q in L_])
                    re = H.mean()
                    pr = H.sum() / (H.sum() + fp)
                    o.append(
                        f"{kind} R{re:.2f} P{pr:.2f} F{2 * re * pr / (re + pr):.2f} D{H[cc == 'D'].mean():.2f} C{H[cc == 'C'].mean():.2f} I{H[cc == 'I'].mean():.2f} S{H[cc == 'S'].mean():.2f}"
                    )
                print(f" {nm:6s}{rad}m ", " | ".join(o))
