"""Use the frozen PGMaps matching definitions for all predictions."""

import os
import sys
from pathlib import Path

import numpy as np
from bench import finish, inputs, plots, save, score_cloud

pretrained = ["IMHF3G", "TYZJ4E", "SCATR", "SCFI", "FF3D"]
external = pretrained + ["plusFI", "pair", "hybrid"]
# Added after the evidence package was frozen. Name these on the command line to score them.
added = ["SAT2"]


def labels(k, keys):
    p, y, lab = inputs(k)
    past = Path(os.environ["w"])
    for key, m, src in [("rank", "rfMean", "learn"), ("graph", "s14n6", "fine")]:
        lab[key] = np.load(past / (k + "-" + src + ".npz"))[m]
    for key in keys:
        lab[key] = np.load(k + "-" + key + ".npz")["pred"]
    return (
        p,
        y,
        {key: lab[key] for key in ["column", "rank", "graph", "sat", "fora"] + keys},
    )


def run(plots, keys):
    rows, trees, times = [], [], []
    for k in plots:
        p, y, lab = labels(k, keys)
        assert all(
            x.shape == y.shape and np.issubdtype(x.dtype, np.integer)
            for x in lab.values()
        )
        score_cloud(k, p, y, lab, trees, rows)
        for key in keys:
            if key not in pretrained + added:
                continue
            saved = np.load(k + "-" + key + ".npz")
            times.append(
                {
                    "plot": k,
                    "method": key,
                    "returns": len(p),
                    "seconds": float(saved["seconds"]),
                }
            )
    finish(rows, trees, "external")
    save("timing", times)
    for row in trees:
        if row["plot"] == "EN22063_10" and row["tree"] in [51, 52, 58, 46]:
            print(
                row["method"],
                row["tree"],
                row["matched"],
                row["best"],
                round(row["iou"], 3),
            )


if __name__ == "__main__":
    run(plots, sys.argv[1:] or external)
