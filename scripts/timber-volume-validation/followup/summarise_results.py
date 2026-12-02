#!/usr/bin/env python3
"""Create compact tables, paired-cohort diagnostics and a figure from frozen results."""
import json
from collections import Counter
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from compare_models import metrics, prepare

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "results"
rows = json.loads((OUT / "metrics.json").read_text())
predictions = json.loads((OUT / "predictions.json").read_text())
plots = json.loads((ROOT / "evidence/plots_all_reconstructed.json").read_text())

labels = {
    "vri_as_published": "VRI published values",
    "vri_study_masked": "VRI with study forest mask",
    "lidar_original_ols": "Existing linear LiDAR form",
    "lidar_height_cover": "Height × cover regression",
    "lidar_ridge": "Regularized LiDAR regression",
    "lidar_log1p": "Log-volume LiDAR regression",
    "lidar_random_forest": "LiDAR random forest",
    "vri_ratio_calibrated": "VRI ratio calibration",
    "vri_offset_calibrated": "VRI additive calibration",
    "vri_lidar_residual_ridge": "VRI + LiDAR residual correction",
    "vri_lidar_joint_ridge": "Joint VRI–LiDAR regression",
    "vri_lidar_joint_forest": "Joint VRI–LiDAR random forest",
}
by_key = {(r["support"], r["subset"], r["validation"], r["model"]): r for r in rows}

# Re-evaluate broad-training and recent-training models on identical recent
# test sites. TSA partitions are fixed by name, so the entire target TSA was
# excluded from BOTH training sets. This is deliberately not attempted for
# separately balanced spatial folds, whose assignments differ by cohort.
paired = []
for support in ("window60", "cell20"):
    for model in labels:
        broad = {p["site"]: p for p in predictions if p["support"] == support and p["subset"] == "paired_vri" and p["validation"] == "leave_tsa_out" and p["model"] == model}
        recent = {p["site"]: p for p in predictions if p["support"] == support and p["subset"] == "recent3_paired" and p["validation"] == "leave_tsa_out" and p["model"] == model}
        common = sorted(broad.keys() & recent.keys())
        if not common:
            continue
        for site in common:
            assert broad[site]["fold"] == recent[site]["fold"]
            assert broad[site]["observed"] == recent[site]["observed"]
        y = [recent[k]["observed"] for k in common]
        a = metrics(y, [broad[k]["predicted"] for k in common])
        b = metrics(y, [recent[k]["predicted"] for k in common])
        paired.append(dict(model=model, support=support, test_n=len(common),
                           broad_training=a, recent_training=b,
                           fold="leave_tsa_out", test_sites=common))
(OUT / "common_recent_holdout.json").write_text(json.dumps(paired, indent=2)+"\n")

prepared, exclusions = prepare(plots, "cell20")
all_paired = [r for r in prepared if r["vri"] is not None and r["raw_vri"] is not None]
recent = [r for r in all_paired if abs(r["gap"]) <= 3]
study_paired = [r for r in prepared if r["vri"] is not None]
extra = dict(original_selected=len(plots), lidar_eligible=len(prepared), exclusions=exclusions,
             study_mask_paired=len(study_paired), raw_volume_paired=len(all_paired),
             raw_missing_treed=sum(r["raw_vri"] is None and r["vri"] is None for r in prepared),
             raw_missing_explicit_nontreed=sum(r["raw_vri"] is None and r["vri"] == 0 for r in prepared),
             recent_paired=len(recent), recent_tsa_counts=dict(Counter(r["tsa"] for r in recent)),
             paired_tsa_counts=dict(Counter(r["tsa"] for r in all_paired)),
             recent_establishment_counts=dict(Counter(r["establishment"] for r in recent)),
             recent_all_single_fixed=all(r["single_fixed_area"] for r in recent),
             nontreed_positive_raw=sum(r["raw_vri"] is not None and r["raw_vri"] > 0 and r["vri"] == 0 for r in prepared),
             minimum_recent_area_ha=min(r["plot_area_ha"] for r in recent),
             maximum_recent_area_ha=max(r["plot_area_ha"] for r in recent))
(OUT / "cohort_explanation.json").write_text(json.dumps(extra, indent=2)+"\n")

table = ["# Head-to-head results", "", "Frozen public-data rerun; 20 m predictor cells, leave-one-TSA-out.", "",
         "RMSE% = 100 × RMSE / mean observed volume. Bias% uses the same denominator.", "",
         "| Model | All paired n=134 RMSE% | Bias% | Recent single plots n=51 RMSE% | Bias% | Recent spatial RMSE% |",
         "| --- | ---: | ---: | ---: | ---: | ---: |"]
for model, label in labels.items():
    a = by_key["cell20", "paired_vri", "leave_tsa_out", model]
    b = by_key["cell20", "recent3_paired", "leave_tsa_out", model]
    c = by_key["cell20", "recent3_paired", "spatial50km_buffer2km", model]
    table.append(f"| {label} | {a['rmse_pct']:.1f} | {a['bias_pct']:+.1f} | {b['rmse_pct']:.1f} | {b['bias_pct']:+.1f} | {c['rmse_pct']:.1f} |")
table += ["", "The columns represent different populations, so their RMSE percentages are not a controlled test of date filtering.",
          "Recent observations are all single fixed-area plots; time, support, geography and sampling program are confounded.",
          "The separate common_recent_holdout.json compares training cohorts on exactly the same 51 test sites.", "",
          "## Same recent test sites, different training cohorts", "",
          "| Model | n | Broad training RMSE% | Recent-only training RMSE% |", "| --- | ---: | ---: | ---: |"]
for p in paired:
    if p["support"] == "cell20":
        table.append(f"| {labels[p['model']]} | {p['test_n']} | {p['broad_training']['rmse_pct']:.1f} | {p['recent_training']['rmse_pct']:.1f} |")
(OUT / "head-to-head.md").write_text("\n".join(table)+"\n")

models = ["vri_as_published", "lidar_original_ols", "lidar_random_forest", "vri_lidar_joint_ridge", "vri_lidar_residual_ridge", "lidar_log1p"]
colors = ["#7a8288", "#257166", "#4a86ad", "#8264a5", "#8264a5", "#c47932"]
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 11})
fig, axes = plt.subplots(1, 2, figsize=(13.8, 6.4), sharey=True)
fig.patch.set_facecolor("#fafaf7")
for ax, subset, title in zip(axes, ["paired_vri", "recent3_paired"], ["134 records with numeric VRI", "51 recent, single fixed-area plots"]):
    values = [by_key["cell20", subset, "leave_tsa_out", m]["rmse_pct"] for m in models]
    ax.set_facecolor("#fafaf7")
    ax.barh(np.arange(len(models)), values, color=colors, height=.62)
    for y, v in enumerate(values):
        ax.text(v+1.1, y, f"{v:.1f}%", va="center", fontsize=11, color="#25343a")
    ax.set_xlim(0, 95)
    ax.set_xticks([0,20,40,60,80])
    ax.xaxis.grid(True, alpha=.18)
    ax.set_axisbelow(True)
    ax.set_title(title, loc="left", fontsize=12, weight="bold", pad=18)
    ax.set_xlabel("Relative RMSE — lower is better", labelpad=12)
    ax.spines[["top", "right", "left"]].set_visible(False)
    ax.spines["bottom"].set_color("#c9d0ce")
    ax.tick_params(axis="y", length=0, pad=10)
axes[0].set_yticks(np.arange(len(models)), [labels[m] for m in models])
axes[0].invert_yaxis()
fig.suptitle("Which volume calculations improved the held-out estimates?", fontsize=17, weight="bold", x=.035, ha="left", y=.97, color="#183e36")
fig.text(.035,.905,"20 m LiDAR predictors · each timber supply area held out in turn · net live volume at 12.5 cm", fontsize=11, color="#526461")
fig.text(.035,.08,"Same test records for every method within each panel. The two panels represent different forests.\nErrors are percentages of the measured mean, not block-level confidence intervals. All models remain exploratory.", fontsize=10, color="#526461", linespacing=1.5)
fig.subplots_adjust(left=.255, right=.97, top=.8, bottom=.23, wspace=.15)
fig.savefig(OUT/"model-comparison.png", dpi=180, facecolor=fig.get_facecolor())
fig.savefig(OUT/"model-comparison.svg", facecolor=fig.get_facecolor())
print(json.dumps(extra, indent=2))
print("Wrote head-to-head tables, common holdout diagnostics and model-comparison figure.")
