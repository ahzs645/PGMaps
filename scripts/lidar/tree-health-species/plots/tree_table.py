"""Field-known trees as arrays: species group, LiDAR shape and brightness, zone, VRI, and which 10 km area each is in."""

import workdir  # noqa: F401  moves to TREE_WORK

import json
import warnings
import numpy as np
from scipy.sparse.csgraph import connected_components

warnings.filterwarnings("ignore")
G = {
    "PL": "pine",
    "PW": "pine",
    "PY": "pine",
    "SW": "spruce",
    "SE": "spruce",
    "SX": "spruce",
    "SB": "spruce",
    "SS": "spruce",
    "BL": "fir",
    "BA": "fir",
    "BG": "fir",
    "FD": "Douglas-fir",
    "HW": "hemlock",
    "HM": "hemlock",
    "CW": "cedar",
    "YC": "cedar",
    "LW": "larch",
    "LT": "larch",
    "AT": "aspen/poplar",
    "AC": "aspen/poplar",
    "EP": "birch",
    "DR": "alder",
}
BR = {"aspen/poplar", "birch", "alder"}
V = {
    "P": "pine",
    "S": "spruce",
    "B": "fir",
    "F": "Douglas-fir",
    "H": "hemlock",
    "C": "cedar",
    "Y": "cedar",
    "L": "larch",
}


def grp(c):
    c = (c or "")[:2]
    return G.get(c) or V.get(c[:1]) if c[:1] != "D" else "alder"


R = [r for r in json.load(open("trees_aligned.json")) if r["conf"]]
al = len(R)
R = [r for r in R if grp(r["species"])]
print("matched trees", al, "in the ten groups", len(R), "plots", len({r["site"] for r in R}))
y = np.array([grp(r["species"]) for r in R])
C = sorted(set(y), key=lambda c: -(y == c).sum())
site = np.array([r["site"] for r in R])
tsa = np.array([r["tsa"] for r in R])
ks, ki = (list(R[0]["s"]), list(R[0]["i"]))
Xs = np.array([[r["s"][k] for k in ks] for r in R], float)
Xi = np.array([[r["i"][k] for k in ki] for r in R], float)
Xs[~np.isfinite(Xs)] = np.nan
Xi[~np.isfinite(Xi)] = np.nan
becs = sorted({r["bec"] for r in R})
Xb = np.array([[r["bec"] == b for b in becs] for r in R], float)
vri = json.load(open("vri.json"))
Xv = np.zeros((len(R), len(C)))
lead = []
for i, r in enumerate(R):
    p = vri[r["site"]][0]
    for k in range(1, 7):
        g = grp(p[f"SPECIES_CD_{k}"])
        if g in C:
            Xv[i, C.index(g)] += p[f"SPECIES_PCT_{k}"] or 0
    lead.append(grp(p["SPECIES_CD_1"]) or "")
lead = np.array(lead)
us = np.unique(site)
LL = {r["site"]: (r["lon"], r["lat"]) for r in R}
P = np.radians([LL[s] for s in us])
x = 6371 * P[:, 0] * np.cos(P[:, 1].mean())
d = np.hypot(x[:, None] - x[None], 6371 * (P[:, 1][:, None] - P[:, 1][None]))
cl = dict(zip(us, connected_components(d < 10, directed=False)[1]))
area = np.array([cl[s] for s in site])
print("separate areas (10 km apart)", len(set(area)), "regions", len(set(tsa)))
