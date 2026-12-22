"""Seasonal Sentinel-2 values at each field-known tree."""

import workdir  # noqa: F401  moves to TREE_WORK

import csv, json, os, numpy as np
from tree_table import *
from pyproj import Transformer, CRS

W = ["spring", "leafout", "summer", "fall", "late"]
con = lambda v: np.array(["broadleaf" if a in BR else "conifer" for a in v])


def feats():
    xy = {}
    out = []
    nm = None
    for s in us:
        m = json.load(open(f"field/{s}.json"))
        xy[s] = (
            {q["tree"]: (float(q["x"]), float(q["y"])) for q in csv.DictReader(open(f"field/{s}.csv"))},
            CRS.from_wkt(m["crs"]) if m["crs"].startswith("PROJ") else CRS(m["crs"]),
        )
    Z = {}
    for r in R:
        s = r["site"]
        T, crs = xy[s]
        x, y_ = T[r["tree"]]
        f = {}
        for w in W:
            p = f"sentinel/{s}_{w}.npz"
            I = {}
            if os.path.exists(p):
                if p not in Z:
                    Z[p] = {k: v for k, v in np.load(p).items()}
                z = Z[p]
                px, ar = ([], [])
                for i in range(len(z["epsg"])):
                    e = int(z["epsg"][i])
                    k = (crs.to_wkt()[:0], s, e)
                    if k not in Z:
                        Z[k] = Transformer.from_crs(crs, e, always_xy=True)
                    X, Y = Z[k].transform(x, y_)

                    def at(a, t):
                        c = int(np.clip((X - t[0]) // t[2], 0, 4))
                        q = int(np.clip((t[1] - Y) // t[2], 0, 4))
                        return a[:, q, c]

                    px.append(np.r_[at(z["a10"][i], z["t10"][i]), at(z["a20"][i], z["t20"][i])])
                    ar.append(np.r_[z["a10"][i].mean((1, 2)), z["a20"][i][:, 1:4, 1:4].mean((1, 2))])
                for t, v in (("t", np.median(px, 0)), ("a", np.median(ar, 0))):
                    b, g, rd, n, r1, r2, r3, n8, s1, s2 = np.maximum(v, 1) / 10000.0
                    I.update(
                        {
                            t + "ndvi": (n - rd) / (n + rd),
                            t + "ndre": (n8 - r1) / (n8 + r1),
                            t + "ndmi": (n8 - s1) / (n8 + s1),
                            t + "gr": g / rd,
                            t + "nir": n,
                            t + "red": rd,
                            t + "green": g,
                            t + "re1": r1,
                            t + "s1": s1,
                            t + "s2": s2,
                        }
                    )
            for k in [
                t + q for t in "ta" for q in ("ndvi", "ndre", "ndmi", "gr", "nir", "red", "green", "re1", "s1", "s2")
            ]:
                f[w + "_" + k] = I.get(k, np.nan)
        for k in ("tndvi", "tndre", "tndmi", "tnir", "andvi", "anir"):
            for w in ("spring", "leafout", "fall", "late"):
                f[f"d_{w}_{k}"] = f["summer_" + k] - f[w + "_" + k]
        nm = list(f)
        out.append(list(f.values()))
    return (np.array(out, float), nm)


Xt, tn = feats()
