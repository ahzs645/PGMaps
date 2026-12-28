"""Measure packed, orthogonal LiDAR sections with the same automatic SAM prompts."""

import argparse
import hashlib
import json
import tempfile
from collections import Counter
from pathlib import Path

import numpy as np
from section_sam import SectionModel, segment_sections
from selective_inventory import inventory


def profile_counts(session):
    events = json.loads(Path(session.end_profiling()).read_text())
    return dict(
        Counter(
            event["args"]["provider"]
            for event in events
            if event.get("args", {}).get("provider")
        )
    )


def benchmark(xyz, side, folder, device, repeats, tensor_batch=1):
    if repeats < 1:
        raise ValueError("Expected positive repeats")
    cpu, records, _ = inventory(xyz, side)
    if len(records) < 4:
        raise ValueError("Need at least four CPU proposals on the plot")
    cpu["review"] = json.dumps(records[:4])
    timings = []
    anchor = None
    with tempfile.TemporaryDirectory() as work:
        model = SectionModel(folder, device=device, profile=Path(work) / "execution")

        def run(size, width=1):
            return segment_sections(
                xyz,
                side,
                cpu,
                model,
                clicks_only=True,
                pack_size=size,
                tensor_batch=width,
            )

        run(4)
        options = (
            [(1, 1), (2, 1), (4, 1)]
            if tensor_batch == 1
            else [(1, 1), (1, tensor_batch)]
        )
        for i in range(repeats):
            for size, width in options if i % 2 == 0 else options[::-1]:
                arrays, review, t = run(size, width)
                labels = arrays["clicks"]
                if anchor is None:
                    anchor = labels.copy()
                if t["decodes"] != 8 or t["sheets"] != 4 // size:
                    raise RuntimeError("All four candidates must be processed")
                row = {
                    "pack": size,
                    "tensor_batch": width,
                    "rep": i + 1,
                    **t,
                    "changed_points": int((labels != anchor).sum()),
                    "accepted": sum(r["clicks"]["accepted"] for r in review),
                    "sha256": hashlib.sha256(
                        labels.astype("<i4").tobytes()
                    ).hexdigest(),
                }
                timings.append(row)
        counts = {
            name: profile_counts(getattr(model, name))
            for name in ("encoder", "decoder")
        }
        required = (
            "CUDAExecutionProvider" if device == "cuda" else "CPUExecutionProvider"
        )
        if any(not roles.get(required, 0) for roles in counts.values()):
            raise RuntimeError("Required device did not execute both graphs")
    return {
        "device": device,
        "points": len(xyz),
        "candidates": 4,
        "kernel_counts": counts,
        "runs": timings,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plot", type=Path)
    parser.add_argument("--sam", required=True, type=Path)
    parser.add_argument("--device", choices=["cpu", "cuda"], required=True)
    parser.add_argument("--repeats", type=int, default=2)
    parser.add_argument(
        "--tensor-batch",
        type=int,
        default=1,
        choices=[1, 2, 4],
        help="Compare independent image batches to a single-image encoder, instead of testing packing",
    )
    args = parser.parse_args()
    with np.load(args.plot) as inputs:
        results = benchmark(
            inputs["xyz"],
            float(inputs["L"]),
            args.sam,
            args.device,
            args.repeats,
            args.tensor_batch,
        )
    print(json.dumps(results))
