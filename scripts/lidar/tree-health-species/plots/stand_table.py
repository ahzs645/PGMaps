"""Do Sentinel-2 infrared bands show how much of a plot's standing wood is dead? Plot level, whole 10 km areas held out."""

import workdir  # noqa: F401  moves to TREE_WORK

import json, glob, pickle, os, numpy as np
from collections import defaultdict
from scipy.sparse.csgraph import connected_components

M = {f[-12:-5]: json.load(open(f)) for f in glob.glob("field/*.json")}
V = defaultdict(list)
f = lambda v: float(v) if v else 0.0
for q in pickle.load(open("visit.pkl", "rb")):
    if q["S_F"] == "S" and f(q["DBH"]) >= 7.5:
        V[q["SITE_IDENTIFIER"]].append(
            (q["LV_D"] == "D", f(q["DBH"]) ** 2 * max(f(q["TREE_WT"]), 1e-09), q["SPECIES"][:2], f(q["HEIGHT"]))
        )
B = ["blue", "green", "red", "nir", "re1", "re2", "re3", "nir08", "swir16", "swir22"]


def idx(b):
    n = lambda p, q: (b[p] - b[q]) / (b[p] + b[q])
    return dict(
        NDVI=n("nir", "red"),
        NDMI=n("nir08", "swir16"),
        NBR=n("nir08", "swir22"),
        NDRE=n("re3", "re1"),
        red_green=b["red"] / b["green"],
        swir_nir=b["swir16"] / b["nir08"],
        TCW=0.1509 * b["blue"]
        + 0.1973 * b["green"]
        + 0.3279 * b["red"]
        + 0.3406 * b["nir08"]
        - 0.7112 * b["swir16"]
        - 0.4572 * b["swir22"],
        red=b["red"],
        swir22=b["swir22"],
        nir=b["nir"],
    )


R = []
for s in sorted(M):
    d = {}
    for w in ("summer", "fall"):
        p = f"sentinel/{s}_{w}.npz"
        if os.path.exists(p):
            z = np.load(p)
            v = (
                np.r_[np.median(z["a10"][:, :, 1:4, 1:4], (0, 2, 3)), np.median(z["a20"][:, :, 1:4, 1:4], (0, 2, 3))]
                / 10000.0
            )
            d.update({w + "_" + k: x for k, x in idx(dict(zip(B, v))).items()})
    if len(d) < 20:
        continue
    t = V[s]
    ba = sum((a[1] for a in t))
    R.append(
        dict(
            s=s,
            dead=sum((a[1] for a in t if a[0])) / ba,
            bl=sum((a[1] for a in t if a[2] in ("AT", "AC", "EP", "DR", "MB"))) / ba,
            yr=int(M[s]["meas_yr"]),
            lon=M[s]["lon"],
            lat=M[s]["lat"],
            pg="Prince George" in M[s]["tsa"],
            d=d,
        )
    )
K = list(R[0]["d"])
X = np.array([[r["d"][k] for k in K] for r in R])
y = np.array([r["dead"] for r in R])
bl = np.array([r["bl"] for r in R])
yr = np.array([r["yr"] for r in R])
pg = np.array([r["pg"] for r in R])
P = np.radians([[r["lon"], r["lat"]] for r in R])
D = np.hypot(6371 * np.cos(P[:, 1].mean()) * (P[:, 0][:, None] - P[:, 0]), 6371 * (P[:, 1][:, None] - P[:, 1]))
g = connected_components(D < 10, directed=False)[1]
