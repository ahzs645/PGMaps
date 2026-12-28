"""Score paired reruns by reference identities and lower-return membership."""

import os
from pathlib import Path

import numpy as np
from bench import finish, inputs, plots, save, score_cloud
from continuity import variants


def labels(k):
    p, y, _ = inputs(k)

    def load(name, folder="original"):
        return np.load(Path(folder, f"{k}-{name}.npz"))["pred"]

    rank = np.load(Path(os.environ["w"], k + "-learn.npz"))["rfMean"]
    lab = {"column": rank}
    for m in ["SCFI", "plusFI", "pair"]:
        lab[m] = load(m)
        lab[m + "2"] = load(m, "repeat")
    lab["fill"], lab["split"] = variants(p, lab["plusFI"], lab["SCFI"])
    lab["fill2"], lab["split2"] = variants(p, lab["plusFI2"], lab["SCFI2"])
    return p, y, lab


def lower(p, y, lab, trees):
    # For each reference tree keep its full-height best candidate fixed.
    # Include missed IDs, and penalize foreign points below the same height.
    rows = []
    for tag in np.unique(y[y > 0]):
        truth = np.flatnonzero(y == tag)
        h = p[truth, 2].max()
        ceiling = 0.65 * h
        bottom = truth[p[truth, 2] < ceiling]
        if len(bottom) < 10 or len(truth) < 30 or h < 5:
            continue
        for m, a in lab.items():
            best = trees[tag, m]["best"]
            use = np.flatnonzero(a == best) if best > 0 else np.empty(0, "i4")
            same = int((a[bottom] == best).sum()) if best > 0 else 0
            foreign = int(((y[use] != tag) & (p[use, 2] < ceiling)).sum())
            rows.append(
                {
                    "plot": trees[tag, m]["plot"],
                    "tree": tag,
                    "method": m,
                    "lower": len(bottom),
                    "kept": same,
                    "foreign": foreign,
                    "lower_iou": same / (len(bottom) + foreign),
                }
            )
    return rows


def run():
    trees, stats, changes, low = [], [], [], []
    for k in plots:
        p, y, lab = labels(k)
        rows = []
        score_cloud(k, p, y, lab, rows, stats)
        trees += rows
        index = {(t["tree"], t["method"]): t for t in rows}
        low.extend(lower(p, y, lab, index))
        for t in rows:
            m = t["method"]
            if m.endswith("2") or m == "column":
                continue
            other = index[t["tree"], m + "2"]
            s = t["matched"] > 0
            b = other["matched"] > 0
            # Count exact membership changes including changes that cancel in F1.
            x = lab[m] == t["best"] if t["best"] > 0 else np.zeros(len(p), bool)
            z = (
                lab[m + "2"] == other["best"]
                if other["best"] > 0
                else np.zeros(len(p), bool)
            )
            changes.append(
                {
                    "plot": k,
                    "tree": t["tree"],
                    "method": m,
                    "first": t["iou"],
                    "repeat": other["iou"],
                    "first_match": int(s),
                    "repeat_match": int(b),
                    "lost": int(s and not b),
                    "gained": int(b and not s),
                    "changed_returns": int(np.count_nonzero(x != z)),
                    "point_count": t["points"],
                }
            )
        print(k, flush=True)
    save("result/changes", changes)
    save("result/lower", low)
    finish(stats, trees, "result/audit")
    for m in lab:
        a = [v for v in changes if v["method"] == m]
        z = [v["lower_iou"] for v in low if v["method"] == m]
        print(
            m,
            sum(r["lost"] for r in a),
            sum(r["gained"] for r in a),
            sum(r["changed_returns"] > 0 for r in a),
            len(z),
            round(100 * np.mean(z), 2),
        )


if __name__ == "__main__":
    run()
