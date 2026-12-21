"""Select illustrative gains and losses by fixed overlap criteria. Always retain the original four."""

import json
import os
from pathlib import Path

import numpy as np
from score_crown_review import score

from common import read

base = Path(os.environ["EVIDENCE"])
manual = [
    ("Original four", "EN22063_10", [51, 52, 58, 46]),
    ("Four recovered", "EN22063_5", [8, 23, 7, 9]),
]
plots = read("borfit")
hits = {}
for t in read("rescue-trees", "result"):
    hits.setdefault((t["plot"], int(t["tree"])), {})[t["method"]] = (
        int(t["matched_id"]) > 0,
        float(t["iou"]),
    )
allcases = []
cores = {}
for r in plots:
    k = r["site"] + "_" + r["plot"]
    d = np.load(base / "pilot" / (k + "-cloud.npz"))
    p = d["xyz"]
    y = d["ref"]
    tags = [tag for plot, tag in hits if plot == k]
    for tag in tags:
        q = p[y == tag]
        cores[k, tag] = (
            np.median(q[q[:, 2] >= np.percentile(q[:, 2], 90), :2], axis=0),
            q[:, 2].max(),
        )
    for i in tags:
        for j in tags:
            c, h = cores[k, i]
            u, b = cores[k, j]
            if np.linalg.norm(c - u) > 3 or b <= h + 2:
                continue
            a = hits[k, i]
            t = hits[k, j]
            if not (t["base"][0] and t["column"][0]):
                continue
            if a["base"][0] == a["column"][0]:
                continue
            gain = a["column"][0]
            allcases.append(
                (
                    gain,
                    min(
                        a["column" if gain else "base"][1], t["base"][1], t["column"][1]
                    ),
                    k,
                    [i, j],
                )
            )
chosen = manual[:1]
for gain in [True, False]:
    ranked = sorted([r for r in allcases if r[0] == gain], reverse=True)
    if ranked:
        _, _, k, tags = next(
            (r for r in ranked if r[2] not in [c[1] for c in chosen]), ranked[0]
        )
        chosen.append(("Lower crown gained" if gain else "Lower crown lost", k, tags))
chosen += manual[1:]
cases = []
for title, k, tags in chosen:
    d = np.load(base / "pilot" / (k + "-cloud.npz"))
    p = d["xyz"]
    y = d["ref"]
    a = dict(np.load("result/" + k + "-rescue.npz"))
    for name, data in np.load("result/" + k + "-support.npz").items():
        if name != "shuffled":
            a[name] = data
    for name in ["wb05_raw", "grid", "sam"]:
        a[name] = d[name]
    inv = np.load(base / "out" / (k + "-voxels.npz"))["inverse"]
    for name in ["sat", "fora"]:
        a[name] = np.load(base / "out" / (k + "-" + name + ".npz"))["standard"][inv]
    scores = score(p, y, a)
    info = [{} for _ in tags]
    for n, m in scores.items():
        for t in m["trees"]:
            if t["tree"] in tags:
                info[tags.index(t["tree"])][n] = [
                    int(t["best_id"]),
                    round(100 * t["iou"], 1),
                    int(t["matched_id"]),
                ]
    cen = np.array([cores[k, i][0] for i in tags])
    centre = cen.mean(axis=0)
    inside = np.isin(y, tags)
    mx = np.max(p[inside, 2])
    radius = max(3.8, np.max(np.linalg.norm(cen - centre, axis=1)) + 1.8)
    mask = inside | (
        (np.linalg.norm(p[:, :2] - centre, axis=1) <= radius) & (p[:, 2] < mx + 2)
    )
    ix = np.flatnonzero(mask)
    if len(ix) > 24000:
        ix = np.random.default_rng(17).choice(ix, 24000, replace=False)
    points = np.column_stack(
        [np.rint(100 * (p[ix] - [*centre, 0])), y[ix], *[m[ix] for m in a.values()]]
    ).astype(int)
    print(title, k, tags, {n: sum(u[n][2] > 0 for u in info) for n in a}, flush=True)
    cases.append(
        {
            "k": k,
            "title": title,
            "tags": tags,
            "info": info,
            "methods": list(a),
            "points": points.tolist(),
            "total": int(mask.sum()),
            "view": round(float(np.percentile(points[:, 2], 99.98)) / 100 + 1, 1),
        }
    )
Path("result/cases.json").write_text(json.dumps(cases, separators=(",", ":")))
