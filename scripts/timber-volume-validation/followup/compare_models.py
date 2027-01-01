#!/usr/bin/env python3
"""Exploratory, reproducible timber-volume model comparisons on public BC plots.

Input is the plots_all.json shape used by PGMaps b40aed7, with csm1/csm9,
ntwb125, VRI properties and plot/tile/date identifiers. This does not produce
an operational volume layer or a confidence interval for an arbitrary block.
All calibration, scaling and log retransformation are fitted inside each fold.
Hyperparameters below are fixed screening choices, not selected using test data.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np
from scipy.spatial.distance import cdist
from sklearn import __version__ as sklearn_version
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

COAST = {"Arrowsmith TSA", "North Island TSA", "Sunshine Coast TSA", "Pacific TSA", "GBR South TSA"}
LIDAR_MODELS = ["lidar_original_ols", "lidar_height_cover", "lidar_ridge", "lidar_log1p", "lidar_random_forest"]
PAIRED_MODELS = LIDAR_MODELS + ["vri_as_published", "vri_study_masked", "vri_ratio_calibrated", "vri_offset_calibrated", "vri_lidar_residual_ridge", "vri_lidar_joint_ridge", "vri_lidar_joint_forest"]


def number(v):
    try:
        v = float(v)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def metric_values(p, support):
    m = p.get("csm1" if support == "cell20" else "csm9") or {}
    # Reproduce the original study's explicitly reported fallback for window60.
    fallback = support == "window60" and number(m.get("chm_p95")) is None
    if fallback:
        m = p.get("csm1") or {}
    h, gap, sd = (number(m.get(k)) for k in ("chm_p95", "cov_gap", "chm_std"))
    if None in (h, gap, sd) or not 0 <= gap <= 1 or h < 0 or sd < 0:
        return None
    return (h, 1 - gap, sd, fallback)


def prepare(plots, support):
    rows, excluded = [], Counter()
    for p in plots:
        obs, gap = number(p.get("ntwb125")), number(p.get("gap"))
        if obs is None or obs < 0 or gap is None or not -10 <= gap <= 2:
            excluded["missing_target_or_outside_original_date_window"] += 1
            continue
        v = p.get("vri") or {}
        hy = str(v.get("HARVEST_DATE") or "")[:4]
        if hy.isdigit() and int(hy) >= int(p["meas_yr"]) - 1:
            excluded["harvest_since_measurement_under_original_rule"] += 1
            continue
        m = metric_values(p, support)
        if m is None:
            excluded["missing_or_invalid_required_lidar_metrics"] += 1
            continue
        h, cover, sd, fallback = m
        raw_vri_value = number(v.get("LIVE_STAND_VOLUME_125"))
        vri_value = raw_vri_value
        # Match the study's declared non-treed exclusion, but never zero a failed read.
        if v and "error" not in v and v.get("BCLCS_LEVEL_2") == "N":
            vri_value = 0.0
        elif v.get("BCLCS_LEVEL_2") != "T":
            vri_value = None
        visit = p.get("visit") or {}
        plot_count = number(visit.get("NO_PLOTS"))
        sample_type = visit.get("SAMP_TYP") or p.get("samp_typ")
        subplots = p.get("subplots") or []
        plot_area = number(subplots[0].get("PLOT_AREA_MAIN")) if len(subplots) == 1 else None
        rows.append(dict(site=str(p["site"]), tsa=p.get("tsa") or "Unassigned",
                         tile=p.get("tile"), kind=p.get("kind"), establishment=p.get("est"),
                         bec=p.get("bec"), utm_source=p.get("utm_source"),
                         x=number(p.get("x")), y=number(p.get("y")),
                         measured_year=p.get("meas_yr"), flight_date=p.get("lidar"),
                         gap=gap, obs=obs, vri=vri_value, raw_vri=raw_vri_value, p95=h, cover=cover, sd=sd,
                         fallback=fallback, plot_count=plot_count, sample_type=sample_type,
                         single_fixed_area=plot_count == 1 and sample_type == "F",
                         plot_area_ha=plot_area, vri_feature_id=v.get("FEATURE_ID"),
                         vri_projected_date=v.get("PROJECTED_DATE")))
    if len({r["site"] for r in rows}) != len(rows):
        raise ValueError("Duplicate sites: choose one visit/tile per site before benchmarking.")
    return rows, dict(excluded)


def features(rows, joint=False, log=False):
    if log:
        a = [[math.log1p(r["p95"]), r["cover"], math.log1p(r["sd"])] for r in rows]
    else:
        a = [[r["p95"], r["p95"] * r["cover"], r["cover"], r["sd"]] for r in rows]
    if joint:
        a = [x + [r["vri"]] for x, r in zip(a, rows)]
    return np.array(a, dtype=float)


def predict(model, train, test):
    y = np.array([r["obs"] for r in train])
    if model.startswith("vri_"):
        vt = np.array([r["vri"] for r in train])
        ve = np.array([r["vri"] for r in test])
    if model == "vri_as_published":
        return np.array([r["raw_vri"] for r in test])
    if model == "vri_study_masked":
        return ve
    if model == "vri_ratio_calibrated":
        if vt.sum() <= 0:
            raise ValueError("Cannot estimate a ratio from zero total VRI volume.")
        return ve * y.sum() / vt.sum()
    if model == "vri_offset_calibrated":
        return np.maximum(0, ve + np.mean(y - vt))
    if model == "lidar_height_cover":
        x = np.array([[r["p95"] * r["cover"]] for r in train])
        xe = np.array([[r["p95"] * r["cover"]] for r in test])
        fit = LinearRegression().fit(x, y)
        return np.maximum(0, fit.predict(xe))
    joint = model in ("vri_lidar_joint_ridge", "vri_lidar_joint_forest")
    log = model == "lidar_log1p"
    x, xe = features(train, joint, log), features(test, joint, log)
    if model == "lidar_original_ols":
        # np.linalg.lstsq matches the existing reference calculation exactly.
        x, xe = np.c_[np.ones(len(x)), x], np.c_[np.ones(len(xe)), xe]
        b, *_ = np.linalg.lstsq(x, y, rcond=None)
        return np.maximum(0, xe @ b)
    if log:
        fit = LinearRegression().fit(x, np.log1p(y))
        smearing = np.mean(np.exp(np.log1p(y) - fit.predict(x)))
        return np.maximum(0, np.exp(fit.predict(xe)) * smearing - 1)
    if model in ("lidar_random_forest", "vri_lidar_joint_forest"):
        fit = RandomForestRegressor(n_estimators=160, min_samples_leaf=5,
                                    max_features=1.0, random_state=20261201, n_jobs=1)
    else:
        fit = make_pipeline(StandardScaler(), Ridge(alpha=10.0))
    target = y - vt if model == "vri_lidar_residual_ridge" else y
    fit.fit(x, target)
    prediction = fit.predict(xe)
    if model == "vri_lidar_residual_ridge":
        prediction += ve
    return np.maximum(0, prediction)


def splits(rows, method):
    n = len(rows)
    if method == "original_random5":
        # This is the original paper/code split, for replication only.
        g = np.random.default_rng(1).integers(0, 5, n)
        for k in sorted(set(g)):
            yield str(k), np.flatnonzero(g != k), np.flatnonzero(g == k)
    elif method == "leave_tsa_out":
        g = np.array([r["tsa"] for r in rows])
        for k in sorted(set(g)):
            yield k, np.flatnonzero(g != k), np.flatnonzero(g == k)
    elif method == "spatial50km_buffer2km":
        xy = np.array([[r["x"], r["y"]] for r in rows])
        if not np.isfinite(xy).all():
            raise ValueError("Spatial validation requires valid projected metre coordinates.")
        g = [f"{math.floor(x/50000)}:{math.floor(y/50000)}" for x, y in xy]
        if len(set(g)) < 3:
            return
        cv = GroupKFold(n_splits=min(5, len(set(g))))
        for k, (train, test) in enumerate(cv.split(xy, groups=g)):
            # Preserve whole 50km blocks and remove training neighbours <2km away.
            train = train[cdist(xy[train], xy[test]).min(axis=1) >= 2000]
            yield str(k), train, test
    else:
        raise ValueError(method)


def metrics(obs, pred):
    obs, pred = np.asarray(obs), np.asarray(pred)
    error = pred - obs
    rmse = float(np.sqrt(np.mean(error ** 2)))
    denom = float(np.sum((obs - np.mean(obs)) ** 2))
    mean = float(np.mean(obs))
    return dict(n=len(obs), observed_mean=mean, bias=float(np.mean(error)),
                bias_pct=float(np.mean(error) / mean * 100) if mean != 0 else None,
                rmse=rmse, rmse_pct=rmse / mean * 100 if mean != 0 else None,
                mae=float(np.mean(np.abs(error))),
                r2=1-float(np.sum(error ** 2))/denom if denom > 0 else None)


def evaluate(rows, model, method):
    pred = np.full(len(rows), np.nan)
    fold_ids = [None] * len(rows)
    folds = []
    for name, tr, te in splits(rows, method):
        if len(tr) < 15 or len(te) == 0:
            folds.append(dict(name=name, training=len(tr), test=len(te), skipped=True))
            continue
        values = predict(model, [rows[i] for i in tr], [rows[i] for i in te])
        if not np.isfinite(values).all():
            raise ValueError(f"Nonfinite prediction in {model}, fold {name}; cannot drop failed predictions.")
        pred[te] = values
        for i in te:
            fold_ids[i] = name
        folds.append(dict(name=name, training=len(tr), test=len(te), skipped=False))
    ok = np.isfinite(pred)
    if not ok.any():
        return None, []
    result = metrics([r["obs"] for i, r in enumerate(rows) if ok[i]], pred[ok])
    result.update(model=model, validation=method, available_n=len(rows), folds=folds)
    predictions = [dict(site=r["site"], tsa=r["tsa"], tile=r["tile"],
                        observed=r["obs"], predicted=float(pred[i]), fold=fold_ids[i],
                        model=model, validation=method)
                   for i, r in enumerate(rows) if ok[i]]
    return result, predictions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    raw = args.input.read_bytes()
    plots = json.loads(raw)
    if isinstance(plots, dict):
        plots = plots.get("plots", plots.get("rows"))
    args.output.mkdir(parents=True, exist_ok=True)
    results, predictions, cohorts = [], [], {}
    for support in ("window60", "cell20"):
        rows, exclusions = prepare(plots, support)
        cohorts[support] = dict(n=len(rows), exclusions=exclusions,
                               tsa_counts=dict(Counter(r["tsa"] for r in rows)),
                               establishment_counts=dict(Counter(r["establishment"] for r in rows)),
                               coordinate_sources=dict(Counter(r["utm_source"] for r in rows)),
                               sample_support_counts=dict(Counter(f"{r['sample_type']}:{r['plot_count']}" for r in rows)),
                               date_gap_counts=dict(Counter(str(r["gap"]) for r in rows)),
                               fallback_to_single_cell=sum(r["fallback"] for r in rows))
        subsets = {
            "all_lidar": rows,
            "paired_vri": [r for r in rows if r["vri"] is not None and r["raw_vri"] is not None],
            "interior_paired": [r for r in rows if r["vri"] is not None and r["raw_vri"] is not None and r["tsa"] not in COAST],
            "recent3_paired": [r for r in rows if r["vri"] is not None and r["raw_vri"] is not None and abs(r["gap"]) <= 3],
            "non_psp_paired": [r for r in rows if r["vri"] is not None and r["raw_vri"] is not None and r["kind"] == "np"],
            "single_fixed_paired": [r for r in rows if r["vri"] is not None and r["raw_vri"] is not None and r["single_fixed_area"]],
            "single_fixed_recent3_paired": [r for r in rows if r["vri"] is not None and r["raw_vri"] is not None and r["single_fixed_area"] and abs(r["gap"]) <= 3],
        }
        for subset, rs in subsets.items():
            if len(rs) < 25:
                cohorts[support][subset] = dict(n=len(rs), skipped="fewer than 25 rows")
                continue
            models = LIDAR_MODELS if subset == "all_lidar" else PAIRED_MODELS
            methods = ["leave_tsa_out"]
            if subset in ("all_lidar", "paired_vri"):
                methods += ["original_random5", "spatial50km_buffer2km"]
            elif subset == "recent3_paired":
                methods += ["spatial50km_buffer2km"]
            for method in methods:
                for model in models:
                    result, pred = evaluate(rs, model, method)
                    if result is None:
                        continue
                    result.update(support=support, subset=subset)
                    results.append(result)
                    predictions.extend(dict(p, support=support, subset=subset) for p in pred)
            print(f"{support} {subset}: {len(rs)} observations", flush=True)
    metadata = dict(
        input_sha256=hashlib.sha256(raw).hexdigest(),
        input_name=args.input.name,
        numpy_version=np.__version__, sklearn_version=sklearn_version,
        target="Observed live net merchantable volume, m3/ha, 12.5cm DBH threshold",
        context="Exploratory refit of public plot labels; dates and plot/metric support are not corrected.",
        models_are_preselected=True,
        caveats=["No block-level validation or probability-sample inference.",
                 "Random folds are a replication diagnostic, not spatial transfer validation.",
                 "The recent subset is restricted to the original -10..+2 year cohort.",
                 "PSP and nonPSP net volumes use different published loss-factor bases.",
                 "Single fixed-area plots have varying areas; this subset does not by itself match raster support.",
                 "A mean of nine cell percentiles is not the pooled percentile of a 60m window.",
                 "Model and support selection on these results requires a new final holdout.",
                 "No missing VRI values are converted to zero; explicit non-treed exclusions are zero."])
    for name, value in (("metrics.json", results), ("predictions.json", predictions),
                        ("cohorts.json", cohorts), ("metadata.json", metadata)):
        (args.output/name).write_text(json.dumps(value, indent=2, allow_nan=False)+"\n")
    table = ["# Exploratory model comparison", "", "All figures are out-of-fold; errors are m³/ha.", "",
             "| Support | Cohort | Validation | Model | n | Bias % | RMSE % | R² |",
             "| --- | --- | --- | --- | ---: | ---: | ---: | ---: |"]
    for r in results:
        f = lambda value, digits: f"{value:.{digits}f}" if value is not None else "NA"
        table.append(f"| {r['support']} | {r['subset']} | {r['validation']} | {r['model']} | {r['n']} | {f(r['bias_pct'],1)} | {f(r['rmse_pct'],1)} | {f(r['r2'],3)} |")
    (args.output/"comparison.md").write_text("\n".join(table)+"\n")


if __name__ == "__main__":
    main()
