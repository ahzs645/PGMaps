"""Withhold whole sheets, regions or BEC zones for live net 17.5 cm volume."""

import itertools
from pathlib import Path

import numpy as np
from bench import groups, tips
from common import (
    area,
    col,
    f,
    folds,
    ids,
    read,
    save,
    score,
    sheet,
    slope,
    strcol,
    x,
    y,
    zone,
)
from continuity import variants
from generate import checked, digest
from stem_matching import linked


def load(k, p):
    lab = {}
    for name in ["SCFI", "FF3D"]:
        lab[name] = checked(Path("proposals", f"{k}-{name}.npz"), p)
    for name in ["rank", "plusFI", "pair", "plusFI2", "pair2"]:
        lab[name] = checked(Path(name, f"{k}.npz"), p)
    for suffix in ["", "2"]:
        lab["fill" + suffix], lab["split" + suffix] = variants(
            p, lab["plusFI" + suffix], lab["SCFI"]
        )
    return lab


def measure():
    rows = []
    radii = {r["site"]: float(r["radius_m"]) for r in read("BC-plots")}
    peaks = np.load("inputs/peaks.npz")
    Path("masks").mkdir(exist_ok=True)
    for k in ids:
        p = np.load(Path("inputs/air", k + ".npz"))["xyz"]
        a = load(k, p)
        with np.load(Path("inputs/air", k + ".npz")) as baseline:
            a.update(raw_crop=baseline["wb05_raw"], grid=baseline["grid"])
        np.savez_compressed(Path("masks", k + ".npz"), sha256=digest(p), **a)
        field = [t for t in f if t["site"] == k]
        obs = np.column_stack(
            [col(field, t) for t in ("x", "y", "height", "dbh", "volume")]
        )
        low = np.isin(strcol(field, "tier"), ["I", "S"])
        ts = {"raw5": peaks[k + "_wb05_raw"][:, :3]}
        proxy = {}
        for m, lab in a.items():
            t = p[tips(p, lab)]
            inside = np.linalg.norm(t[:, :2], axis=1) <= radii[k]
            ts[m] = t[inside]
            # Count occupied half-metre plan cells per ID, including its buffered branches.
            # Sum each footprint times tree height as a deliberately boundary-sensitive proxy.
            _, ix = groups(p[:, 2], lab)
            cell = np.floor(p[:, :2] * 2).astype(int)
            footprint = np.array(
                [len(np.unique(cell[r, 0] * 1024 + cell[r, 1])) * 0.25 for r in ix]
            )
            proxy[m] = float(footprint[inside] @ ts[m][:, 2])
        for m, t in ts.items():
            i, j = linked(obs, t)
            null = np.mean([len(linked(obs, t, v)[0]) for v in range(15, 360, 15)])
            bins = np.digitize(t[:, 2], [10, 15, 20, 25])
            n = np.bincount(bins, minlength=5)
            v = np.bincount(bins[j], weights=obs[i, 4], minlength=5)
            rows.append(
                dict(
                    site=k,
                    method=m,
                    detected=len(t),
                    listed=len(obs),
                    matched=len(i),
                    rotation_mean=null,
                    low=sum(low[i]),
                    all_low=sum(low),
                    merchant=sum(obs[i, 3] >= 17.5),
                    all_merchant=sum(obs[:, 3] >= 17.5),
                    linked_m3=sum(obs[i, 4]),
                    listed_m3=sum(obs[:, 4]),
                    h3=sum(t[:, 2] ** 3),
                    crown_proxy=proxy.get(m, ""),
                    **{f"n{b}": n[b] for b in range(5)},
                    **{f"v{b}": v[b] for b in range(5)},
                )
            )
    save("matches", rows)
    return rows


def estimate(group, inputs, target):
    def cal(z):
        return np.array(
            [z[j] * slope(group != s, x=z, y=target) for j, s in enumerate(group)]
        )

    baseline = cal(x)
    pred = {("canopy", "area"): baseline}
    for method in sorted({t["method"] for t in inputs}):
        rows = [t for t in inputs if t["method"] == method]
        np.testing.assert_array_equal(strcol(rows, "site"), ids)
        for kind, key in [("count", "detected"), ("height3", "h3")]:
            val = cal(col(rows, key) / area)
            pred[method, kind] = val
            pred[method, "blend_" + kind] = 0.75 * baseline + 0.25 * val
        if method != "raw5":
            pred[method, "crown"] = cal(col(rows, "crown_proxy") / area)
        if method == "raw5":
            pred[method, "raw75"] = 0.25 * baseline + 0.75 * pred[method, "count"]
        # Assign the mean matched volume per detection in each 5 m class using
        # only training sheets. Unmatched detections contribute zero in fitting.
        n = np.stack([col(rows, "n" + str(j)) for j in range(5)], axis=1)
        v = np.stack([col(rows, "v" + str(j)) for j in range(5)], axis=1)
        direct = []
        adjusted = []
        for j, g in enumerate(group):
            tr = group != g
            assert not tr[j] and tr.any()
            rate = v[tr].sum(0) / np.maximum(n[tr].sum(0), 1)
            val = (n @ rate) / area
            direct.append(val[j])
            # Expand to the plot totals of the same training data to allow for missed stems.
            adjusted.append(val[j] * (area[tr] @ target[tr]) / (area[tr] @ val[tr]))
        pred[method, "linked"] = np.array(direct)
        pred[method, "expanded"] = np.array(adjusted)
    return pred


def run():
    rows = measure()
    target = col([r for r in rows if r["method"] == "rank"], "listed_m3") / area
    summaries = []
    detail = []
    delta = []
    for name, group in folds.items():
        estimates = estimate(group, rows, y)
        alt = estimate(group, rows, target)
        for (method, kind), pred in estimates.items():
            summaries.append(
                dict(
                    holdout=name,
                    method=method,
                    predictor=kind,
                    **score(pred),
                    abs_m3=sum(area * abs(pred - y)),
                    net_m3=area @ (pred - y),
                    reference_m3=area @ y,
                    predicted_m3=area @ pred,
                    listed_wape=score(alt[method, kind], target)["wape"],
                )
            )
            for j, k in enumerate(ids):
                detail.append(
                    {
                        "holdout": name,
                        "method": method,
                        "predictor": kind,
                        "site": k,
                        "sheet": sheet[j],
                        "zone": zone[j],
                        "area_ha": area[j],
                        "measured": y[j],
                        "predicted": pred[j],
                        "error_m3ha": pred[j] - y[j],
                        "error_m3": area[j] * (pred[j] - y[j]),
                    }
                )
        if name != "sheet":
            continue
        np.testing.assert_almost_equal(
            score(estimates["canopy", "area"])["wape"], 40.26, decimal=2
        )
        np.testing.assert_almost_equal(
            score(estimates["raw5", "count"])["wape"], 36.64, decimal=2
        )
        sites = np.unique(sheet)
        draws = np.array(list(itertools.product(range(len(sites)), repeat=len(sites))))
        for (m, t), p in estimates.items():
            if m == "canopy":
                continue
            for base in [
                "canopy",
                "raw5",
                "rank",
                "plusFI",
                "plusFI2",
                "whitebox_count",
                "whitebox75",
            ]:
                if base == m or (base == "raw5" and t == "crown") or t == "raw75":
                    continue
                if base.startswith("whitebox"):
                    before = estimates[
                        "raw5", "count" if base == "whitebox_count" else "raw75"
                    ]
                else:
                    before = estimates[base, "area" if base == "canopy" else t]
                improvement = (abs(before - y) - abs(p - y)) * area
                gain = np.array([sum(improvement[sheet == s]) for s in sites])
                den = np.array([area[sheet == s] @ y[sheet == s] for s in sites])
                changes = 100 * gain[draws].sum(1) / den[draws].sum(1)
                delta.append(
                    {
                        "method": m,
                        "predictor": t,
                        "baseline": base,
                        "gain_pp": 100 * sum(gain) / sum(den),
                        "better_plots": sum(improvement > 1e-9),
                        "worse_plots": sum(improvement < -1e-9),
                        "better_sheets": sum(gain > 1e-9),
                        "worse_sheets": sum(gain < -1e-9),
                        "resamples_positive": np.mean(changes > 1e-9),
                        "low_pp": np.quantile(changes, 0.025),
                        "high_pp": np.quantile(changes, 0.975),
                    }
                )
    save("volume", summaries)
    save("predictions", detail)
    save("sensitivity", delta)
    for m in sorted({t["method"] for t in rows}):
        a = [r for r in rows if r["method"] == m]
        print(
            m,
            *[
                round(sum(col(a, t)), 2)
                for t in (
                    "detected",
                    "matched",
                    "rotation_mean",
                    "merchant",
                    "linked_m3",
                )
            ],
            *[
                round(v["wape"], 2)
                for v in summaries
                if v["holdout"] == "sheet" and v["method"] == m
            ],
        )


if __name__ == "__main__":
    run()
