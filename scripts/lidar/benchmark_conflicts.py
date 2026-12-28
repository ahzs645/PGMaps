"""Score crown screening on frozen block arrays written by check_refinement.py."""

import argparse
import json
from collections import defaultdict
from dataclasses import asdict
from itertools import combinations
from pathlib import Path
from statistics import median
from time import perf_counter

import numpy as np
from crown_conflicts import DEFAULT, STRICT, find_peaks, screen
from review_isolation import isolation
from tree_structure import separated_tops

BASE = "faib-watershed"


def marked_events(ref, labels):
    """Independent audit units are merged IDs and unordered split pairs."""
    covered, merged, pairs = set(), set(), set()
    for i in np.unique(ref[ref >= 0]):
        sample = labels[ref == i]
        ids, counts = np.unique(sample, return_counts=True)
        significant = set(map(int, ids[(ids >= 0) & (counts * 5 >= len(sample))]))
        merged.update(covered & significant)
        pairs.update(combinations(sorted(significant), 2))
        covered.update(significant)
    return covered, merged, pairs


def events(records):
    return (
        {k for k, v in records.items() if v["peaks"] >= 2},
        {
            (k, p["label"])
            for k, v in records.items()
            for p in v["peers"]
            if k < p["label"]
        },
    )


def score(actual, predicted, covered):
    assessed = {
        item
        for item in predicted
        if (set(item) <= covered if isinstance(item, tuple) else item in covered)
    }
    return [
        len(actual & assessed),
        len(actual),
        len(assessed - actual),
        len(predicted - assessed),
    ]


def totals(rows):
    hit, marked, unmatched, outside = np.sum(rows, axis=0).tolist()
    return {
        "hit": hit,
        "marked": marked,
        "unconfirmed": unmatched,
        "outside": outside,
        "recall": round(hit / marked, 4) if marked else None,
        "flagged": hit + unmatched + outside,
    }


def two_tops(xyz, labels):
    # Reproduce the previous upper cluster test, centering XY at block origin.
    flagged = set()
    for label in np.unique(labels[labels >= 0]):
        cloud = xyz[(labels == label) & (xyz[:, 2] >= 2)]
        if len(cloud):
            top = np.percentile(cloud[:, 2], 99)
            _, d = separated_tops(cloud[cloud[:, 2] >= top - 2])
            if d is not None and d >= 2:
                flagged.add(int(label))
    return flagged


def evaluate(data):
    scores = defaultdict(lambda: defaultdict(list))
    per_block = {}
    for key, z in data.items():
        xyz = z["xyz"]
        screens = {
            k: find_peaks(xyz, c)
            for k, c in [("standard", DEFAULT), ("strict", STRICT)]
        }
        per_block[key] = {}
        for name, labels in z.items():
            if name in ("xyz", "ref"):
                continue
            covered, merged, pairs = marked_events(z["ref"], labels)
            methods = {}
            for k, peaks in screens.items():
                a, b = events(screen(peaks, labels))
                methods[k + "_merges"] = score(merged, a, covered)
                methods[k + "_pairs"] = score(pairs, b, covered)
            if name == BASE:
                old = two_tops(xyz, labels)
                standard, _ = events(screen(screens["standard"], labels))
                methods["two_tops_merges"] = score(merged, old, covered)
                methods["either_merges"] = score(merged, old | standard, covered)
                methods["both_merges"] = score(merged, old & standard, covered)
            for method, n in methods.items():
                scores[name][method].append(n)
                if method.startswith(("standard_", "strict_")):
                    scores["pooled"][method].append(n)
            per_block[key][name] = methods
    return {
        "results": {
            k: {m: totals(rows) for m, rows in v.items()} for k, v in scores.items()
        },
        "blocks": per_block,
    }


def benchmark(data, repeats):
    def run(reuse):
        output = []
        for z in data.values():
            xyz = z["xyz"]
            peaks = find_peaks(xyz) if reuse else None
            for method, labels in z.items():
                if method not in ("xyz", "ref"):
                    output.append(screen(peaks or find_peaks(xyz), labels))
        return output

    if repeats < 1:
        raise ValueError("Expected at least one timing trial")
    reference = run(True)
    times = {"shared_ms": [], "separate_ms": []}
    for i in range(repeats):
        for reuse in [True, False][:: 1 if i % 2 else -1]:
            start = perf_counter()
            result = run(reuse)
            duration = (perf_counter() - start) * 1000
            if result != reference:
                raise ValueError("Shared and separate peak screens disagree")
            times["shared_ms" if reuse else "separate_ms"].append(round(duration, 2))
    return dict(
        **times,
        speedup=round(median(times["separate_ms"]) / median(times["shared_ms"]), 2),
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("plots", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--repeats", type=int, default=5)
    args = p.parse_args()
    spec = json.loads(
        (
            Path(__file__).resolve().parents[2]
            / "docs/research/lidar-refinement-results.json"
        ).read_bytes()
    )
    result = {
        "settings": {"standard": asdict(DEFAULT), "strict": asdict(STRICT)},
        "block_columns": ["hit", "marked", "unconfirmed", "outside"],
    }
    for phase, epsg in [("development", 3157), ("holdout", 3153)]:
        data = {}
        for key, block in spec["blocks"].items():
            if block["epsg"] != epsg:
                continue
            with np.load(args.plots / (key + ".npz"), allow_pickle=False) as f:
                data[key] = dict(f)
            z = data[key]
            if z.keys() - {"xyz", "ref"} != block["scores"].keys():
                raise ValueError(f"Unexpected methods on {key}")
            for name, info in block["scores"].items():
                actual = isolation(z["ref"], z[name])
                expected = info["score"]
                if any(
                    not np.isclose(value, expected[metric], rtol=1e-12, atol=1e-12)
                    for metric, value in actual.items()
                ):
                    raise ValueError(f"Unexpected marked scores on {key} / {name}")
        run = evaluate(data)
        run["interiors"] = sum(
            len(np.unique(z["ref"][z["ref"] >= 0])) for z in data.values()
        )
        run["marked_returns"] = sum(
            int(np.count_nonzero(z["ref"] >= 0)) for z in data.values()
        )
        run["timing"] = benchmark(data, args.repeats)
        result[phase] = run
        print(
            phase,
            run["results"][BASE],
            run["results"]["pooled"],
            run["timing"],
            flush=True,
        )
    args.output.write_text(json.dumps(result, separators=(",", ":")) + "\n")
