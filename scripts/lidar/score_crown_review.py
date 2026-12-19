"""Evaluate saved inventory outputs against separate point-aligned reference IDs."""

import argparse
import itertools
import json
from pathlib import Path

import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.spatial import cKDTree


def _index(z, ids):
    unique, inv, count = np.unique(ids, return_inverse=True, return_counts=True)
    height = np.zeros(len(unique))
    np.maximum.at(height, inv, z)
    eligible = (unique > 0) & (count >= 30) & (height >= 5)
    lookup = np.full(len(unique), eligible.sum(), int)
    lookup[eligible] = np.arange(eligible.sum())
    return unique[eligible], lookup[inv]


def _match(iou, limit):
    # An extra match must outweigh every possible overlap tie-break.
    i, j = linear_sum_assignment(-np.where(iou >= limit, iou + len(iou) + 1, 0.0))
    good = iou[i, j] >= limit
    return i[good], j[good]


def score(xyz, truth, predictions):
    if truth.shape != (len(xyz),) or any(
        a.shape != truth.shape for a in predictions.values()
    ):
        raise ValueError("Reference and predictions must follow the same point order")
    mask = xyz[:, 2] >= 2
    points = xyz[mask]
    h = points[:, 2]
    trees, gt = _index(h, truth[mask])
    n = len(trees)
    idx = np.argsort(gt, kind="stable")
    ranges = np.searchsorted(gt, np.arange(n + 1), sorter=idx)
    centers = []
    for lo, hi in itertools.pairwise(ranges):
        q = points[idx[lo:hi]]
        centers.append(np.median(q[q[:, 2] >= np.percentile(q[:, 2], 90), :2], axis=0))
    pairs = cKDTree(np.asarray(centers).reshape(-1, 2)).query_pairs(
        5, output_type="ndarray"
    )
    stats = {}
    for name, labels in predictions.items():
        ids, pr = _index(h, labels[mask])
        size = len(ids)
        cross = np.bincount(
            gt * (size + 1) + pr, minlength=(n + 1) * (size + 1)
        ).reshape(n + 1, size + 1)
        inter = cross[:-1, :-1]
        total = cross[:-1].sum(axis=1, keepdims=True)
        share = inter / total
        iou = inter / (total + cross[:, :-1].sum(axis=0) - inter)
        a, b = _match(iou, 0.5)
        matched = np.full(n, -1, dtype=int)
        matched[a] = ids[b]
        merges = ids[(share >= 0.2).sum(axis=0) > 1]
        summary = {
            "reference": n,
            "predicted": size,
            "matched": len(a),
            "extra": size - len(a),
            "missed": n - len(a),
            "at75": len(_match(iou, 0.75)[0]),
            "splits": int(((share >= 0.2).sum(axis=1) > 1).sum()),
            "merges": len(merges),
            "pairs": len(pairs),
            "resolved": int(np.all(matched[pairs] > 0, axis=1).sum()),
            "f1": 2 * len(a) / max(n + size, 1),
        }
        stats[name] = {
            "summary": summary,
            "ids": ids.tolist(),
            "merged": merges.tolist(),
            "trees": [
                {
                    "tree": int(t),
                    "best_id": int(ids[row.argmax()]) if row.max(initial=0) > 0 else -1,
                    "iou": float(row.max(initial=0)),
                    "matched_id": int(m),
                }
                for t, row, m in zip(trees, iou, matched, strict=True)
            ],
        }
    return stats


def flag_metrics(primary, alerts):
    owners = set(primary["ids"])
    merged = set(primary["merged"])
    flags = {r["original"] for r in alerts} & owners
    return {
        "flagged": len(flags),
        "flagged_merges": len(merged & flags),
        "merges": len(merged),
        "owners": len(owners),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("truth", type=Path)
    parser.add_argument("inventory", type=Path)
    args = parser.parse_args()
    with (
        np.load(args.inventory) as result,
        np.load(args.truth) as ref,
        np.load(args.input) as data,
    ):
        scores = score(
            data["xyz"],
            ref["tree"],
            {
                k: result[k]
                for k in ("primary", "cpu_review", "suggested")
                if k in result
            },
        )
        print(json.dumps({k: v["summary"] for k, v in scores.items()}))
        print(
            json.dumps(
                flag_metrics(scores["primary"], json.loads(str(result["alerts"])))
            )
        )
