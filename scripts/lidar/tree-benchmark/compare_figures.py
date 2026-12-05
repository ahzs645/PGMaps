"""Figures for compare_methods.py: agreement matrices, how each method's trees sit against FAIB's,
split and merge counts, stems per plot, tree heights, crown maps and side views of chosen plots."""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402

from compare_methods import FAMILY, FAMILY_COLOR, MIN_H, SHORT  # noqa: E402

INK, INK2, GRID, SURF = "#191919", "#666666", "#e5e5e5", "#ffffff"
SLOT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"]
BLUES = LinearSegmentedColormap.from_list("blues", ["#f3f8fe", "#a9cdf5", "#257de0", "#0b3a73"])
MAP_PLOTS = ("p2", "p4", "p7")
MAP_METHODS = ["lidr_dalponte2016", "lidr_silva2016", "foresttools_ref", "foresttools_small",
               "lidr_li2012", "treeiso", "scatr_als20", "satv2_v2", "satv2_v3"]
SIDE_METHODS = ["lidr_dalponte2016", "foresttools_small", "lidr_li2012", "treeiso", "scatr_als20", "satv2_v3"]

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 9, "axes.edgecolor": GRID, "axes.labelcolor": INK2,
    "xtick.color": INK2, "ytick.color": INK2, "axes.titlecolor": INK, "axes.titlesize": 10,
    "axes.titleweight": "bold", "axes.spines.top": False, "axes.spines.right": False,
    "figure.facecolor": SURF, "axes.facecolor": SURF, "savefig.dpi": 160, "savefig.bbox": "tight",
})


def name(m):
    return SHORT.get(m, m)


def save(fig, out: Path, stem: str):
    fig.savefig(out / f"{stem}.png")
    plt.close(fig)
    print("  figure", stem)


def matrix(ax, M, labels, title, fmt="{:.2f}", vmax=1.0):
    im = ax.imshow(M, cmap=BLUES, vmin=0, vmax=vmax)
    ax.set_xticks(range(len(labels)), labels, rotation=55, ha="right")
    ax.set_yticks(range(len(labels)), labels)
    for i in range(M.shape[0]):
        for j in range(M.shape[1]):
            v = M[i, j]
            if np.isnan(v):
                continue
            ax.text(j, i, fmt.format(v), ha="center", va="center", fontsize=6.5,
                    color=SURF if v > 0.55 * vmax else INK)
    ax.set_title(title, loc="left")
    for s in ax.spines.values():
        s.set_visible(False)
    ax.tick_params(length=0)
    return im


def label_colors(labels: np.ndarray):
    """A colour per label, spread by the golden ratio so neighbours rarely share a hue."""
    import colorsys
    u = np.unique(labels[labels > 0])
    rng = np.random.default_rng(7)
    perm = rng.permutation(len(u))
    cols = {}
    for k, lab in enumerate(u):
        hue = (perm[k] * 0.618034) % 1.0
        r, g, b = colorsys.hls_to_rgb(hue, 0.55 + 0.15 * ((perm[k] // 7) % 2), 0.65)
        cols[lab] = (r, g, b)
    return cols


def crown_raster(plot, lab, cell=0.5):
    x0, y0, x1, y1 = plot.core
    sel = plot.crown & (lab > 0)
    nx, ny = int((x1 - x0) / cell), int((y1 - y0) / cell)
    img = np.ones((ny, nx, 3))
    if not sel.any():
        return img
    i = ((y1 - plot.ay[sel]) // cell).astype(int).clip(0, ny - 1)
    j = ((plot.ax[sel] - x0) // cell).astype(int).clip(0, nx - 1)
    h, l = plot.h[sel], lab[sel]
    o = np.lexsort((h, j, i))  # last of each cell is its highest return
    i, j, l = i[o], j[o], l[o]
    cols = label_colors(l)
    for a, b, c in zip(i, j, l):
        img[a, b] = cols[c]
    return img


def figures(R, picture, out: Path, all_tops, methods_l):
    shown = [m for m in all_tops if m != "forestformer3d"]
    # 1. tops agreement
    M = np.array([[R["tops_pair"].get(a, {}).get(b, np.nan) for b in shown] for a in shown])
    fig, ax = plt.subplots(figsize=(7.6, 6.6))
    im = matrix(ax, M, [name(m) for m in shown],
                "Do they find the same trees? Tree-top agreement (F1, tops within 3 m), all 8 plots")
    fig.colorbar(im, ax=ax, shrink=0.7, label="F1")
    save(fig, out, "fig1_tops_agreement")

    # 2. crowns: same crown share and point agreement
    ml = [m for m in methods_l if m != "forestformer3d"]
    S = np.full((len(ml), len(ml)), np.nan); A = S.copy()
    for i, a in enumerate(ml):
        for j, b in enumerate(ml):
            if i == j:
                S[i, j] = A[i, j] = 1.0
                continue
            k = f"{a}|{b}" if f"{a}|{b}" in R["crown_pair"] else f"{b}|{a}"
            c = R["crown_pair"].get(k)
            if c:
                S[i, j] = c["same_share"] if c["same_share"] is not None else np.nan
                A[i, j] = c["ari_median"] if c["ari_median"] is not None else np.nan
    fig, axs = plt.subplots(1, 2, figsize=(13, 5.8))
    matrix(axs[0], S, [name(m) for m in ml], "Same crowns: share of crowns matched at IoU ≥ 0.5")
    im = matrix(axs[1], A, [name(m) for m in ml], "Same returns together: adjusted Rand index (median plot)")
    axs[1].set_yticklabels([])
    fig.colorbar(im, ax=axs, shrink=0.7)
    save(fig, out, "fig2_crown_agreement")

    # 3. fate of each method's trees against FAIB's tops
    rows = [m for m in shown if m != "faib"]
    E = R["extra"]
    fig, ax = plt.subplots(figsize=(8.5, 5.4))
    y = np.arange(len(rows))
    parts = [("matched", "Also a FAIB top", SLOT[0]), ("canopy_extra", "Extra tree in the canopy", SLOT[1]),
             ("under", "Under the canopy (≥ 3 m below its surface)", SLOT[2])]
    left = np.zeros(len(rows))
    for k, lab, col in parts:
        v = np.array([E[m][k] for m in rows], float)
        ax.barh(y, v, left=left, color=col, label=lab, height=0.62, edgecolor=SURF, linewidth=1)
        left += v
    faib_n = sum(1 for _ in R["trees"]["faib"])
    ax.axvline(faib_n, color=INK, lw=1, ls="--")
    ax.text(faib_n, -0.75, f" FAIB tops: {faib_n}", va="bottom", fontsize=8, color=INK)
    for yi, m in enumerate(rows):
        ax.text(left[yi] + 15, yi, f"{int(left[yi])}  (misses {E[m]['faib_missed']} FAIB tops)", va="center",
                fontsize=7.5, color=INK2)
    ax.set_yticks(y, [name(m) for m in rows]); ax.invert_yaxis()
    ax.set_xlabel("Trees ≥ 5 m in the eight 60 m cores")
    ax.set_title("Where each method's trees sit against FAIB's treetops", loc="left", pad=26)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=3, frameon=False, fontsize=8)
    ax.grid(axis="x", color=GRID); ax.set_axisbelow(True)
    save(fig, out, "fig3_tree_fate")

    # 4. split and merge against Dalponte's crowns
    ref = "lidr_dalponte2016"
    others = [m for m in ml if m != ref]
    cut, join, refn = [], [], []
    for m in others:
        k = f"{ref}|{m}" if f"{ref}|{m}" in R["crown_pair"] else f"{m}|{ref}"
        c = R["crown_pair"][k]
        if k.startswith(ref):  # a = Dalponte, b = m
            cut.append(c["merged_by_a"]); join.append(c["split_by_a"])
        else:
            cut.append(c["split_by_a"]); join.append(c["merged_by_a"])
        refn.append(c["crowns_a"] if k.startswith(ref) else c["crowns_b"])
    fig, ax = plt.subplots(figsize=(8, 4.6))
    y = np.arange(len(others))
    ax.barh(y - 0.18, cut, height=0.34, color=SLOT[1], label="Dalponte crowns it cuts into 2+ pieces")
    ax.barh(y + 0.18, join, height=0.34, color=SLOT[0], label="Its crowns that join 2+ Dalponte crowns")
    ax.set_yticks(y, [name(m) for m in others]); ax.invert_yaxis()
    ax.set_xlabel(f"Crowns (Dalponte has {refn[0]} with ≥ 20 core returns)")
    ax.set_title("Splitting and merging, against lidR Dalponte's crowns", loc="left", pad=26)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2, frameon=False, fontsize=8)
    ax.grid(axis="x", color=GRID); ax.set_axisbelow(True)
    save(fig, out, "fig4_split_merge")

    # 5. consensus on FAIB's tops
    cons = np.array([c[1] for c in R["consensus"]])
    nv = max(c[2] for c in R["consensus"])
    fig, ax = plt.subplots(figsize=(7, 3.6))
    ax.bar(np.arange(nv + 1), np.bincount(cons, minlength=nv + 1), color=SLOT[0], width=0.7)
    ax.set_xticks(range(nv + 1))
    ax.set_xlabel(f"Methods (of {nv}) with a tree within 3 m of the FAIB top")
    ax.set_ylabel("FAIB tops")
    ax.set_title("How many methods find each FAIB treetop", loc="left")
    ax.grid(axis="y", color=GRID); ax.set_axisbelow(True)
    save(fig, out, "fig5_consensus")

    # 6. stems per hectare by plot
    pids = list(R["plots"])
    fig, ax = plt.subplots(figsize=(10, 4.8))
    fams = list(FAMILY_COLOR)
    for fi, fam in enumerate(fams):
        ms = [m for m in shown if FAMILY[m] == fam and m != "faib"]
        for k, m in enumerate(ms):
            xs = np.arange(len(pids)) + (fi - 1.5) * 0.17 + (k - (len(ms) - 1) / 2) * 0.03
            ys = [R["plots"][p]["stems_per_ha"].get(m, np.nan) for p in pids]
            ax.scatter(xs, ys, s=22, color=FAMILY_COLOR[fam], edgecolor=SURF, linewidth=0.6,
                       label=fam if k == 0 else None, zorder=3)
    for i, p in enumerate(pids):
        v = R["plots"][p]["vri_stems_per_ha"]
        ax.plot([i - 0.4, i + 0.4], [v, v], color=INK, lw=1.6, zorder=4, label="VRI live stems/ha" if i == 0 else None)
        f = R["plots"][p]["stems_per_ha"]["faib"]
        ax.scatter([i], [f], marker="D", s=34, color=SURF, edgecolor=INK, lw=1.4, zorder=5,
                   label="FAIB eVRI tops/ha" if i == 0 else None)
    ax.set_xticks(range(len(pids)), [f"{p}\n{R['plots'][p]['group']}\n{R['plots'][p]['hclass']}" for p in pids])
    ax.set_ylabel("Trees ≥ 5 m per hectare")
    ax.set_title("Stems per hectare in each plot core, by method family", loc="left")
    ax.legend(ncol=3, frameon=False, fontsize=8, loc="upper left")
    ax.grid(axis="y", color=GRID); ax.set_axisbelow(True)
    save(fig, out, "fig6_stems_per_plot")

    # 7. tree heights
    hs = {m: np.array([t[1] for t in R["trees"][m]]) for m in shown}
    bins = np.arange(MIN_H, 36, 1.0)
    sel = ["faib", "lidr_dalponte2016", "foresttools_small", "lidr_li2012", "treeiso", "scatr_als20", "satv2_v3",
           "satv2_v2", "lidr_silva2016"]
    fig, axs = plt.subplots(3, 3, figsize=(10, 6.6), sharex=True, sharey=True)
    fh, _ = np.histogram(hs["faib"], bins)
    for ax, m in zip(axs.ravel(), sel):
        h, _ = np.histogram(hs[m], bins)
        ax.bar(bins[:-1] + 0.5, h, width=0.86, color=FAMILY_COLOR[FAMILY[m]])
        ax.step(bins[:-1], fh, where="post", color=INK, lw=1)
        ax.set_title(f"{name(m)}  ({len(hs[m])})", loc="left", fontsize=9)
        ax.grid(axis="y", color=GRID); ax.set_axisbelow(True)
    for ax in axs[-1]:
        ax.set_xlabel("Tree height m")
    fig.suptitle("Tree heights, all plots (bars: method; line: FAIB's tops)", x=0.01, ha="left",
                 fontweight="bold", fontsize=10)
    fig.tight_layout()
    save(fig, out, "fig7_heights")

    # 8. crown maps and 9. side views
    for pid in MAP_PLOTS:
        if pid not in picture:
            continue
        plot, labs, tops = picture[pid]
        x0, y0, x1, y1 = plot.core
        fig, axs = plt.subplots(2, 5, figsize=(15, 6.6))
        ax = axs[0, 0]
        ci0 = int(plot.chm_origin[1] - y1); cj0 = int(x0 - plot.chm_origin[0])
        chm = plot.chm[ci0:ci0 + int(y1 - y0), cj0:cj0 + int(x1 - x0)]
        ax.imshow(chm, cmap="Greens", extent=(0, x1 - x0, 0, y1 - y0), vmin=0)
        f = tops["faib"]
        ax.scatter(f[:, 0] - x0, f[:, 1] - y0, s=6, color=INK)
        ax.set_title(f"Canopy height, FAIB tops ({len(f)})", loc="left", fontsize=9)
        for ax, m in zip(axs.ravel()[1:], MAP_METHODS):
            if m not in labs:
                ax.axis("off"); continue
            ax.imshow(crown_raster(plot, labs[m]), extent=(0, x1 - x0, 0, y1 - y0), interpolation="nearest")
            t = tops[m]
            ax.scatter(t[:, 0] - x0, t[:, 1] - y0, s=5, color=INK)
            ax.set_title(f"{name(m)} ({len(t)})", loc="left", fontsize=9)
        for ax in axs.ravel():
            ax.set_xticks([]); ax.set_yticks([])
            for s in ax.spines.values():
                s.set_visible(True); s.set_color(GRID)
        p = R["plots"][pid]
        fig.suptitle(f"{pid}: {p['group']}, {p['hclass']} (p95 {p['p95']:.1f} m), the 60 m core from above. "
                     "Each colour is one tree as the method draws it, seen from the top; dots are tree tops.",
                     x=0.01, ha="left", fontsize=10, fontweight="bold")
        fig.tight_layout()
        save(fig, out, f"fig8_crowns_{pid}")

        # side view: a 6 m strip across the core, west to east
        cy = (y0 + y1) / 2
        strip = plot.crown & (np.abs(plot.ay - cy) <= 3)
        fig, axs = plt.subplots(len(SIDE_METHODS), 1, figsize=(12, 1.75 * len(SIDE_METHODS)), sharex=True)
        for ax, m in zip(axs, SIDE_METHODS):
            if m not in labs:
                ax.axis("off"); continue
            lab = labs[m][strip]
            cols = label_colors(lab)
            c = np.array([cols.get(v, (0.78, 0.78, 0.78)) if v > 0 else (0.82, 0.82, 0.82) for v in lab])
            ax.scatter(plot.ax[strip] - x0, plot.h[strip], s=0.6, c=c, linewidths=0)
            ax.set_ylabel("m", rotation=0)
            ax.set_title(name(m), loc="left", fontsize=9)
            ax.set_ylim(0, max(5, np.nanmax(plot.h[strip]) + 1))
        axs[-1].set_xlabel("Metres across the core, west to east (a 6 m strip through its middle; grey: no tree)")
        fig.suptitle(f"{pid}: side view, each colour one tree", x=0.01, ha="left", fontsize=10, fontweight="bold")
        fig.tight_layout()
        save(fig, out, f"fig9_side_{pid}")


def speed_figure(results_json: Path, out: Path):
    """Run time against agreement with FAIB's tops, from score.py's results.json."""
    r = json.loads(Path(results_json).read_text())
    plots = r["plots"]
    pts = []
    for m, recs in r["methods"].items():
        ok = [rec for rec in recs.values() if rec.get("measured") and rec["measured"]["returncode"] == 0]
        if not ok:
            continue
        wall = float(np.median([rec["measured"]["wall_s"] for rec in ok]))
        tp = n_ref = n_m = 0
        for pid, rec in recs.items():
            v = rec.get("vs_faib")
            if not v:
                continue
            tp += v["tp"]; n_ref += plots[pid]["faib_treetops"]
            n_m += round(v["tp"] / v["precision"]) if v["precision"] else 0
        f1 = 2 * tp / (n_m + n_ref) if n_m + n_ref else 0.0
        pts.append((m, wall, f1))
    fig, ax = plt.subplots(figsize=(8.5, 5))
    for m, wall, f1 in pts:
        fam = FAMILY.get(m, "CHM local maxima")
        ax.scatter(wall, f1, s=60, color=FAMILY_COLOR[fam], edgecolor=SURF, linewidth=1.5, zorder=3)
        ax.annotate(name(m), (wall, f1), xytext=(6, -11 if m == "lidr_li2012" else 3), textcoords="offset points",
                    fontsize=8, color=INK)
    ax.set_xscale("log")
    ax.set_xlabel("Median wall time per 1 ha plot, seconds (log scale)")
    ax.set_ylabel("Agreement with FAIB's tops (F1)")
    ax.set_ylim(-0.03, 1.03)
    ax.set_title("Run time against agreement with FAIB's treetops", loc="left", pad=26)
    for fam, col in FAMILY_COLOR.items():
        ax.scatter([], [], color=col, s=40, label=fam)
    ax.legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=4, frameon=False, fontsize=8)
    ax.grid(color=GRID); ax.set_axisbelow(True)
    save(fig, out, "fig0_time_vs_agreement")


def ports_figure(ports_json: Path, out: Path):
    """Python rewrites against the R originals: agreement and own time, from compare_ports.py."""
    P = json.loads(Path(ports_json).read_text())
    rows = list(P)
    lab = {"faib_lmf": "FAIB-style lmf", "dalponte2016": "Dalponte 2016", "silva2016": "Silva 2016",
           "ft_small": "ForestTools 0.04", "ft_ref": "ForestTools 0.06", "ft_large": "ForestTools 0.10",
           "li2012_pdal": "Li 2012 (PDAL)"}
    fig, axs = plt.subplots(1, 2, figsize=(12, 4.2), gridspec_kw={"width_ratios": [1.4, 1]})
    y = np.arange(len(rows))
    keys = [("tops_f1_1m", "Same tops (within 1 m)", SLOT[0]), ("same_crowns", "Same crowns (IoU ≥ 0.5)", SLOT[1]),
            ("ari", "Same returns together (ARI)", SLOT[2])]
    for k, (key, text, col) in enumerate(keys):
        v = [P[m]["summary"].get(key) for m in rows]
        v = [np.nan if x is None else x for x in v]
        axs[0].barh(y + (k - 1) * 0.26, v, height=0.24, color=col, label=text)
    axs[0].set_yticks(y, [lab.get(m, m) for m in rows]); axs[0].invert_yaxis(); axs[0].set_xlim(0, 1)
    axs[0].set_xlabel("Agreement with the R original (median plot)")
    axs[0].set_title("Python rewrite against R", loc="left", pad=26)
    axs[0].legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=3, frameon=False, fontsize=8)
    axs[0].grid(axis="x", color=GRID); axs[0].set_axisbelow(True)
    tr = [m for m in rows if P[m]["summary"].get("py_wall_s") and P[m]["summary"].get("r_wall_s")]
    yi = np.array([rows.index(m) for m in tr])
    axs[1].barh(yi - 0.18, [P[m]["summary"]["r_wall_s"] for m in tr], height=0.34, color=INK2, label="R (lidR / ForestTools)")
    axs[1].barh(yi + 0.18, [P[m]["summary"]["py_wall_s"] for m in tr], height=0.34, color=SLOT[0], label="Python")
    axs[1].set_yticks(y, [""] * len(rows)); axs[1].set_ylim(len(rows) - 0.5, -0.5)
    axs[1].set_xlabel("Wall seconds per 1 ha plot, same Colab VM (median)")
    axs[1].set_title("Time, start-up and file reading included", loc="left", pad=26)
    axs[1].legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2, frameon=False, fontsize=8)
    axs[1].grid(axis="x", color=GRID); axs[1].set_axisbelow(True)
    fig.tight_layout()
    save(fig, out, "fig10_python_vs_r")


def lang_figure(r_py_json: Path, r_rs_json: Path, times_tsv: Path, out: Path):
    """R, Python and Rust on the same plots and VM (lang_bench.sh): agreement of each rewrite with R,
    from compare_ports.py with prefixes r_ against py_ and rs_, and median wall time per plot."""
    A = {"Python": json.loads(Path(r_py_json).read_text()), "Rust": json.loads(Path(r_rs_json).read_text())}
    lab = {"faib_lmf": "FAIB-style lmf", "dalponte2016": "Dalponte 2016", "silva2016": "Silva 2016",
           "ft_small": "ForestTools 0.04", "ft_ref": "ForestTools 0.06", "ft_large": "ForestTools 0.10"}
    rows = [m for m in lab if m in A["Python"]]
    T = {}
    for line in Path(times_tsv).read_text().splitlines()[1:]:
        lang, m, _p, _rep, wall, rc = line.split("\t")
        if rc == "0":
            T.setdefault((lang, m), []).append(float(wall))
    fig, axs = plt.subplots(1, 2, figsize=(12, 4.4), gridspec_kw={"width_ratios": [1.2, 1]})
    y = np.arange(len(rows))
    bars = [("Python", "tops_f1_1m", "Python: same tops (1 m)", SLOT[0], 0.55),
            ("Python", "same_crowns", "Python: same crowns", SLOT[0], 1.0),
            ("Rust", "tops_f1_1m", "Rust: same tops (1 m)", SLOT[1], 0.55),
            ("Rust", "same_crowns", "Rust: same crowns", SLOT[1], 1.0)]
    for k, (lang, key, text, col, alpha) in enumerate(bars):
        v = [A[lang].get(m, {}).get("summary", {}).get(key) for m in rows]
        v = [np.nan if x is None else x for x in v]
        axs[0].barh(y + (k - 1.5) * 0.2, v, height=0.18, color=col, alpha=alpha, label=text)
    axs[0].set_yticks(y, [lab[m] for m in rows]); axs[0].invert_yaxis(); axs[0].set_xlim(0.5, 1)
    axs[0].set_xlabel("Agreement with R (median plot)")
    axs[0].set_title("Each rewrite against the R original", loc="left", pad=40)
    axs[0].legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=2, frameon=False, fontsize=8)
    axs[0].grid(axis="x", color=GRID); axs[0].set_axisbelow(True)
    for k, (lang, name, col) in enumerate([("r", "R (lidR / ForestTools)", INK2), ("py", "Python", SLOT[0]), ("rs", "Rust", SLOT[1])]):
        v = [float(np.median(T[(lang, m)])) if (lang, m) in T else np.nan for m in rows]
        axs[1].barh(y + (k - 1) * 0.27, v, height=0.25, color=col, label=name)
        for yy, vv in zip(y + (k - 1) * 0.27, v):
            if np.isfinite(vv):
                axs[1].text(vv + 0.1, yy, f"{vv:.1f}", va="center", fontsize=7, color=INK2)
    axs[1].set_yticks(y, [""] * len(rows)); axs[1].set_ylim(len(rows) - 0.5, -0.5)
    axs[1].set_xlabel("Wall seconds per 1 ha plot, same Colab VM and cores (median)")
    axs[1].set_title("Time, start-up and file reading included", loc="left", pad=40)
    axs[1].legend(loc="lower left", bbox_to_anchor=(0, 1.0), ncol=3, frameon=False, fontsize=8)
    axs[1].grid(axis="x", color=GRID); axs[1].set_axisbelow(True)
    fig.tight_layout()
    save(fig, out, "fig12_r_python_rust")
