"""Our bare earth, CHM and slope classes against FAIB's own tile, cell for cell on FAIB's grid.

    python compare_basics.py <our bem_chm.tif> <FAIB bem_chm.tif> <out dir> [--figure title]

FAIB delivers no slope, so slope is compared the only fair way: the same slope code run on FAIB's
bare earth and on ours, class for class. Any difference then comes from the bare earth alone.

"Interior" leaves out the 50 m round the tile's edge: FAIB read its neighbours' returns 20 m past the
edge and this run read the one tile, so the ground there is triangulated from different returns.
Writes compare.json and, with --figure, basics.png (CHM, shaded bare earth, slope classes).
"""

import argparse
import json
import sys
from pathlib import Path

import cupy as cp
import numpy as np
import rasterio

sys.path.insert(0, str(Path(__file__).resolve().parent))
from basics_gpu import NO_CLASS, SLOPE_LABELS, SMOOTH_CELLS, horn_slope_percent, slope_classes, smoothed  # noqa: E402

EDGE_M = 50
# PGMaps' block-sheet slope colours (src/lib/forestry/blockSheet/styles.ts); under 20 % is left clear
SLOPE_COLOURS = [None, "#ffff73", "#a3ff73", "#73dfff", "#df73ff", "#ffaa00", "#ff7f7f", "#e81515"]


def read(path):
    with rasterio.open(path) as src:
        bands = src.read().astype(np.float32)
        if src.nodata is not None and not np.isnan(src.nodata):
            bands[bands == src.nodata] = np.nan
        return bands, src.transform, src.res[0]


def heights(ours, theirs, interior, identical_m):
    both = ~np.isnan(ours) & ~np.isnan(theirs)
    one = np.isnan(ours) != np.isnan(theirs)

    def stats(mask):
        d = (ours - theirs)[mask]
        a = np.abs(d)
        return {
            "cells": int(mask.sum()),
            "identical_share": round(float((a < identical_m).mean()), 4),
            "within_5cm": round(float((a <= 0.05).mean()), 4),
            "within_10cm": round(float((a <= 0.10).mean()), 4),
            "within_25cm": round(float((a <= 0.25).mean()), 4),
            "mae_m": round(float(a.mean()), 4),
            "bias_m": round(float(d.mean()), 4),
            "p99_abs_m": round(float(np.percentile(a, 99)), 3),
        }

    return {"all": stats(both), "interior": stats(both & interior), "filled_in_one_only": int(one.sum())}


def classes_of(bem, res, cells):
    z = cp.asarray(bem)
    if cells > 1:
        z = smoothed(z, cells)
    return cp.asnumpy(slope_classes(horn_slope_percent(z, res)))


def agreement(ours, theirs, interior):
    both = (ours != NO_CLASS) & (theirs != NO_CLASS)

    def stats(mask):
        o, t = ours[mask].astype(int), theirs[mask].astype(int)
        return {
            "cells": int(mask.sum()),
            "same_class": round(float((o == t).mean()), 4),
            "within_one_class": round(float((np.abs(o - t) <= 1).mean()), 4),
            "share_by_class_ours": [round(float((o == k).mean()), 4) for k in range(len(SLOPE_LABELS))],
            "share_by_class_faib_bem": [round(float((t == k).mean()), 4) for k in range(len(SLOPE_LABELS))],
        }

    return {"all": stats(both), "interior": stats(both & interior)}


def figure(path, chm, bem, classes, res, title):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import ListedColormap
    from matplotlib.patches import Patch

    dzdy, dzdx = np.gradient(np.nan_to_num(bem, nan=np.nanmean(bem)), res)
    slope = np.arctan(np.hypot(dzdx, dzdy))
    aspect = np.arctan2(-dzdx, dzdy)
    az, alt = np.radians(315), np.radians(45)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    shade[np.isnan(bem)] = np.nan
    fig, axes = plt.subplots(1, 3, figsize=(15, 5.4), dpi=110)
    im = axes[0].imshow(chm, cmap="Greens", vmin=0, vmax=40)
    fig.colorbar(im, ax=axes[0], shrink=0.7, label="m above ground")
    axes[0].set_title("Canopy height (CHM)")
    axes[1].imshow(shade, cmap="gray")
    axes[1].set_title("Bare earth (BEM), shaded")
    colours = ["#ffffff"] + SLOPE_COLOURS[1:]
    shown = np.where(classes == NO_CLASS, np.nan, classes.astype(float))
    axes[2].imshow(shade, cmap="gray", alpha=0.6)
    axes[2].imshow(np.where(shown == 0, np.nan, shown), cmap=ListedColormap(colours), vmin=-0.5, vmax=7.5, alpha=0.85,
                   interpolation="nearest")
    axes[2].set_title(f"Slope class, % (ground averaged over {SMOOTH_CELLS} m)")
    axes[2].legend(handles=[Patch(color=c, label=l) for c, l in zip(SLOPE_COLOURS[1:], SLOPE_LABELS[1:])],
                   loc="lower left", fontsize=7, framealpha=0.9)
    for ax in axes:
        ax.set_xticks([])
        ax.set_yticks([])
    fig.suptitle(title)
    fig.tight_layout()
    fig.savefig(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ours")
    ap.add_argument("faib")
    ap.add_argument("out", type=Path)
    ap.add_argument("--figure")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    ours, ot, res = read(a.ours)
    theirs, tt, _ = read(a.faib)
    if ot != tt or ours.shape != theirs.shape:
        raise SystemExit(f"grids differ: {ot} {ours.shape} vs {tt} {theirs.shape}")
    h, w = ours.shape[1:]
    edge = int(EDGE_M / res)
    interior = np.zeros((h, w), bool)
    interior[edge:-edge, edge:-edge] = True
    result = {
        "edge_left_out_m": EDGE_M,
        "bem": heights(ours[0], theirs[0], interior, 0.005),
        "chm": heights(ours[1], theirs[1], interior, 0.005),
        "slope_classes": SLOPE_LABELS,
        "slope_1m": agreement(classes_of(ours[0], res, 1), classes_of(theirs[0], res, 1), interior),
        f"slope_{SMOOTH_CELLS}m": agreement(classes_of(ours[0], res, SMOOTH_CELLS), classes_of(theirs[0], res, SMOOTH_CELLS), interior),
    }
    (a.out / "compare.json").write_text(json.dumps(result, indent=1))
    print(json.dumps(result))
    if a.figure:
        figure(a.out / "basics.png", ours[1], ours[0], classes_of(ours[0], res, SMOOTH_CELLS), res, a.figure)


if __name__ == "__main__":
    main()
