"""Calibration for sampling normalized returns at KNOWN coordinates only."""

import numpy as np
from scipy.spatial import cKDTree


def sample_windows(returns, xy, parameters):
    """Compute maxima at (east shift, north shift, radius) in projected metres.

    Missing windows stay missing. The caller can provide an audited fallback.
    """
    returns = np.asarray(returns, float)
    xy, parameters = np.asarray(xy, float), np.asarray(parameters, float)
    if returns.ndim != 2 or returns.shape[1] != 3 or xy.ndim != 2 or xy.shape[1] != 2:
        raise ValueError("Expected ENH returns and EN targets")
    if (
        parameters.ndim != 2
        or parameters.shape[1] != 3
        or np.any(parameters[:, 2] <= 0)
    ):
        raise ValueError("Use one or more (east, north, radius) triples")
    if not all(np.isfinite(a).all() for a in (parameters, returns, xy)):
        raise ValueError("Non-finite coordinates or heights")
    tree = cKDTree(returns[:, :2])
    out = np.full((len(xy), len(parameters)), np.nan)
    for col, (east, north, r) in enumerate(parameters):
        for row, ids in enumerate(tree.query_ball_point(xy + [east, north], r)):
            if ids:
                out[row, col] = returns[ids, 2].max()
    return out


def calibrate_windows(parameters, heights, reference, fit, check, baseline):
    """Choose radius, EN offset and median subtraction on fit controls only."""
    parameters, heights, reference = map(np.asarray, (parameters, heights, reference))
    fit, check = np.asarray(fit, dtype=int), np.asarray(check, dtype=int)
    if (
        heights.shape != (len(reference), len(parameters))
        or reference.ndim != 1
        or parameters.shape != (len(parameters), 3)
        or not np.isfinite(parameters).all()
        or not (parameters[:, 2] > 0).all()
        or not 0 <= baseline < len(parameters)
        or np.any(parameters[baseline, :2] != 0)
    ):
        raise ValueError("Inconsistent windows or baseline")
    rows = np.r_[fit, check]
    if (
        len(np.unique(rows)) != len(rows)
        or (rows < 0).any()
        or (rows >= len(reference)).any()
    ):
        raise ValueError("Use disjoint, valid fit and check row indices")
    audit = {
        "status": "insufficient_controls",
        "index": int(baseline),
        "subtract_m": 0.0,
        "parameters": parameters[baseline].tolist(),
        "fit": len(fit),
        "check": len(check),
    }
    if len(fit) < 12 or len(check) < 8:
        return audit
    if not np.isfinite(reference[rows]).all():
        raise ValueError("Missing control heights")
    # Compare on identical rows. Never win by dropping difficult controls.
    good = (
        np.isfinite(heights[rows]).all(axis=0)
        & (np.linalg.norm(parameters[:, :2], axis=1) <= 3)
        & (parameters[:, 2] <= 3)
    )
    if not good[baseline]:
        audit["status"] = "missing_baseline"
        return audit
    delta = heights[fit][:, good] - reference[fit, None]
    bias = np.median(delta, axis=0)
    loss = np.mean(np.abs(delta - bias), axis=0)
    loss[np.abs(bias) > 2] = np.inf
    if not np.isfinite(loss).any():
        audit["status"] = "out_of_range"
        return audit
    best = loss.argmin()
    idx = int(np.flatnonzero(good)[best])
    b = float(bias[best])
    raw = np.mean(abs(heights[check, baseline] - reference[check]))
    corrected = np.mean(abs(np.maximum(0, heights[check, idx] - b) - reference[check]))
    audit.update(
        raw_mae_m=float(raw),
        trial_mae_m=float(corrected),
        proposed=parameters[idx].tolist(),
        trial_subtract_m=b,
    )
    if abs(b) > 2 or corrected + 0.05 >= raw:
        audit["status"] = "rejected"
        return audit
    audit.update(
        status="accepted", parameters=parameters[idx].tolist(), subtract_m=b, index=idx
    )
    return audit
