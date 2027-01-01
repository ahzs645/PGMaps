"""Compare CPU first, optional overhead SAM, old side prompts and selective 3D review."""

import argparse
import csv
import json
from pathlib import Path

import numpy as np
from selective_crown_review import review_inventory
from score_crown_review import flag_metrics, score
from selective_inventory import inventory


def benchmark(directory, manifest, model=None):
    with manifest.open(newline="") as f:
        rows = list(csv.DictReader(f))
    results = []
    for row in rows:
        key = row["site"] + "_" + row["plot"]
        with np.load(directory / (key + ".npz")) as z:
            xyz, side = z["xyz"], float(z["L"])
        labels, alerts, _, metrics = review_inventory(xyz, side, model)
        if model is not None:
            from section_sam import segment_sections

            before, review, _ = inventory(xyz, side, model)
            np.testing.assert_equal(before["stable"], labels["primary"])
            before["review"] = json.dumps(review)
            variants, _, _ = segment_sections(
                xyz, side, before, model, clicks_only=True
            )
            labels.update(overhead=before["sam_columns"], previous=variants["clicks"])
        with np.load(directory / (key + "-truth.npz")) as truth:
            stats = score(
                xyz,
                truth["tree"],
                {k: v for k, v in labels.items() if k != "proposals"},
            )
        groups = {
            "grid": [r for r in alerts if r["source"] == "grid"],
            "all": alerts,
            "selected": [r for r in alerts if r["selected"]],
        }
        for name, q in stats.items():
            result = {
                "plot": key,
                "method": name,
                **q["summary"],
                "points": len(xyz),
                "candidates": metrics["flags"],
                "selected": metrics["selected"],
            }
            for group, items in groups.items():
                info = flag_metrics(stats["primary"], items)
                for field in ["flagged", "flagged_merges"]:
                    result[group + "_" + field] = info[field]
            results.append(result)
        print(key, flush=True)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument(
        "--manifest", type=Path, default=Path(__file__).with_name("borfit.csv")
    )
    parser.add_argument("--sam", type=Path)
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cpu")
    args = parser.parse_args()
    sam = None
    if args.sam:
        from section_sam import SectionModel

        sam = SectionModel(args.sam, device=args.device)
    elif args.device != "cpu":
        parser.error("--device cuda requires --sam")
    results = benchmark(args.directory, args.manifest, sam)
    with args.output.open("x", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(results[0]))
        writer.writeheader()
        writer.writerows(results)
