"""Figures for gt_score.py: recall by crown class and precision per method, and each plot's F1 for two
methods side by side. Figures use the field map as recorded (no shift).

    python3 gt_figures.py SCORE.json OUT_DIR [METHOD_A METHOD_B]
"""
import json
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

from compare_figures import GRID, INK, INK2, SLOT, save  # noqa: E402  (also sets the shared style)
from gt_score import pooled  # noqa: E402

LABEL = {"rs_faib_lmf": "FAIB local maxima", "rs_dalponte2016": "Dalponte 2016", "rs_silva2016": "Silva 2016",
         "rs_ft_large": "ForestTools, large window", "rs_ft_ref": "ForestTools, reference window",
         "rs_ft_small": "ForestTools, small window", "lidr_li2012": "Li 2012 (points)",
         "scatr_als20": "SCATR-ITS (ALS-XL-20)", "satv2_v3": "SegmentAnyTreeV2 v3"}
CROWN = [("D", "Dominant"), ("C", "Codominant"), ("I", "Intermediate"), ("S", "Suppressed")]


def plot_f1(r, m):
    x = r["methods"][m]
    rc = x["tp"] / r["field_n"] if r["field_n"] else 0
    pr = (x["det_in"] - x["fp"]) / x["det_in"] if x["det_in"] else 0
    return 2 * rc * pr / (rc + pr) if rc + pr else 0


def by_crown(rows, out: Path):
    ms = [m for m in LABEL if any(m in r["methods"] for r in rows)]
    common = [r for r in rows if all(m in r["methods"] for m in ms)]
    ps = {m: pooled(common, m) for m in ms}
    ms.sort(key=lambda m: ps[m]["f1"])
    fig, (ax, bx) = plt.subplots(1, 2, figsize=(9.6, 0.42 * len(ms) + 1.4), sharey=True,
                                 gridspec_kw={"width_ratios": [3, 1.2], "wspace": 0.08})
    y = np.arange(len(ms))
    for k, (cc, name) in enumerate(CROWN):
        v = [ps[m]["by_cc"][cc][0] / max(ps[m]["by_cc"][cc][1], 1) for m in ms]
        ax.scatter(v, y + (k - 1.5) * 0.16, s=46, color=SLOT[k], edgecolor="white", linewidth=1.5, zorder=3,
                   label=f"{name} ({ps[ms[0]]['by_cc'][cc][1]:,} trees)")
    for i in y:
        ax.axhline(i, color=GRID, lw=0.8, zorder=1)
    ax.set_yticks(y, [LABEL[m] for m in ms])
    ax.set_xlim(0, 1); ax.set_xlabel("Share of the field trees found (recall)")
    ax.set_title(f"Field trees found, by crown class ({len(common)} plots)", loc="left")
    ax.legend(loc="lower right", frameon=False, fontsize=8)
    pre = [ps[m]["precision"] for m in ms]; f1 = [ps[m]["f1"] for m in ms]
    bx.barh(y, pre, height=0.5, color=INK2, alpha=0.35)
    bx.scatter(f1, y, s=46, color=INK, zorder=3)
    for i, (p, f) in enumerate(zip(pre, f1)):
        bx.text(1.02, i, f"{f:.2f}", va="center", fontsize=8, color=INK)
    bx.set_xlim(0, 1); bx.set_xlabel("Precision (bar), F1 (dot)")
    bx.set_title("Precision and F1", loc="left")
    for a in (ax, bx):
        a.tick_params(length=0)
        a.spines["left"].set_visible(False)
    save(fig, out, "fig13_field_recall_by_crown")


def pairwise(rows, out: Path, a: str, b: str):
    rr = [r for r in rows if a in r["methods"] and b in r["methods"]]
    x = np.array([plot_f1(r, b) for r in rr]); yv = np.array([plot_f1(r, a) for r in rr])
    fig, ax = plt.subplots(figsize=(4.6, 4.4))
    ax.plot([0, 1], [0, 1], color=GRID, lw=1, zorder=1)
    ax.scatter(x, yv, s=18, color=SLOT[0], alpha=0.75, edgecolor="white", linewidth=0.6, zorder=3)
    ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.set_aspect("equal")
    ax.set_xlabel(f"{LABEL[b]}: plot F1"); ax.set_ylabel(f"{LABEL[a]}: plot F1")
    ax.set_title(f"Higher on {int((yv > x).sum())} of {len(rr)} plots", loc="left")
    save(fig, out, f"fig14_field_{a}_vs_{b}")


if __name__ == "__main__":
    rows = [r for r in json.loads(Path(sys.argv[1]).read_text()) if not r["shifted"]]
    out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    by_crown(rows, out)
    a, b = (sys.argv[3], sys.argv[4]) if len(sys.argv) > 4 else ("scatr_als20", "rs_ft_small")
    pairwise(rows, out, a, b)
