"""Compares how the benchmark's methods divide the same returns into trees: whether they find the same
trees, whether their crowns are the same crowns, and where they disagree (a crown cut in two, two
crowns joined, a tree under the canopy). Reads the benchmark's results folder as `run_bench.py`
writes it, and the plot crops; writes figures (PNG) and `overlap.json`.

    python3 compare_methods.py DATA RESULTS OUT

DATA holds `plots.json`-style metadata (the results folder's parent `plots.json` is read from
RESULTS/../plots.json when DATA has none), `plots/p*.laz` and `faib_treetops_3153.npy`.

Heights here are above a TIN of each plot's own ground returns (class 2), not FAIB's bare earth,
which `score.py` uses: these figures compare methods with each other, and every method is read
against the same ground. A tree is an instance whose highest return stands at least 5 m and lies
in the plot's 60 m core, as in `score.py`; crowns are compared on the core's returns at least 2 m up.
"""

import csv
import json
import math
import sys
from pathlib import Path

import laspy
import numpy as np
from pyproj import CRS, Transformer
from scipy import sparse
from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
from scipy.ndimage import maximum_filter
from scipy.optimize import linear_sum_assignment
from scipy.spatial import cKDTree

MATCH_M = 3.0      # tops within this distance are the same tree (score.py's rule)
MIN_H = 5.0        # a tree stands at least this tall
CROWN_H = 2.0      # crown returns are at least this high
IOU_SAME = 0.5     # two crowns sharing at least half their union are the same crown
PART = 0.2         # a crown taking at least this share of another's returns is a part of it
UNDER_M = 3.0      # a top this far below the canopy surface is under the canopy
MIN_PTS = 20       # crowns with fewer core returns are left out of the crown comparison

LABELLED = [
    "lidr_dalponte2016", "lidr_silva2016", "foresttools_small", "foresttools_ref", "foresttools_large",
    "lidr_li2012", "treeiso", "scatr_als20", "satv2_v2", "satv2_v3", "forestformer3d",
]
TOPS_ONLY = ["faib_chm_mean", "faib_lmf"]
SHORT = {
    "faib": "FAIB eVRI tops", "faib_chm_mean": "FAIB rule, FAIB CHM", "faib_chm_raw": "FAIB rule, unsmoothed", "faib_lmf": "FAIB rule, our CHM",
    "lidr_dalponte2016": "Dalponte", "lidr_silva2016": "Silva", "foresttools_small": "ForestTools 0.04",
    "foresttools_ref": "ForestTools 0.06", "foresttools_large": "ForestTools 0.10", "lidr_li2012": "Li 2012",
    "treeiso": "Treeiso", "scatr_als20": "SCATR", "satv2_v2": "SATv2 v2", "satv2_v3": "SATv2 v3",
    "forestformer3d": "ForestFormer3D",
}
FAMILY = {
    "faib": "CHM local maxima", "faib_chm_mean": "CHM local maxima", "faib_chm_raw": "CHM local maxima", "faib_lmf": "CHM local maxima",
    "lidr_dalponte2016": "CHM crowns", "lidr_silva2016": "CHM crowns", "foresttools_small": "CHM crowns",
    "foresttools_ref": "CHM crowns", "foresttools_large": "CHM crowns",
    "lidr_li2012": "Point clustering", "treeiso": "Point clustering",
    "scatr_als20": "Deep learning", "satv2_v2": "Deep learning", "satv2_v3": "Deep learning",
    "forestformer3d": "Deep learning",
}
FAMILY_COLOR = {  # the dataviz reference palette's first four categorical slots, light mode
    "CHM local maxima": "#257de0", "CHM crowns": "#f47230", "Point clustering": "#00b894",
    "Deep learning": "#6a4ce2",
}


class Plot:
    def __init__(self, data: Path, meta: dict, p: dict):
        las = laspy.read(data / "plots" / f"{p['id']}.laz")
        self.id, self.meta = p["id"], p
        self.scales, self.offsets = las.header.scales, las.header.offsets
        X, Y, Z = (np.asarray(las.X, np.int64), np.asarray(las.Y, np.int64), np.asarray(las.Z, np.int64))
        self.cls = np.asarray(las.classification)
        x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
        self.to_alb = Transformer.from_crs(CRS.from_user_input(meta["laz_crs"]).to_2d(), meta["albers"],
                                           always_xy=True)
        self.ax, self.ay = self.to_alb.transform(x, y)
        g = self.cls == 2
        gx, gy, gz = self.ax[g], self.ay[g], z[g]
        lin = LinearNDInterpolator(np.c_[gx, gy], gz)
        ground = lin(self.ax, self.ay)
        miss = np.isnan(ground)
        if miss.any():
            ground[miss] = NearestNDInterpolator(np.c_[gx, gy], gz)(self.ax[miss], self.ay[miss])
        self.h = z - ground
        noise = np.isin(self.cls, (7, 18))
        self.h[noise] = -1
        self.core = p["core"]
        self.area_ha = (self.core[2] - self.core[0]) * (self.core[3] - self.core[1]) / 1e4
        self.o = np.array([X.min(), Y.min(), Z.min()])
        keys = self.key(X, Y, Z)
        self.n = len(keys)
        self.order = np.argsort(keys)
        self.sorted = keys[self.order]
        self.in_core = self.inside(self.ax, self.ay)
        self.crown = self.in_core & (self.h >= CROWN_H)
        # canopy surface: highest return per 1 m cell, then the 3x3 highest, over the processing square
        x0, y0, x1, y1 = p["processing"]
        self.chm_origin = (x0, y1)
        ci = np.clip(((y1 - self.ay) // 1).astype(int), 0, int(y1 - y0) - 1)
        cj = np.clip(((self.ax - x0) // 1).astype(int), 0, int(x1 - x0) - 1)
        chm = np.zeros((int(y1 - y0), int(x1 - x0)))
        np.maximum.at(chm, (ci, cj), np.clip(self.h, 0, None))
        self.chm = chm
        self.chm_max = maximum_filter(chm, size=3)

    def key(self, X, Y, Z):
        return ((X - self.o[0]) << 42) | ((Y - self.o[1]) << 21) | (Z - self.o[2])

    def inside(self, ax, ay):
        x0, y0, x1, y1 = self.core
        return (ax >= x0) & (ax < x1) & (ay >= y0) & (ay < y1)

    def chm_at(self, ax, ay, grid=None):
        grid = self.chm_max if grid is None else grid
        x0, y1 = self.chm_origin
        i = np.clip(((y1 - np.asarray(ay)) // 1).astype(int), 0, grid.shape[0] - 1)
        j = np.clip(((np.asarray(ax) - x0) // 1).astype(int), 0, grid.shape[1] - 1)
        return grid[i, j]

    def labels(self, d: Path) -> np.ndarray | None:
        if (d / "labels.bin").exists():
            lab = np.fromfile(d / "labels.bin", dtype="<i4").astype(np.int64)
            return lab if len(lab) == self.n else None
        if (d / "labels.npz").exists():
            f = np.load(d / "labels.npz")
            X = np.round((f["x"] - self.offsets[0]) / self.scales[0]).astype(np.int64)
            Y = np.round((f["y"] - self.offsets[1]) / self.scales[1]).astype(np.int64)
            Z = np.round((f["z"] - self.offsets[2]) / self.scales[2]).astype(np.int64)
            k = self.key(X, Y, Z)
            i = np.clip(np.searchsorted(self.sorted, k), 0, len(self.sorted) - 1)
            ok = self.sorted[i] == k
            out = np.zeros(self.n, np.int64)
            out[self.order[i[ok]]] = f["labels"].astype(np.int64)[ok]
            return out
        return None


def tops_from_labels(plot: Plot, lab: np.ndarray) -> np.ndarray:
    """(x, y, h, label) of each tree: its highest return at least 2 m up, kept when >= 5 m and in the core."""
    keep = (lab > 0) & (plot.h >= CROWN_H)
    idx = np.nonzero(keep)[0]
    if not len(idx):
        return np.zeros((0, 4))
    l = lab[idx]
    o = np.lexsort((-plot.h[idx], l))
    idx, l = idx[o], l[o]
    first = np.r_[True, l[1:] != l[:-1]]
    t = idx[first]
    ok = (plot.h[t] >= MIN_H) & plot.in_core[t]
    t = t[ok]
    return np.c_[plot.ax[t], plot.ay[t], plot.h[t], lab[t]]


def tops_from_csv(plot: Plot, f: Path) -> np.ndarray:
    rows = list(csv.DictReader(open(f)))
    if not rows:
        return np.zeros((0, 4))
    x = np.array([float(r["x"]) for r in rows]); y = np.array([float(r["y"]) for r in rows])
    h = np.array([float(r["h"]) for r in rows])
    ax, ay = plot.to_alb.transform(x, y)
    ok = (h >= MIN_H) & plot.inside(ax, ay)
    return np.c_[ax[ok], ay[ok], h[ok], np.zeros(ok.sum())]


def match(a: np.ndarray, b: np.ndarray):
    """One-to-one matches within MATCH_M between two sets of tops: (rows of a, rows of b)."""
    if not len(a) or not len(b):
        return np.array([], int), np.array([], int)
    d = np.linalg.norm(a[:, None, :2] - b[None, :, :2], axis=2)
    cost = np.where(d <= MATCH_M, d, 1e6)
    r, c = linear_sum_assignment(cost)
    ok = cost[r, c] < 1e6
    return r[ok], c[ok]


def contingency(a: np.ndarray, b: np.ndarray):
    """Sparse table of shared returns between a's and b's crowns (labels > 0 only), with their ids."""
    ua, ia = np.unique(a, return_inverse=True)
    ub, ib = np.unique(b, return_inverse=True)
    m = sparse.coo_matrix((np.ones(len(a)), (ia, ib)), shape=(len(ua), len(ub))).tocsr()
    return m, ua, ub


def crown_pair(la: np.ndarray, lb: np.ndarray) -> dict:
    """Compares two methods' crowns on the same returns (core, >= 2 m)."""
    ca, cb = la > 0, lb > 0
    both = ca & cb
    out = {"assigned_a": float(ca.mean()), "assigned_b": float(cb.mean()), "both": float(both.mean())}
    # crowns: ids with at least MIN_PTS core returns
    ida, na = np.unique(la[ca], return_counts=True)
    idb, nb = np.unique(lb[cb], return_counts=True)
    ida, na = ida[na >= MIN_PTS], na[na >= MIN_PTS]
    idb, nb = idb[nb >= MIN_PTS], nb[nb >= MIN_PTS]
    out["crowns_a"], out["crowns_b"] = int(len(ida)), int(len(idb))
    if not len(ida) or not len(idb):
        out.update(same=0, iou_mean=None, split_by_a=0, merged_by_a=0, ari=None, h_a_given_b=None, h_b_given_a=None)
        return out
    sel = both & np.isin(la, ida) & np.isin(lb, idb)
    m, ua, ub = contingency(la[sel], lb[sel])
    size_a = dict(zip(ida, na)); size_b = dict(zip(idb, nb))
    sa = np.array([size_a[u] for u in ua], float); sb = np.array([size_b[u] for u in ub], float)
    coo = m.tocoo()
    inter = coo.data
    iou = inter / (sa[coo.row] + sb[coo.col] - inter)
    # Hungarian on IoU for one-to-one "same crown"
    good = iou >= IOU_SAME  # at IoU >= 0.5 each crown can pair with at most one other, so no assignment needed
    out["same"] = int(good.sum())
    out["iou_mean"] = float(iou[good].mean()) if good.any() else None
    # a cuts b's crown when two or more of a's crowns each take >= PART of b's returns; joins when the reverse
    share_of_b = inter / sb[coo.col]
    share_of_a = inter / sa[coo.row]
    parts_b = np.bincount(coo.col[share_of_b >= PART], minlength=len(ub))
    parts_a = np.bincount(coo.row[share_of_a >= PART], minlength=len(ua))
    out["split_by_a"] = int((parts_b >= 2).sum())   # b crowns that a cuts into pieces
    out["merged_by_a"] = int((parts_a >= 2).sum())  # a crowns that take in pieces of two or more b crowns
    # point-level agreement on returns both put in a crown
    n = inter.sum()
    pa, pb, pab = np.asarray(m.sum(1)).ravel() / n, np.asarray(m.sum(0)).ravel() / n, inter / n
    def comb(v):
        return (v * (v - 1) / 2).sum()
    c_ab, c_a, c_b, c_n = comb(inter), comb(pa * n), comb(pb * n), n * (n - 1) / 2
    exp = c_a * c_b / c_n
    out["ari"] = float((c_ab - exp) / (0.5 * (c_a + c_b) - exp)) if (0.5 * (c_a + c_b) - exp) else None
    ha = -(pa * np.log2(pa)).sum(); hb = -(pb * np.log2(pb)).sum()
    hab = -(pab * np.log2(pab)).sum()
    out["h_a_given_b"] = float(hab - hb)  # bits: how much more a divides b's crowns (over-segmentation)
    out["h_b_given_a"] = float(hab - ha)  # bits: how much more b divides a's crowns
    out["returns"] = int(n)
    return out


def classify_extra(plot: Plot, tops: np.ndarray, faib: np.ndarray) -> dict:
    """Splits a method's trees into those FAIB also has, those under the canopy, and other canopy trees."""
    r, c = match(tops, faib)
    matched = np.zeros(len(tops), bool); matched[r] = True
    surf = plot.chm_at(tops[:, 0], tops[:, 1]) if len(tops) else np.zeros(0)
    under = ~matched & (tops[:, 2] < surf - UNDER_M) if len(tops) else np.zeros(0, bool)
    canopy = ~matched & ~under
    return {"matched": int(matched.sum()), "under": int(under.sum()), "canopy_extra": int(canopy.sum()),
            "faib_missed": int(len(faib) - len(c))}


def main(data: Path, results: Path, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    meta_path = data / "plots.json" if (data / "plots.json").exists() else results.parent / "plots.json"
    meta = json.loads(meta_path.read_text())
    faib_all = np.load(data / "faib_treetops_3153.npy")
    methods_l = [m for m in LABELLED if (results / m).exists()]
    methods_t = [m for m in TOPS_ONLY if (results / m).exists()]
    all_tops = ["faib"] + methods_t + methods_l
    R = {"plots": {}, "tops_pair": {}, "crown_pair": {}, "extra": {}, "consensus": [], "trees": {}}
    tp_tab = {(a, b): [0, 0, 0] for a in all_tops for b in all_tops}  # tp, n_a, n_b
    crown_tab = {}
    extra_tab = {m: {"matched": 0, "under": 0, "canopy_extra": 0, "faib_missed": 0} for m in all_tops if m != "faib"}
    picture = {}
    for p in meta["plots"]:
        plot = Plot(data, meta, p)
        print(plot.id, plot.n, "returns", flush=True)
        x0, y0, x1, y1 = plot.core
        fa = faib_all[(faib_all[:, 0] >= x0) & (faib_all[:, 0] < x1) & (faib_all[:, 1] >= y0) & (faib_all[:, 1] < y1)]
        fa = fa[fa[:, 2] >= MIN_H]
        tops = {"faib": np.c_[fa, np.zeros(len(fa))]}
        labs = {}
        for m in methods_t:
            f = results / m / plot.id / "tops.csv"
            if f.exists():
                tops[m] = tops_from_csv(plot, f)
        for m in methods_l:
            lab = plot.labels(results / m / plot.id)
            if lab is None:
                continue
            labs[m] = lab
            tops[m] = tops_from_labels(plot, lab)
        R["plots"][plot.id] = {
            "group": p["group"], "hclass": p.get("hclass"), "p95": p["p95"],
            "crown_returns": int(plot.crown.sum()),
            "trees": {m: int(len(t)) for m, t in tops.items()},
            "stems_per_ha": {m: round(len(t) / plot.area_ha) for m, t in tops.items()},
            "vri_stems_per_ha": p["vri"].get("VRI_LIVE_STEMS_PER_HA"),
            "assigned": {m: float((l[plot.crown] > 0).mean()) for m, l in labs.items()},
        }
        for m, t in tops.items():
            R["trees"].setdefault(m, []).extend([[plot.id, round(float(v[2]), 2)] for v in t])
        # tops agreement for every pair
        for a in all_tops:
            for b in all_tops:
                if a in tops and b in tops:
                    r, _ = match(tops[a], tops[b])
                    s = tp_tab[(a, b)]
                    s[0] += len(r); s[1] += len(tops[a]); s[2] += len(tops[b])
        # where each method's trees sit against FAIB's
        for m in extra_tab:
            if m in tops:
                e = classify_extra(plot, tops[m], tops["faib"])
                for k, v in e.items():
                    extra_tab[m][k] += v
        # consensus: for each FAIB top, how many methods have a tree within MATCH_M
        voters = [m for m in methods_l + methods_t if m in tops and m != "forestformer3d" and len(tops[m])]
        cnt = np.zeros(len(fa), int)
        for m in voters:
            _, c = match(tops[m], tops["faib"])
            cnt[c] += 1
        R["consensus"].extend([[plot.id, int(v), len(voters)] for v in cnt])
        # crowns, pairwise
        cr = plot.crown
        for i, a in enumerate(methods_l):
            for b in methods_l[i + 1:]:
                if a in labs and b in labs:
                    res = crown_pair(labs[a][cr], labs[b][cr])
                    crown_tab.setdefault((a, b), []).append((plot.id, res))
        picture[plot.id] = plot, labs, tops
        np.savez_compressed(out / f"_{plot.id}_maps.npz", chm=plot.chm)
    # pooled tables
    for (a, b), (tp, na, nb) in tp_tab.items():
        if na and nb:
            R["tops_pair"].setdefault(a, {})[b] = round(2 * tp / (na + nb), 3)
    for (a, b), rows in crown_tab.items():
        tot = {k: sum((r[k] or 0) for _, r in rows) for k in ("same", "crowns_a", "crowns_b", "split_by_a", "merged_by_a")}
        aris = [r["ari"] for _, r in rows if r.get("ari") is not None]
        tot["ari_median"] = float(np.median(aris)) if aris else None
        hab = [r["h_a_given_b"] for _, r in rows if r.get("h_a_given_b") is not None]
        hba = [r["h_b_given_a"] for _, r in rows if r.get("h_b_given_a") is not None]
        tot["h_a_given_b_median"] = float(np.median(hab)) if hab else None
        tot["h_b_given_a_median"] = float(np.median(hba)) if hba else None
        tot["same_share"] = round(2 * tot["same"] / (tot["crowns_a"] + tot["crowns_b"]), 3) if tot["crowns_a"] + tot["crowns_b"] else None
        tot["per_plot"] = {pid: r for pid, r in rows}
        R["crown_pair"][f"{a}|{b}"] = tot
    R["extra"] = extra_tab
    R["labels"] = {m: SHORT[m] for m in all_tops}
    R["family"] = {m: FAMILY[m] for m in all_tops}
    (out / "overlap.json").write_text(json.dumps(R, indent=1))
    print("wrote", out / "overlap.json")
    from compare_figures import figures, speed_figure  # noqa: E402  (matplotlib only when drawing)
    figures(R, picture, out, all_tops, methods_l)
    rj = results.parent / "results.json"
    if rj.exists():
        speed_figure(rj, out)


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).parent))
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]))
