"""Compare model discrepancies, naive species controls and disagreement by hectare."""

import numpy as np

from common import area, col, folds, ids, plots, read, save, strcol, y

ha = read("Gaffney-hectares")
algs = read("blocks", "result")
rows = []
for a in ha:
    m = {r["method"]: float(r["m3"]) for r in algs if r["cell"] == a["cell"]}
    assert abs(m["canopy"] - float(a["canopy_net_m3"])) < 1.0e-6
    rows.append(
        {
            "cell": a["cell"],
            "x": a["easting_sw"],
            "y": a["northing_sw"],
            "vri": float(a["vri_live_m3"]),
            "canopy": m["canopy"],
            "raw": m["wb05_raw"],
            "blend": m["raw-share-0.25"],
            "gap": float(a["vri_live_m3"]) - m["raw-share-0.25"],
            "change": m["raw-share-0.25"] - m["canopy"],
        }
    )
assert len(rows) == len({r["cell"] for r in rows}) == 30
print("vri", sum(t["vri"] for t in rows))
save("hectares", sorted(rows, key=lambda r: -abs(r["gap"])))
old = [
    r
    for r in read("basal-shares", "result")
    if r["fold"] == "sheet" and r["model"] == "pooled"
]
s = col(old, "observed").reshape(-1, 4)
assert np.allclose(s.sum(axis=1), 1) and np.array_equal(strcol(old, "site")[::4], ids)
rows = []
for k, fold in folds.items():
    a = np.array([s[fold != j].mean(axis=0) for j in fold])
    rows.append(
        {
            "fold": k,
            "correct": sum(a.argmax(axis=1) == s.argmax(axis=1)),
            "tv": 50 * np.abs(a - s).sum(axis=1).mean(),
        }
    )
save("mean-share", rows)
for k in ("base", "column"):
    a = [t for t in read("rescue", "result") if t["method"] == k]
    print(
        k, {u: col(a, u).mean() for u in ["matched", "near", "extra", "f1", "resolved"]}
    )
a = [t for t in read("air-matches", "result") if t["method"] == "base"]
print("seconds", col(a, "seconds_for_six").sum())
print(
    "total area",
    area.sum(),
    "stem list minus compiled",
    [
        (k, round(val, 4))
        for k, val in zip(ids, (col(plots, "standing_vol") - y) * area)
        if abs(val) > 0.001
    ],
)
