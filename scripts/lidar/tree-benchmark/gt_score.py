"""Scores each tree method against FAIB's mapped PSP trees (gt_prepare.py, gt_run.sh).

    python3 gt_score.py GT_OUT OUT.json
    python3 gt_score.py --report OUT.json     # the tables again, from a saved run

- Heights above a TIN of the plot's own ground returns (lidR's tin(), as py_trees.normalise).
- A method's trees: its tops.csv where it writes tops (the CHM methods), else each label's highest return
  at least 2 m up.
- The field map is lined up with the point cloud by one shift per plot, the same for every method: the
  shift within SHIFT_MAX_M that puts the dominant and codominant stems (or the taller half, where crown
  class is missing) on the highest canopy, read from a 1 m CHM's 3 x 3 maximum. The unshifted result is
  kept too, so the shift's effect can be read.
- Circular plots only: square plots record no orientation.
- Field trees: live, standing, mapped, at least MIN_H tall, inside the plot radius. Detected trees count
  inside the radius; a match may cross the edge by up to MATCH_M. One-to-one (Hungarian), within MATCH_M
  in plan and within the larger of HEIGHT_ABS_M and HEIGHT_REL of the field height.
"""
import csv
import json
import sys
from pathlib import Path

import laspy
import numpy as np
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import maximum_filter
from scipy.optimize import linear_sum_assignment
from scipy.spatial import cKDTree

MIN_H = 5.0
MATCH_M = 3.0
HEIGHT_ABS_M, HEIGHT_REL = 3.0, 0.25
SHIFT_MAX_M, SHIFT_STEP_M = 3.0, 0.25
CROWN_H = 2.0
H_CLASSES = [(5, 10), (10, 15), (15, 20), (20, 30), (30, 100)]


def normalise(las):
    x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
    cls = np.asarray(las.classification)
    g = cls == 2
    gxy = np.c_[x[g], y[g]]
    ground = LinearNDInterpolator(gxy, z[g])(x, y)
    miss = np.isnan(ground)
    if miss.any():
        _, i = cKDTree(gxy).query(np.c_[x[miss], y[miss]])
        ground[miss] = z[g][i]
    h = z - ground
    h[np.isin(cls, (7, 18))] = -1
    return x, y, h


def chm_max(x, y, h, x0, y1, n):
    c = np.zeros((n, n))
    j = np.clip(((x - x0) // 1).astype(int), 0, n - 1); i = np.clip(((y1 - y) // 1).astype(int), 0, n - 1)
    np.maximum.at(c, (i, j), np.maximum(h, 0))
    return maximum_filter(c, 3)


def tops_of(d: Path, x, y, z, h):
    if (d / "tops.csv").exists():
        rows = list(csv.DictReader(open(d / "tops.csv")))
        return np.array([[float(r["x"]), float(r["y"]), float(r["h"])] for r in rows]).reshape(-1, 3)
    lab = None
    if (d / "labels.bin").exists():
        lab = np.fromfile(d / "labels.bin", "<i4").astype(np.int64)
        if len(lab) != len(x):
            return None
    elif (d / "labels.npz").exists():
        f = np.load(d / "labels.npz")
        if len(f["labels"]) == len(x) and np.allclose(f["x"][:50], x[:50]):
            lab = f["labels"].astype(np.int64)
        else:  # the method dropped or reordered returns: join its labels back by position
            dist, idx = cKDTree(np.c_[f["x"], f["y"], f["z"]]).query(np.c_[x, y, z])
            lab = np.where(dist < 0.01, f["labels"][idx], 0).astype(np.int64)
    if lab is None:
        return None
    keep = (lab > 0) & (h >= CROWN_H)
    idx = np.nonzero(keep)[0]
    if not len(idx):
        return np.zeros((0, 3))
    l = lab[idx]; o = np.lexsort((-h[idx], l)); idx, l = idx[o], l[o]
    first = np.r_[True, l[1:] != l[:-1]]
    t = idx[first]
    return np.c_[x[t], y[t], h[t]]



def match(field, det):
    """One-to-one pairs within MATCH_M in plan and the height tolerance."""
    if not len(field) or not len(det):
        return np.zeros(0, int), np.zeros(0, int)
    d = np.hypot(field[:, None, 0] - det[None, :, 0], field[:, None, 1] - det[None, :, 1])
    tol = np.maximum(HEIGHT_ABS_M, HEIGHT_REL * field[:, 2])[:, None]
    ok = (d <= MATCH_M) & (np.abs(field[:, None, 2] - det[None, :, 2]) <= tol)
    cost = np.where(ok, d, 1e6)
    r, c = linear_sum_assignment(cost)
    good = cost[r, c] < 1e6
    return r[good], c[good]


def main(gt: Path, out: Path):
    res = gt / "results"
    methods = sorted(p.name for p in res.iterdir() if p.is_dir())
    rows = []
    for fj in sorted((gt / "field").glob("*.json")):
        meta = json.loads(fj.read_text()); s = meta["site"]
        if meta["shape"] != "CI" or not meta["radius"]:
            continue
        R = float(meta["radius"]); cx, cy = meta["centre_x"], meta["centre_y"]
        las = laspy.read(gt / "plots" / f"{s}.laz")
        x, y, h = normalise(las); z = np.asarray(las.z)
        area_m2 = (x.max() - x.min()) * (y.max() - y.min())
        first = np.asarray(las.return_number) == 1
        density = float(first.sum() / max(area_m2, 1))
        ft = list(csv.DictReader(open(gt / "field" / f"{s}.csv")))
        F = []
        for t in ft:
            try:
                hh = float(t["height"])
            except ValueError:
                continue
            F.append((float(t["x"]), float(t["y"]), hh, t["crown_class"], t["height_source"], t["species"]))
        if not F:
            continue
        fx = np.array([[a, b, c] for a, b, c, *_ in F])
        cc = np.array([f[3] for f in F]); hs = np.array([f[4] for f in F])
        # line the field map up with the canopy, once per plot
        n = int(2 * (R + 10)); x0, y1 = cx - n / 2, cy + n / 2
        cm = chm_max(x, y, h, x0, y1, n)
        lead = np.isin(cc, ["D", "C"]) & (fx[:, 2] >= MIN_H)
        if lead.sum() < 3:
            lead = fx[:, 2] >= np.median(fx[:, 2])
        best = (-1e9, 0.0, 0.0)
        for dx in np.arange(-SHIFT_MAX_M, SHIFT_MAX_M + 1e-9, SHIFT_STEP_M):
            for dy in np.arange(-SHIFT_MAX_M, SHIFT_MAX_M + 1e-9, SHIFT_STEP_M):
                j = np.clip(((fx[lead, 0] + dx - x0) // 1).astype(int), 0, n - 1)
                i = np.clip(((y1 - fx[lead, 1] - dy) // 1).astype(int), 0, n - 1)
                score = float(np.mean(cm[i, j])) - 0.05 * np.hypot(dx, dy)  # small pull to no shift
                if score > best[0]:
                    best = (score, dx, dy)
        _, sx, sy = best
        for shifted in (True, False):
            ox, oy = (sx, sy) if shifted else (0.0, 0.0)
            f = fx.copy(); f[:, 0] += ox; f[:, 1] += oy
            rf = np.hypot(fx[:, 0] - cx, fx[:, 1] - cy)  # inside the plot by the recorded distance
            fin = (rf <= R) & (f[:, 2] >= MIN_H)
            ccin, hsin = cc[fin], hs[fin]
            fin_xyz = f[fin]
            rec = {"site": s, "shifted": shifted, "shift": [round(ox, 2), round(oy, 2)], "bec": meta["bec"],
                   "radius": R, "area_ha": np.pi * R * R / 1e4, "meas_yr": meta["meas_yr"],
                   "lidar_gap": meta["lidar_gap"], "density": round(density, 1), "field_n": int(fin.sum()),
                   "field_cc": {k: int((ccin == k).sum()) for k in "DCIS"}, "methods": {}}
            for m in methods:
                d = res / m / s
                if not d.exists():
                    continue
                t = tops_of(d, x, y, z, h)
                if t is None:
                    continue
                t = t[t[:, 2] >= MIN_H]
                rd = np.hypot(t[:, 0] - cx - ox, t[:, 1] - cy - oy)
                cand = t[rd <= R + MATCH_M]; inside = np.hypot(cand[:, 0] - cx - ox, cand[:, 1] - cy - oy) <= R
                a, b = match(fin_xyz, cand)
                tp = len(a); det_in = int(inside.sum()); fp = det_in - int(inside[b].sum())
                by_cc = {k: [int(np.isin(a, np.nonzero(ccin == k)[0]).sum()), int((ccin == k).sum())] for k in "DCIS"}
                by_h = {f"{lo}-{hi}": [int(((fin_xyz[a, 2] >= lo) & (fin_xyz[a, 2] < hi)).sum()),
                                       int(((fin_xyz[:, 2] >= lo) & (fin_xyz[:, 2] < hi)).sum())] for lo, hi in H_CLASSES}
                dh = (cand[b, 2] - fin_xyz[a, 2]) if tp else np.zeros(0)
                meas = hsin[a] == "Field measured"
                rec["methods"][m] = {"tp": tp, "det_in": det_in, "fp": fp, "by_cc": by_cc, "by_h": by_h,
                                     "dh_mean": float(dh.mean()) if tp else None,
                                     "dh_mean_measured": float(dh[meas].mean()) if meas.any() else None}
            rows.append(rec)
        print(s, "shift", round(sx, 2), round(sy, 2), "field", rows[-1]["field_n"], flush=True)
    Path(out).write_text(json.dumps(rows))
    report(rows)


def pooled(rr, m):
    """Pooled figures for one method over plots rr: recall, precision, F1, recall of the D + C trees, the
    recall by crown class, stems found per field stem, and the median of the plots' own F1."""
    tp = sum(r["methods"][m]["tp"] for r in rr); fn = sum(r["field_n"] for r in rr)
    di = sum(r["methods"][m]["det_in"] for r in rr); fp = sum(r["methods"][m]["fp"] for r in rr)
    rec = tp / fn if fn else 0; pre = (di - fp) / di if di else 0
    f1 = 2 * rec * pre / (rec + pre) if rec + pre else 0
    cc = {k: (sum(r["methods"][m]["by_cc"][k][0] for r in rr), sum(r["methods"][m]["by_cc"][k][1] for r in rr)) for k in "DCIS"}
    dc = (cc["D"][0] + cc["C"][0]) / max(cc["D"][1] + cc["C"][1], 1)
    own = []
    for r in rr:
        x = r["methods"][m]; rc = x["tp"] / r["field_n"] if r["field_n"] else 0
        pr = (x["det_in"] - x["fp"]) / x["det_in"] if x["det_in"] else 0
        own.append(2 * rc * pr / (rc + pr) if rc + pr else 0)
    return dict(n=len(rr), recall=rec, precision=pre, f1=f1, recall_dc=dc, by_cc=cc,
                stems=di / fn if fn else 0, f1_median=float(np.median(own)) if own else 0)


def summary(rows, shifted=True):
    rows = [r for r in rows if r["shifted"] == shifted]
    ms = sorted({m for r in rows for m in r["methods"]})
    print(f"\n{'shifted' if shifted else 'as recorded'}: {len(rows)} plots, field trees >= {MIN_H} m: "
          f"{sum(r['field_n'] for r in rows)}")
    print(f"{'method':18s} plots  recall  prec    F1   F1med  D+C    D     C     I     S    stems/field")
    for m in ms:
        p = pooled([r for r in rows if m in r["methods"]], m)
        ccs = "  ".join(f"{a / b:.2f}" if b else "  - " for a, b in p["by_cc"].values())
        print(f"{m:18s} {p['n']:5d}  {p['recall']:.2f}   {p['precision']:.2f}   {p['f1']:.2f}  {p['f1_median']:.2f}  "
              f"{p['recall_dc']:.2f}  {ccs}  {p['stems']:.2f}")


DENSITY_CLASSES = [(0, 5), (5, 15), (15, 1e9)]  # first returns per m²


def by_group(rows, key, shifted=False):
    """F1 and D + C recall per method within groups of plots: key(row) -> group name."""
    rows = [r for r in rows if r["shifted"] == shifted]
    ms = sorted({m for r in rows for m in r["methods"]})
    groups = sorted({key(r) for r in rows})
    print(f"\nF1 / D+C recall by group ({'shifted' if shifted else 'as recorded'})")
    print(f"{'group':14s} plots " + " ".join(f"{m[:14]:>14s}" for m in ms))
    for gname in groups:
        rr = [r for r in rows if key(r) == gname]
        cells = []
        for m in ms:
            r2 = [r for r in rr if m in r["methods"]]
            p = pooled(r2, m) if r2 else None
            cells.append(f"{p['f1']:.2f}/{p['recall_dc']:.2f}".rjust(14) if p else " " * 14)
        print(f"{str(gname):14s} {len(rr):5d} " + " ".join(cells))


def density_class(r):
    for lo, hi in DENSITY_CLASSES:
        if lo <= r["density"] < hi:
            return f"{lo:g}-{hi:g}/m2" if hi < 1e9 else f">={lo:g}/m2"


def report(rows):
    summary(rows, shifted=False)
    summary(rows, shifted=True)
    by_group(rows, density_class)
    by_group(rows, lambda r: r["bec"])
    by_group(rows, lambda r: "stems<800/ha" if r["field_n"] / r["area_ha"] < 800 else
             ("stems 800-1600/ha" if r["field_n"] / r["area_ha"] < 1600 else "stems>=1600/ha"))


if __name__ == "__main__":
    if sys.argv[1] == "--report":
        report(json.loads(Path(sys.argv[2]).read_text()))
    else:
        main(Path(sys.argv[1]), Path(sys.argv[2]))
