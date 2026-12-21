"""Re-score without any network or model installation. Check aggregate and point alignment."""

import numpy as np
from audit import read
from bench import plots
from score_crown_review import score

from score import external, labels


def verify():
    assert len(plots) == 13
    rows = {(r["plot"], r["method"]): r for r in read("external-plots")}
    trees = {
        (r["plot"], r["method"], int(r["tree"])): r for r in read("external-trees")
    }
    for k in plots:
        xyz, y, lab = labels(k, external)
        computed = score(xyz, y, lab)
        for m, value in computed.items():
            old = rows[k, m]
            for col in (
                "reference",
                "predicted",
                "matched",
                "at75",
                "splits",
                "merges",
                "resolved",
                "pairs",
            ):
                assert int(old[col]) == value["summary"][col], (k, m, col)
            for entry in value["trees"]:
                row = trees[k, m, entry["tree"]]
                assert np.isclose(float(row["iou"]), entry["iou"])
                assert int(row["matched"]) == entry["matched_id"]
    assert len(trees) == 504 * len(lab) and len(rows) == 13 * len(lab)
    assert len(read("timing")) == 13 * 5
    for r in read("external-summary"):
        assert int(r["reference"]) == 504
        assert int(r["pairs"]) == 2503
        assert (
            abs(float(r["f1"]) - 200 * int(r["matched"]) / (504 + int(r["predicted"])))
            < 0.0051
        )
    print(
        "Verified",
        len(rows),
        "plot scores and",
        len(trees),
        "tree scores with the original PGMaps scorer.",
    )


if __name__ == "__main__":
    verify()
