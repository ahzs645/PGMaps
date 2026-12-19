"""Visualize the repeated FIV2 prediction separately from the main comparison."""

import json
import os
from pathlib import Path

import numpy as np
from bench import save, score_cloud, where

from sections import draw


def main():
    k = "EN22063_10"
    folder = Path("repeat")
    src = np.load(where / "pilot" / (k + "-cloud.npz"))
    xyz, y = src["xyz"], src["ref"]
    preds = {"SCFI": np.load(k + "-SCFI.npz")["pred"]}
    for name in ("again", "single1", "single2"):
        preds[name] = np.load(folder / (name + ".npz"))["pred"]
    trees, stats = [], []
    score_cloud(k, xyz, y, preds, trees, stats)
    save("stability", stats)
    save("stability-trees", trees)
    case = json.loads(Path("gallery.json").read_text())["cases"][0]
    ref = np.isin(y, case["tags"])
    center = (xyz[ref, :2].min(0) + xyz[ref, :2].max(0)) / 2
    extent = np.ptp(xyz[ref, :2], axis=0)
    ix = np.all(abs(xyz[:, :2] - center) < extent / 2 + 0.55, axis=1) & (
        xyz[:, 2] < xyz[ref, 2].max() + 0.65
    )
    data = np.array(case["points"])[:, :4]
    np.testing.assert_array_equal(data[:, 3], y[ix])
    np.testing.assert_array_equal(data[:, :3], np.rint(100 * (xyz[ix] - [*center, 0])))
    case["points"] = np.column_stack([data, *[a[ix] for a in preds.values()]])
    for method in preds:
        rows = {(r["tree"]): r for r in trees if r["method"] == method}
        case["info"][method] = [
            {
                "candidate": rows[t]["best"],
                "match": rows[t]["matched"],
                "manual": t,
                "iou": rows[t]["iou"],
            }
            for t in case["tags"]
        ]
    study = {
        "names": {
            "SCFI": "First pass",
            "again": "Second pass",
            "single1": "One CPU thread",
            "single2": "One thread again",
        }
    }
    print(
        "Repeated single-thread IDs identical",
        np.array_equal(preds["single1"], preds["single2"]),
    )
    draw(
        study,
        case,
        [None, "SCFI", "again", "single1"],
        Path(os.environ.get("REPORT", ".")) / "Repeatability.png",
        "The same match count hid a missed tree",
        "SCATR FIV2 matched 43 of 55 trees in each run. Look for the green tree on the right. The two single-thread runs agreed point for point.",
    )


if __name__ == "__main__":
    main()
