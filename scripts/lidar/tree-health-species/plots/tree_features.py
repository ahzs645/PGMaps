"""One row per field tree SCATR matched (as-recorded positions, gt_score.py's rule): features from that instance's own returns."""

import workdir  # noqa: F401  moves to TREE_WORK

import csv
import glob
import json
from multiprocessing import Pool
import numpy as np, laspy
from scipy.spatial import ConvexHull
import gt_score as S

W = 1e-09


def tree(x, y, z, h, rn, nr, I, ig, ic):
    f = {}
    H = h.max()
    f["height"] = H
    f["returns"] = len(h)
    t = np.argmax(h)
    r = np.hypot(
        x - np.median(x[h > H * 0.5]) if (h > H * 0.5).sum() > 4 else x - x[t],
        y - (np.median(y[h > H * 0.5]) if (h > H * 0.5).sum() > 4 else y[t]),
    )
    q = h / H
    for p in (5, 10, 25, 50, 75, 90):
        f[f"zq{p}"] = np.percentile(q, p)
    f["zsd"] = q.std()
    f["zskew"] = ((q - q.mean()) ** 3).mean() / (q.std() ** 3 + W)
    f["zkurt"] = ((q - q.mean()) ** 4).mean() / (q.std() ** 4 + W)
    n = np.histogram(q, np.linspace(0, 1, 11))[0] / len(q)
    for i, v in enumerate(n):
        f[f"band{i}"] = v
    f["entropy"] = -(n[n > 0] * np.log(n[n > 0])).sum()
    d = H - h
    R = []
    for a, b in ((0, 1), (1, 2), (2, 4), (4, 6), (6, 10)):
        k = (d >= a) & (d < b)
        v = np.percentile(r[k], 90) if k.sum() >= 3 else np.nan
        R.append(v)
        f[f"r_{a}_{b}"] = v
        f[f"share_{a}_{b}"] = k.mean()
    f["taper"] = (R[2] - R[0]) / 3 if np.isfinite(R[0]) and np.isfinite(R[2]) else np.nan
    up = h > H * 0.5
    try:
        A = ConvexHull(np.c_[x[up], y[up]]).volume
    except Exception:
        A = np.nan
    f["area"] = A
    f["width"] = 2 * np.sqrt(A / np.pi) if A == A else np.nan
    f["width_h"] = f["width"] / H if A == A else np.nan
    try:
        V = ConvexHull(np.c_[x[up], y[up], h[up]]).volume
    except Exception:
        V = np.nan
    f["vol_fill"] = V / (A * H * 0.5) if A == A and A > 0 else np.nan
    f["dens3"] = up.sum() / V if V == V and V > 0 else np.nan
    f["lin"] = f["plan"] = f["sph"] = np.nan
    if up.sum() > 3:
        e = np.linalg.eigvalsh(np.cov(np.c_[x, y, h][up].T))[::-1]
        e = np.maximum(e, W)
        f["lin"] = (e[0] - e[1]) / e[0]
        f["plan"] = (e[1] - e[2]) / e[0]
        f["sph"] = e[2] / e[0]
    F = rn == 1
    f["p_single"] = (nr == 1).mean()
    f["p_first"] = F.mean()
    f["nr_mean"] = nr[F].mean() if F.any() else np.nan
    f["p_last"] = (rn == nr).mean()
    f["p_3plus"] = (nr >= 3).mean()
    f["depth_first"] = (d[F] / H).mean() if F.any() else np.nan
    f["depth_later"] = (d[~F] / H).mean() if (~F).any() else np.nan
    g = {}
    J = I / ig
    C = I / ic
    for n_, k in (("all", np.ones(len(h), bool)), ("first", F), ("single", nr == 1), ("top", d < 2), ("later", ~F)):
        if k.sum() >= 3:
            for nm, v in (("g", J), ("c", C)):
                g[f"i{nm}_{n_}"] = np.median(v[k])
            g[f"icv_{n_}"] = I[k].std() / (I[k].mean() + W)
        else:
            for nm in ("ig_", "ic_", "icv_"):
                g[nm + n_] = np.nan
    g["i_q10"] = np.percentile(C, 10)
    g["i_q90"] = np.percentile(C, 90)
    return (f, g)


def one(s):
    m = json.load(open(f"field/{s}.json"))
    las = laspy.read(f"plots/{s}.laz")
    x, y, h = S.normalise(las)
    z = np.asarray(las.z)
    lab = np.load(f"labels/{s}.npz")["labels"].astype(int)
    assert len(lab) == len(x)
    R = float(m["radius"])
    cx, cy = (m["centre_x"], m["centre_y"])
    keep = (lab > 0) & (h >= 2)
    ix = np.nonzero(keep)[0]
    o = ix[np.lexsort((-h[ix], lab[ix]))]
    first = np.r_[True, lab[o][1:] != lab[o][:-1]]
    t = o[first]
    det = np.c_[x[t], y[t], h[t]]
    L = lab[t]
    k = (det[:, 2] >= 5) & (np.hypot(det[:, 0] - cx, det[:, 1] - cy) <= R + 3)
    det, L = (det[k], L[k])
    F = [
        q
        for q in csv.DictReader(open(f"field/{s}.csv"))
        if q["height"] and float(q["height"]) >= 5 and (np.hypot(float(q["x"]) - cx, float(q["y"]) - cy) <= R + 0.05)
    ]
    fx = np.array([[float(q["x"]), float(q["y"]), float(q["height"])] for q in F])
    a, b = S.match(fx, det)
    rn, nr = (np.asarray(las.return_number).astype(int), np.asarray(las.number_of_returns).astype(int))
    I = np.asarray(las.intensity).astype(float)
    c = np.asarray(las.classification)
    gs = (c == 2) & (nr == 1)
    ig = np.median(I[gs]) if gs.sum() > 50 else np.median(I[c == 2])
    ic = np.median(I[(h > 2) & (rn == 1)])
    gt = np.asarray(las.gps_time)
    day = None
    if np.median(gt) > 10000000.0:
        import datetime

        day = str(
            (datetime.datetime(1980, 1, 6) + datetime.timedelta(seconds=1000000000.0 + float(np.median(gt)))).date()
        )
    rows = []
    for i, j in zip(a, b):
        k = np.nonzero((lab == L[j]) & (h >= 2) & ~np.isin(c, (7, 18)))[0]
        if len(k) < 10:
            continue
        f, g = tree(x[k], y[k], z[k], h[k], rn[k], nr[k], I[k], ig, ic)
        q = F[i]
        rows.append(
            dict(
                site=s,
                tree=q["tree"],
                species=q["species"],
                dbh=q["dbh"],
                cc=q["crown_class"],
                fh=q["height"],
                broken=q["broken_top"],
                off=float(np.hypot(*fx[i, :2] - det[j, :2])),
                bec=m["bec"],
                tsa=m["tsa"],
                gap=m["lidar_gap"],
                lon=m["lon"],
                lat=m["lat"],
                year=m["tiles"][0]["year"],
                day=day,
                s=f,
                i=g,
            )
        )
    return (s, len(F), len(a), rows)


if __name__ == "__main__":
    sites = sorted((p[-11:-4] for p in glob.glob("labels/*.npz")))
    with Pool(4) as p:
        R = p.map(one, sites, chunksize=2)
    json.dump([r for q in R for r in q[3]], open("trees.json", "w"))
    print(
        len(sites),
        "plots, field",
        sum((q[1] for q in R)),
        "matched",
        sum((q[2] for q in R)),
        "with features",
        sum((len(q[3]) for q in R)),
    )
    print({r["site"]: r["day"] for q in R for r in q[3][:1]})
