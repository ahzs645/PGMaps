"""Live vs standing dead: match SCATR trees to live AND dead stems on lined-up plots, with a wrong-angle control."""

import workdir  # noqa: F401  moves to TREE_WORK

import glob
import json
import pickle
from multiprocessing import Pool
import numpy as np, laspy
from collections import defaultdict
from pyproj import Transformer, CRS, Geod
from scipy.ndimage import maximum_filter
import matching as C2, tree_features as FE

S = C2.S
match = C2.match
G = Geod(ellps="GRS80")
V = defaultdict(list)
for q in pickle.load(open("visit.pkl", "rb")):
    if q["S_F"] == "S" and q["AZIMUTH"] and q["DISTANCE"] and q["HEIGHT"] and (float(q["HEIGHT"]) >= 5):
        V[q["SITE_IDENTIFIER"]].append(q)


def one(s):
    m = json.load(open(f"field/{s}.json"))
    las = laspy.read(f"plots/{s}.laz")
    x, y, h = S.normalise(las)
    z = np.asarray(las.z)
    lab = np.load(f"labels/{s}.npz")["labels"].astype(int)
    R = float(m["radius"])
    c = np.array([m["centre_x"], m["centre_y"]])
    to = Transformer.from_crs(4326, CRS.from_wkt(m["crs"]), always_xy=True)
    ix = np.nonzero((lab > 0) & (h >= 2))[0]
    o = ix[np.lexsort((-h[ix], lab[ix]))]
    t = o[np.r_[True, lab[o][1:] != lab[o][:-1]]]
    D = np.c_[x[t], y[t], h[t]]
    L = lab[t]
    k = D[:, 2] >= 5
    D, L = (D[k], L[k])
    F = V[s]
    f = []
    for q in F:
        a, b, _ = G.fwd(m["lon"], m["lat"], float(q["AZIMUTH"]), float(q["DISTANCE"]))
        f.append((*to.transform(a, b), float(q["HEIGHT"])))
    f = np.array(f)
    k = np.hypot(*(f[:, :2] - c).T) <= R + 0.05
    F = [q for q, w in zip(F, k) if w]
    f = f[k]
    dead = np.array([q["LV_D"] == "D" for q in F])
    lv = f[~dead]
    W = R + 24
    n = int(2 * W / 0.5)
    g = np.zeros((n, n))
    i = ((x - c[0] + W) / 0.5).astype(int)
    j = ((y - c[1] + W) / 0.5).astype(int)
    k = (i >= 0) & (i < n) & (j >= 0) & (j < n)
    np.maximum.at(g, (j[k], i[k]), h[k])
    g = maximum_filter(g, 3)
    big = np.argsort(-lv[:, 2])[: max(12, len(lv) // 4)]
    dd = np.arange(-10, 10.01, 0.5)
    DX, DY = np.meshgrid(dd, dd)
    ok = np.hypot(DX, DY) <= 10
    DX, DY = (DX[ok], DY[ok])
    B = []
    pos = []
    for a in range(0, 360, 30):
        q = np.radians(a)
        M = np.array([[np.cos(q), np.sin(q)], [-np.sin(q), np.cos(q)]])
        p = (lv[big][:, :2] - c) @ M + c
        u = ((p[:, 0] - c[0] + W + DX[:, None]) / 0.5).astype(int)
        v = ((p[:, 1] - c[1] + W + DY[:, None]) / 0.5).astype(int)
        e = np.median(np.abs(g[v, u] - lv[big][:, 2]), 1) + 0.02 * np.hypot(DX, DY)
        b = e.argmin()
        B.append(e[b])
        r = f.copy()
        r[:, :2] = (f[:, :2] - c) @ M + c + [DX[b], DY[b]]
        pos.append((r, np.array([DX[b], DY[b]])))
    conf = int(np.argmin(B) == 0)
    rn, nr = (np.asarray(las.return_number).astype(int), np.asarray(las.number_of_returns).astype(int))
    I = np.asarray(las.intensity).astype(float)
    cl = np.asarray(las.classification)
    gs = (cl == 2) & (nr == 1)
    ig = np.median(I[gs]) if gs.sum() > 50 else np.median(I[cl == 2])
    ic = np.median(I[(h > 2) & (rn == 1)])
    rows = []
    cnt = []
    cache = {}
    for a_, (r, sh) in enumerate(pos):
        w = np.nonzero(np.hypot(*(D[:, :2] - c - sh).T) <= R + 3)[0]
        a, b, dist = match(r, D[w], 2)
        cnt.append((len(set(a) & set(np.nonzero(dead)[0])), len(a)))
        if a_ not in (0, 4):
            continue
        for i, j, e in zip(a, w[b], dist):
            if j not in cache:
                k = np.nonzero((lab == L[j]) & (h >= 2) & ~np.isin(cl, (7, 18)))[0]
                cache[j] = FE.tree(x[k], y[k], z[k], h[k], rn[k], nr[k], I[k], ig, ic) if len(k) >= 10 else None
            if cache[j] is None:
                continue
            near = (np.hypot(*(r[:, :2] - D[j, :2]).T) <= 3) & (r[:, 2] >= 0.6 * D[j, 2])
            q = F[i]
            fs, gi = cache[j]
            rows.append(
                dict(
                    site=s,
                    rot=a_,
                    conf=conf,
                    dead=int(dead[i]),
                    clear=int((dead[near] == dead[i]).all()),
                    species=q["SPECIES"],
                    dbh=float(q["DBH"] or 0),
                    cc=q["CR_CL"],
                    broken=q["BROKEN_TOP_IND"],
                    src=q["HEIGHT_SOURCE"],
                    fh=float(q["HEIGHT"]),
                    dam=q["DAM_AGNA"],
                    tsa=m["tsa"],
                    gap=m["lidar_gap"],
                    lon=m["lon"],
                    lat=m["lat"],
                    s=fs,
                    i=gi,
                )
            )
    return (
        dict(site=s, conf=conf, nd=int(dead.sum()), nl=int((~dead).sum()), cnt=cnt, pg="Prince George" in m["tsa"]),
        rows,
    )


if __name__ == "__main__":
    with Pool(4) as P:
        Q = P.map(one, sorted((p[-11:-4] for p in glob.glob("labels/*.npz"))), chunksize=2)
    json.dump([r for q in Q for r in q[1]], open("dead.json", "w"))
    for n, A in (
        ("all confirmed", [q[0] for q in Q if q[0]["conf"]]),
        ("PG confirmed", [q[0] for q in Q if q[0]["conf"] and q[0]["pg"]]),
    ):
        nd, nl = (sum((a["nd"] for a in A)), sum((a["nl"] for a in A)))
        t = [a["cnt"] for a in A]
        d0 = sum((c[0][0] for c in t))
        l0 = sum((c[0][1] - c[0][0] for c in t))
        dr = sum((np.mean([v[0] for v in c[1:]]) for c in t))
        lr = sum((np.mean([v[1] - v[0] for v in c[1:]]) for c in t))
        print(
            n,
            len(A),
            "plots; dead",
            nd,
            f"matched {d0 / nd:.2f} wrong angle {dr / nd:.2f} | live",
            nl,
            f"matched {l0 / nl:.2f} wrong angle {lr / nl:.2f}",
        )
