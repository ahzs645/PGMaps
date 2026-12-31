"""Does agreement with neural IDs improve the hidden-crown screen?"""

import numpy as np

from common import save
from rescue import (
    ExtraTreesRegressor,
    assign,
    axes,
    base,
    cloud,
    indexing,
    load,
    plots,
    score,
    status,
)


def choose():
    d = {k: load(k) for k in plots}
    for k, a in d.items():
        with cloud(k) as raw:
            ix = indexing(raw, a)
            a["axis"] = axes(raw["xyz"], ix, a)
        inv = np.load(base / "out" / (k + "-voxels.npz"))["inverse"]
        for m in ("sat", "fora"):
            v = np.load(base / "out" / (k + "-" + m + ".npz"))["standard"][inv]
            count = np.bincount(v)
            s = []
            for idx in ix:
                overlap = np.bincount(v[idx], minlength=len(count))
                overlap[0] = 0
                s.append(
                    [
                        (overlap / (len(idx) + count - overlap)).max(),
                        overlap.max() / len(idx),
                        overlap.sum() / len(idx),
                    ]
                )
            a[m] = np.array(s)
    summary = []
    details = []
    per_id = []
    for seed in (17, 23, 42):
        rng = np.random.default_rng(seed)
        for a in d.values():
            a["shuffle"] = rng.permutation(np.column_stack([a["sat"], a["fora"]]))
        for site in sorted({k[:7] for k in d}):
            tr = [k for k in d if not k.startswith(site)]
            te = [k for k in d if k.startswith(site)]
            y = np.hstack([d[k]["iou"] for k in tr])
            for name, cols in [
                ("satColumn", ["sat"]),
                ("foraColumn", ["fora"]),
                ("bothColumn", ["sat", "fora"]),
                ("shuffled", ["shuffle"]),
            ]:
                z = {
                    k: np.column_stack(
                        [a[m] for m in ["geometry", "cross", "axis"] + cols]
                    )
                    for k, a in d.items()
                }
                model = ExtraTreesRegressor(
                    n_estimators=128,
                    random_state=seed,
                    max_features=0.75,
                    min_samples_leaf=3,
                    n_jobs=1,
                ).fit(np.vstack([z[k] for k in tr]), y)
                for k in te:
                    d[k][name] = model.predict(z[k])
            for k in te:
                a = d[k]
                with cloud(k) as raw:
                    p = raw["xyz"]
                    truth = raw["ref"]
                    ix = indexing(raw, a)
                labels = {
                    n: assign(dict(a, context=a[n]), ix, p, "column", 0.3)
                    for n in ["satColumn", "foraColumn", "bothColumn", "shuffled"]
                }
                if seed == 17:
                    np.savez_compressed("result/" + k + "-support.npz", **labels)
                for n, res in score(p, truth, labels).items():
                    near = sum(
                        t["matched_id"] > 0 and status[k, t["tree"]]
                        for t in res["trees"]
                    )
                    details.append(
                        dict(seed=seed, method=n, plot=k, near=near, **res["summary"])
                    )
                    if seed == 17:
                        per_id.extend(dict(plot=k, method=n, **t) for t in res["trees"])
        for name in labels:
            rows = [r for r in details if r["seed"] == seed and r["method"] == name]
            totals = {
                q: sum(r[q] for r in rows)
                for q in (
                    "matched",
                    "predicted",
                    "extra",
                    "near",
                    "splits",
                    "merges",
                    "resolved",
                )
            }
            totals["f1"] = 200 * totals["matched"] / (totals["predicted"] + 504)
            print(seed, name, totals, flush=True)
            summary.append(dict(seed=seed, method=name, **totals))
        save("support", summary)
        save("support-plots", details)
        save("support-trees", per_id)


if __name__ == "__main__":
    choose()
