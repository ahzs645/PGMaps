"""Scores every method's output on every plot against FAIB's LiDAR enhanced inventory (eVRI Tier 1)
treetops and the VRI rank-1 polygon each plot sits in, and gathers the measured run times.

    python3 score.py /content/tb/data /content/tb/results OUT.json

Every method is read the same way: its per-return tree labels, joined back to the plot's returns
by their stored integer coordinates, with heights above FAIB's own bare earth (`BEM`), so no method
gains from its own ground. A tree is an instance whose highest return (>= 2 m) lies in the plot's
60 m core and stands at least 5 m. FAIB's treetops are local maxima of FAIB's CHM, an inventory
product and not field truth: agreement with them is agreement, not accuracy.
"""

import glob
import json
import math
import sys
from pathlib import Path

import laspy
import numpy as np
import rasterio
from pyproj import CRS, Transformer
from scipy.optimize import linear_sum_assignment
from scipy.spatial import ConvexHull, cKDTree

MATCH_M = 3.0
MIN_H = 5.0
CROWN_H = 2.0

# Nigh (2016) TR106 eq. 2, interior; Jucker et al. (2017) eq. 6 — as src/pages/dev-lidar/inventory/allometry.ts
INTERIOR = {
    "AC": ((-10.507, 1.768, 1.25), (-10.74, 1.766, 1.312), (6.6, 136.9), (9.1, 48.9)),
    "AT": ((-10.314, 1.863, 1.135), (-10.829, 1.86, 1.287), (3.8, 72.9), (4.4, 38.3)),
    "BL": ((-9.879, 1.843, 1.025), (-10.132, 1.83, 1.107), (3.9, 96), (3.2, 53.3)),
    "CW": ((-9.506, 1.728, 1.012), (-9.75, 1.696, 1.105), (3.3, 209.6), (3.3, 54.9)),
    "EP": ((-10.21, 1.911, 1.038), (-10.679, 1.94, 1.147), (5.1, 53.4), (8, 27.2)),
    "FDI": ((-10.096, 1.755, 1.146), (-10.388, 1.77, 1.207), (2.1, 147.6), (2.6, 54.3)),
    "HW": ((-10.174, 1.888, 1.056), (-10.387, 1.885, 1.114), (3.8, 135.3), (3.2, 50.4)),
    "LW": ((-9.912, 1.761, 1.069), (-10.059, 1.748, 1.113), (4.1, 103.3), (4.2, 53.7)),
    "PLI": ((-9.92, 1.887, 1.018), (-10.041, 1.88, 1.051), (3.8, 70), (3.1, 40.8)),
    "PW": ((-9.96, 1.78, 1.12), (-10.189, 1.755, 1.203), (7.1, 105.4), (6.8, 53.7)),
    "PY": ((-10.465, 1.98, 1.035), (-10.809, 2.021, 1.08), (3.1, 112.7), (3.2, 48.7)),
    "SX": ((-9.951, 1.807, 1.08), (-10.223, 1.781, 1.178), (4.1, 122.3), (3, 55.8)),
}


def vgroup(sp: str) -> str:
    sp = (sp or "").upper()
    if sp in ("SW", "SE", "S", "SXW"):
        return "SX"
    return {"PL": "PLI", "FD": "FDI", "L": "LW", "B": "BL", "BLA": "BL"}.get(sp, sp)


def tree_volume(species, h, crown_d, min_dbh=12.5):
    if not crown_d or crown_d <= 0:
        return None, None
    dbh = 0.557 * (h * crown_d) ** 0.809 * math.exp(0.056**2 / 2)
    m = INTERIOR.get(vgroup(species))
    if not m or not (m[2][0] <= dbh <= m[2][1]) or not (m[3][0] <= h <= m[3][1]):
        return dbh, None
    f = lambda b: math.exp(b[0]) * dbh ** b[1] * h ** b[2]  # noqa: E731
    total, merch = f(m[0]), (0.0 if dbh < min_dbh else f(m[1]))
    if merch > total:
        return dbh, None
    return dbh, (total, merch)


class Plot:
    def __init__(self, data: Path, meta: dict, p: dict):
        las = laspy.read(data / "plots" / f"{p['id']}.laz")
        self.scales, self.offsets = las.header.scales, las.header.offsets
        self.X, self.Y, self.Z = (np.asarray(las.X, np.int64), np.asarray(las.Y, np.int64), np.asarray(las.Z, np.int64))
        self.x, self.y, self.z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
        self.cls = np.asarray(las.classification)
        to_alb = Transformer.from_crs(CRS.from_user_input(meta["laz_crs"]).to_2d(), meta["albers"], always_xy=True)
        self.to_alb = to_alb
        self.ax, self.ay = to_alb.transform(self.x, self.y)
        bem = rasterio.open(glob.glob(str(data / "faib" / "*_bem_chm_*.tif"))[0])
        self.h = self.z - np.array([v[0] for v in bem.sample(zip(self.ax, self.ay))], float)
        self.core = p["core"]
        self.area_ha = (self.core[2] - self.core[0]) * (self.core[3] - self.core[1]) / 1e4
        # the join key: integer coordinates relative to the plot's smallest
        self.o = np.array([self.X.min(), self.Y.min(), self.Z.min()])
        self.keys = self.key(self.X, self.Y, self.Z)
        self.order = np.argsort(self.keys)
        self.sorted = self.keys[self.order]

    def key(self, X, Y, Z):
        return ((X - self.o[0]) << 42) | ((Y - self.o[1]) << 21) | (Z - self.o[2])

    def join(self, x, y, z, labels) -> np.ndarray:
        """Labels for this plot's returns, from another file's coordinates; unmatched returns 0."""
        X = np.round((x - self.offsets[0]) / self.scales[0]).astype(np.int64)
        Y = np.round((y - self.offsets[1]) / self.scales[1]).astype(np.int64)
        Z = np.round((z - self.offsets[2]) / self.scales[2]).astype(np.int64)
        k = self.key(X, Y, Z)
        i = np.clip(np.searchsorted(self.sorted, k), 0, len(self.sorted) - 1)
        ok = self.sorted[i] == k
        out = np.zeros(len(self.keys), np.int64)
        out[self.order[i[ok]]] = labels[ok]
        self.join_share = float(ok.mean()) if len(ok) else 0.0
        return out

    def in_core(self, ax, ay):
        x0, y0, x1, y1 = self.core
        return (ax >= x0) & (ax < x1) & (ay >= y0) & (ay < y1)


def instances(plot: Plot, labels: np.ndarray) -> list[dict]:
    keep = (labels > 0) & (plot.h >= CROWN_H)
    lab = labels[keep]
    idx = np.nonzero(keep)[0]
    order = np.argsort(lab, kind="stable")
    lab, idx = lab[order], idx[order]
    bounds = np.flatnonzero(np.diff(lab)) + 1
    trees = []
    for g in np.split(idx, bounds):
        if len(g) == 0:
            continue
        top = g[np.argmax(plot.h[g])]
        h = float(plot.h[top])
        if h < MIN_H or not plot.in_core(plot.ax[top], plot.ay[top]):
            continue
        area = 0.0
        if len(g) >= 3:
            pts = np.column_stack([plot.ax[g], plot.ay[g]])
            try:
                area = float(ConvexHull(pts).volume)
            except Exception:
                area = 0.0
        trees.append({"x": float(plot.ax[top]), "y": float(plot.ay[top]), "h": h, "n": int(len(g)), "crown_m2": area})
    return trees


def match(pred: list[dict], ref: np.ndarray) -> dict:
    if not len(pred) or not len(ref):
        return {"tp": 0, "precision": None if not len(pred) else 0.0, "recall": 0.0 if len(ref) else None, "f1": 0.0}
    P = np.array([[t["x"], t["y"]] for t in pred])
    d = np.linalg.norm(P[:, None, :] - ref[None, :, :2], axis=2)
    cost = np.where(d <= MATCH_M, d, 1e6)
    r, c = linear_sum_assignment(cost)
    ok = cost[r, c] < 1e6
    tp = int(ok.sum())
    prec, rec = tp / len(pred), tp / len(ref)
    dh = np.array([pred[i]["h"] - ref[j, 2] for i, j in zip(r[ok], c[ok])])
    return {
        "tp": tp, "precision": round(prec, 3), "recall": round(rec, 3),
        "f1": round(2 * prec * rec / (prec + rec), 3) if tp else 0.0,
        "height_bias_m": round(float(dh.mean()), 2) if tp else None,
        "height_mae_m": round(float(np.abs(dh).mean()), 2) if tp else None,
        "offset_m": round(float(d[r[ok], c[ok]].mean()), 2) if tp else None,
    }


def stand(plot: Plot, trees: list[dict], species: str) -> dict:
    n = len(trees)
    hs = sorted((t["h"] for t in trees), reverse=True)
    k = max(1, round(100 * plot.area_ha))
    vols, unknown = [], 0
    for t in trees:
        cd = 2 * math.sqrt(t["crown_m2"] / math.pi) if t["crown_m2"] > 0 else None
        _, v = tree_volume(species, t["h"], cd)
        if v is None:
            unknown += 1
        else:
            vols.append(v)
    return {
        "trees": n, "stems_per_ha": round(n / plot.area_ha),
        "top_height_m": round(float(np.mean(hs[:k])), 1) if hs else None,
        "mean_height_m": round(float(np.mean(hs)), 1) if hs else None,
        "merch_m3_ha": round(sum(v[1] for v in vols) / plot.area_ha, 1) if vols else None,
        "total_m3_ha": round(sum(v[0] for v in vols) / plot.area_ha, 1) if vols else None,
        "volume_unknown_trees": unknown,
    }


def read_labels(plot: Plot, d: Path) -> np.ndarray | None:
    """A method's per-return labels: labels.bin in the plot's own order, or labels.npz with x, y, z
    and labels to be joined."""
    if (d / "labels.bin").exists():
        lab = np.fromfile(d / "labels.bin", dtype="<i4").astype(np.int64)
        if len(lab) != len(plot.keys):
            raise ValueError(f"{d}: {len(lab)} labels for {len(plot.keys)} returns")
        plot.join_share = 1.0
        return lab
    if (d / "labels.npz").exists():
        z = np.load(d / "labels.npz")
        return plot.join(z["x"], z["y"], z["z"], z["labels"].astype(np.int64))
    return None


def tops_only(plot: Plot, d: Path) -> list[dict] | None:
    if not (d / "tops.csv").exists():
        return None
    import csv
    rows = list(csv.DictReader(open(d / "tops.csv")))
    trees = []
    for r in rows:
        ax, ay = plot.to_alb.transform(float(r["x"]), float(r["y"]))
        h = float(r["h"])
        if h >= MIN_H and plot.in_core(np.array([ax]), np.array([ay]))[0]:
            trees.append({"x": ax, "y": ay, "h": h, "n": 0, "crown_m2": 0.0})
    return trees


def main(data: Path, results: Path, out: Path) -> None:
    meta = json.loads((data / "plots.json").read_text())
    faib = np.load(data / "faib_treetops_3153.npy")
    report = {"plots": {}, "methods": {}}
    for p in meta["plots"]:
        plot = Plot(data, meta, p)
        x0, y0, x1, y1 = p["core"]
        ref = faib[(faib[:, 0] >= x0) & (faib[:, 0] < x1) & (faib[:, 1] >= y0) & (faib[:, 1] < y1) & (faib[:, 2] >= MIN_H)]
        sp = p["vri"].get("SPECIES_CD_1") or ""
        ref_trees = [{"x": r[0], "y": r[1], "h": r[2], "n": 0, "crown_m2": 0.0} for r in ref]
        report["plots"][p["id"]] = {
            "group": p["group"], "p95": round(p["p95"], 1), "returns": p["returns"], "core": p["core"],
            "vri": p["vri"], "faib_treetops": len(ref), "faib_stems_per_ha": round(len(ref) / plot.area_ha),
            "faib_top_height_m": stand(plot, ref_trees, sp)["top_height_m"],
        }
        for d in sorted(results.glob(f"*/{p['id']}")):
            method = d.parent.name
            rec = {"measured": json.loads((d / "measured.json").read_text()) if (d / "measured.json").exists() else None}
            for f in ("inner.json", "run.json"):
                if (d / f).exists():
                    rec[f.split(".")[0]] = json.loads((d / f).read_text())
            try:
                lab = read_labels(plot, d)
                trees = instances(plot, lab) if lab is not None else tops_only(plot, d)
            except Exception as e:  # a method that wrote nothing usable is reported, not dropped
                rec["error"] = repr(e)
                trees = None
            if trees is not None:
                rec["joined_share"] = round(getattr(plot, "join_share", 1.0), 4)
                rec["vs_faib"] = match(trees, ref)
                rec["stand"] = stand(plot, trees, sp)
            report["methods"].setdefault(method, {})[p["id"]] = rec
    out.write_text(json.dumps(report, indent=1))
    print(f"wrote {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
