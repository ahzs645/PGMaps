"""Reproduce the published OLS comparison, distinguishing original and corrected CSM sampling."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np


PACKAGE = Path(__file__).resolve().parents[1]


def statistics(observed, predicted):
    y = np.asarray(observed, dtype=float)
    pred = np.asarray(predicted, dtype=float)
    ok = np.isfinite(y) & np.isfinite(pred)
    y, pred = y[ok], pred[ok]
    error = pred - y
    rmse = np.sqrt(np.mean(error**2))
    return {
        "n": int(len(y)),
        "mean_reference_m3ha": float(y.mean()),
        "mean_prediction_m3ha": float(pred.mean()),
        "bias_m3ha": float(error.mean()),
        "bias_pct_of_mean_reference": float(100 * error.mean() / y.mean()),
        "rmse_m3ha": float(rmse),
        "rmse_pct_of_mean_reference": float(100 * rmse / y.mean()),
        "r2_predictive": float(1 - np.sum(error**2) / np.sum((y - y.mean()) ** 2)),
    }


def predict_out_of_fold(features, y, groups):
    predictions = np.empty(len(y), dtype=float)
    for group in sorted(set(groups)):
        test = np.asarray([g == group for g in groups])
        coefficients = np.linalg.lstsq(features[~test], y[~test], rcond=None)[0]
        predictions[test] = np.maximum(0, features[test] @ coefficients)
    return predictions


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=PACKAGE / "evidence/plots_all_reconstructed.json")
    parser.add_argument("--output", type=Path, default=PACKAGE / "results/original-reproduction.json")
    args = parser.parse_args()
    payload = args.input.read_bytes()
    candidates = json.loads(payload)
    rows = []
    excluded = []
    for row in candidates:
        vri = row.get("vri") or {}
        harvest_year = str(vri.get("HARVEST_DATE") or "")[:4]
        if harvest_year and int(harvest_year) >= row["meas_yr"] - 1:
            excluded.append({"site": row["site"], "reason": "original harvest filter"})
            continue
        metrics = row["csm9"] if row["csm9"].get("chm_p95") is not None else row["csm1"]
        if metrics.get("chm_p95") is None:
            excluded.append({"site": row["site"], "reason": "no usable p95"})
            continue
        rows.append(row)

    y = np.asarray([r["ntwb125"] for r in rows], dtype=float)
    splits = {
        "random_5fold_seed1": np.random.default_rng(1).integers(0, 5, len(rows)).tolist(),
        "leave_one_tsa_out": [r["tsa"] for r in rows],
    }
    results = []
    for support in ["csm9", "csm1"]:
        for sampling, suffix in [("legacy_direct_albers_xy", "_legacy"), ("corrected_raster_crs", "")]:
            key = support + suffix
            feature_rows = []
            for row in rows:
                m = row[key]
                if support == "csm9" and m.get("chm_p95") is None:
                    m = row["csm1" + suffix]
                p95, cover, std = m["chm_p95"], 1 - m["cov_gap"], m["chm_std"]
                feature_rows.append([1, p95, p95 * cover, cover, std])
            x = np.asarray(feature_rows, dtype=float)
            if not np.isfinite(x).all():
                raise ValueError(f"{key}: missing predictors would change the shared cohort")
            for split, groups in splits.items():
                pred = predict_out_of_fold(x, y, groups)
                results.append({"support": support, "sampling": sampling, "split": split, **statistics(y, pred)})

    study_vri = [
        (row["vri"].get("LIVE_STAND_VOLUME_125") if row["vri"].get("BCLCS_LEVEL_2") == "T" else 0)
        for row in rows
    ]
    raw_vri = [row["vri"].get("LIVE_STAND_VOLUME_125") for row in rows]
    deltas = []
    for support in ["csm9", "csm1"]:
        for split in splits:
            selected = {r["sampling"]: r for r in results if r["support"] == support and r["split"] == split}
            legacy, corrected = selected["legacy_direct_albers_xy"], selected["corrected_raster_crs"]
            deltas.append({
                "support": support,
                "split": split,
                "rmse_m3ha_corrected_minus_legacy": corrected["rmse_m3ha"] - legacy["rmse_m3ha"],
                "bias_m3ha_corrected_minus_legacy": corrected["bias_m3ha"] - legacy["bias_m3ha"],
            })

    out = {
        "commit": "b40aed71e60ba119349f1db502ef553250f14063",
        "input_sha256": hashlib.sha256(payload).hexdigest(),
        "candidate_rows": len(candidates),
        "reference_rows": len(rows),
        "excluded": excluded,
        "target": "Compiled net merchantable live volume at 12.5 cm utilization; m3/ha",
        "model": "max(0, b0 + b1*p95 + b2*p95*cover + b3*cover + b4*height_std); least squares fitted only on training folds",
        "split_notes": "The same 147 ordered observations and same groups are used for all eight OLS comparisons. Random folds reproduce numpy default_rng(1).integers(0,5,n), without shuffling or balancing.",
        "cohort_notes": "Fresh public-source reconstruction; identity to original archival input bytes is not established. CCI omitted. Original harvest-year filter retained, including its measurement_year minus one allowance.",
        "ols": results,
        "vri_baselines": {
            "study_mask_non_treed_zero_else_raw_missing_dropped": statistics(y, study_vri),
            "raw_published_value_missing_dropped": statistics(y, raw_vri),
        },
        "deltas": deltas,
        "plot_area_metadata": {
            "field": "PLOT_AREA_MAIN",
            "unit": "ha",
            "scope": "fixed area plot types only",
            "verified_definition": "Area (ha) of the main plot for fixed area plot types.",
            "dictionary_sheet": "faib_plot_header",
            "dictionary_row": 7,
            "verified_in": ["non_PSP_data_dictionary_2026Apr20.xlsx", "PSP_data_dictionary_2026Apr20.xlsx"],
            "source_base": "https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/",
        },
        "statistic_definitions": {
            "bias_m3ha": "mean(prediction-reference)",
            "rmse_m3ha": "sqrt(mean((prediction-reference)^2))",
            "percent_metrics": "100 times the absolute-unit statistic divided by mean reference; not MAPE",
            "r2_predictive": "1 - sum((prediction-reference)^2)/sum((reference-mean(reference))^2)",
        },
    }
    args.output.parent.mkdir(exist_ok=True, parents=True)
    args.output.write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
    print(json.dumps(out, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
