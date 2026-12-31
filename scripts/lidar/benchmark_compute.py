"""Standalone Hugging Face Jobs benchmark for the public PGMaps tile.

Use --cpu-check for a local correctness check of the tensor implementations.
Normal runs require a real CUDA device. No credentials or file uploads required.
"""

import argparse
import hashlib
import json
import statistics
import time
from pathlib import Path

import numpy as np
import sklearn
import torch
from sklearn.ensemble import RandomForestRegressor

from benchmark_inputs import REVISION, raster_inputs, read_input


from regional_cover import reference_cover, tensor_cover


def median_ms(fn, repeat, device="cpu"):
    times = []
    for i in range(2 + repeat):
        if device == "cuda":
            torch.cuda.synchronize()
        start = time.perf_counter()
        out = fn()
        if device == "cuda":
            torch.cuda.synchronize()
        if i >= 2:
            times.append(1000 * (time.perf_counter() - start))
    return round(statistics.median(times), 4), out


def benchmark_raster(local, device, repeat, batch_size=1):
    h = raster_inputs(local)
    threshold = 2
    if batch_size > 1:
        # Independent copies exercise throughput. Keep the two production
        # thresholds in separate planes, never filter across a tile boundary.
        h = np.repeat(h[None], batch_size, axis=0)
        limits = [2, 5] * (batch_size // 2)
        threshold = torch.tensor(limits, device=device).reshape(-1, 1, 1)
        cpu, ref = median_ms(
            lambda: np.stack([reference_cover(tile, t) for tile, t in zip(h, limits)]),
            repeat,
        )
    else:
        cpu, ref = median_ms(lambda: reference_cover(h), repeat)
    x = torch.from_numpy(h)
    kernel = torch.ones((1, 1, 1, 21), device=device)
    uploaded = x.to(device)
    resident, _ = median_ms(
        lambda: tensor_cover(uploaded, kernel, threshold), repeat, device
    )
    total, out = median_ms(
        lambda: tensor_cover(x.to(device), kernel, threshold).cpu().numpy(),
        repeat,
        device,
    )
    np.testing.assert_allclose(out, ref, rtol=0, atol=1e-5, equal_nan=True)
    return dict(
        shape=list(h.shape),
        scipy_ms=cpu,
        resident_ms=resident,
        transfer_included_ms=total,
        valid=int(np.isfinite(out).sum()),
        max_error_pp=float(np.nanmax(abs(out - ref))),
        valid_sha256=hashlib.sha256(np.packbits(np.isfinite(out))).hexdigest(),
    )


def species_inputs(local):
    forest = read_input("forestry.generated.json", local)
    species = read_input("species.generated.json", local)
    rows = {f["properties"]["id"]: f["properties"] for f in forest["plots"]["features"]}
    records = [f["properties"]["model"] for f in species["stands"]["features"]]
    records = {m["group"]: m for m in records if m}
    x, y, groups = [], [], []
    for row in species["experiment"]["assignments"]:
        plot, group = rows[row["plot"]], row["stand"]
        v = [
            plot[key]
            for key in ("canopy_percent", "surface_p95_m", "surface_sd_m", "rugosity_m")
        ]
        for kind in ("all", "first"):
            p = plot["profiles"][kind]
            v.extend([p["height_entropy"], p["low_layer_percent"]])
            v.extend(100 * n / p["returns"] for n in p["bands"])
        x.append(v)
        y.append(records[group]["observed"])
        groups.append(group)
    return np.array(x), np.array(y), np.array(groups), records


def pack_forests(models, folds):
    # Concatenate trees with absolute child offsets. Leaves point back to
    # themselves so a single fixed-depth traversal works for all held-out rows.
    features, thresholds, children, values, roots = [], [], [], [], []
    offset = depth = 0
    for model in models:
        starts = []
        for estimator in model.estimators_:
            tree = estimator.tree_
            starts.append(offset)
            depth = max(depth, tree.max_depth)
            features.append(tree.feature.clip(min=0))
            thresholds.append(tree.threshold)
            pair = np.column_stack([tree.children_left, tree.children_right])
            children.append(
                offset + np.where(pair < 0, np.arange(tree.node_count)[:, None], pair)
            )
            values.append(tree.value[:, :, 0])
            offset += tree.node_count
        roots.append(starts)
    arrays = [np.array(roots)[folds]] + [
        np.concatenate(a) for a in (features, thresholds, children, values)
    ]
    return tuple(torch.from_numpy(a) for a in arrays), depth


def predict(x, packed, depth):
    nodes, feature, threshold, children, values = packed
    for _ in range(depth):
        right = x.gather(1, feature[nodes]) > threshold[nodes]
        nodes = children[nodes, right.long()]
    return values[nodes].mean(dim=1)


def benchmark_species(local, device, repeat):
    x, y, groups, records = species_inputs(local)
    unique, folds = np.unique(groups, return_inverse=True)
    models, tests = [], []
    start = time.perf_counter()
    for group in unique:
        train = groups != group
        _, inv, counts = np.unique(
            groups[train], return_inverse=True, return_counts=True
        )
        model = RandomForestRegressor(
            n_estimators=128,
            min_samples_leaf=5,
            max_features=1.0,
            random_state=42,
            n_jobs=1,
        )
        models.append(model.fit(x[train], y[train], sample_weight=1.0 / counts[inv]))
        tests.append(np.flatnonzero(~train))
    fit_s = time.perf_counter() - start

    def reference():
        out = np.empty_like(y, dtype=float)
        for model, rows in zip(models, tests):
            out[rows] = model.predict(x[rows])
        return out

    cpu, ref = median_ms(reference, repeat)
    drift = max(
        float(np.max(abs(ref[ids].mean(axis=0) - records[group]["predicted"])))
        for group, ids in zip(unique, tests)
    )
    start = time.perf_counter()
    tensors, depth = pack_forests(models, folds)
    packed = tuple(t.to(device) for t in tensors)
    if device == "cuda":
        torch.cuda.synchronize()
    setup_ms = (time.perf_counter() - start) * 1000
    data = torch.from_numpy(x.astype("float32"))
    packed_cpu_ms, cpu_out = median_ms(
        lambda: predict(data, tensors, depth).numpy(), repeat
    )
    np.testing.assert_allclose(cpu_out, ref, atol=1e-9, rtol=0)
    if drift > 1e-9:
        raise ValueError(
            f"Unexpected stand prediction drift of {drift} percentage points"
        )
    uploaded = data.to(device)
    resident, _ = median_ms(lambda: predict(uploaded, packed, depth), repeat, device)
    total, out = median_ms(
        lambda: predict(data.to(device), packed, depth).cpu().numpy(), repeat, device
    )
    np.testing.assert_allclose(out, ref, atol=1e-9, rtol=0)
    return dict(
        plots=len(x),
        folds=len(models),
        trees_per_fold=128,
        depth=int(depth),
        fit_cpu_s=round(fit_s, 4),
        pack_upload_ms=round(setup_ms, 4),
        sklearn_ms=cpu,
        packed_cpu_ms=packed_cpu_ms,
        resident_ms=resident,
        transfer_included_ms=total,
        max_error_pp=float(abs(out - ref).max()),
        snapshot_max_error_pp=drift,
        predictions_sha256=hashlib.sha256(
            np.rint(ref * 1e5).astype("<i8").tobytes()
        ).hexdigest(),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cpu-check", action="store_true")
    parser.add_argument(
        "--inputs", type=Path, help="Directory of the four pinned inputs"
    )
    parser.add_argument("--repeat", type=int, default=9)
    parser.add_argument(
        "--batch-size",
        type=int,
        help="Also test this many alternating 2 m and 5 m cover planes",
    )
    args = parser.parse_args()
    if args.repeat < 1 or (
        args.batch_size is not None and (args.batch_size < 2 or args.batch_size % 2)
    ):
        parser.error("Provide at least one repeat and an even positive batch size")
    torch.set_num_threads(2)
    device = "cpu" if args.cpu_check else "cuda"
    if device == "cuda":
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA required for GPU timings")
        torch.backends.cudnn.allow_tf32 = False
        torch.backends.cudnn.deterministic = True
    print(
        json.dumps(
            dict(
                device=device,
                gpu=torch.cuda.get_device_name() if device == "cuda" else None,
                torch=torch.__version__,
                cuda=torch.version.cuda,
                sklearn=sklearn.__version__,
                repeat=args.repeat,
                revision=REVISION,
            )
        ),
        flush=True,
    )
    with torch.inference_mode():
        for name, bench in (
            ("cover", benchmark_raster),
            ("species", benchmark_species),
        ):
            print(
                json.dumps(
                    {name: bench(args.inputs, device, args.repeat)}, allow_nan=False
                ),
                flush=True,
            )
        if args.batch_size:
            print(
                json.dumps(
                    {
                        "batch": benchmark_raster(
                            args.inputs, device, args.repeat, args.batch_size
                        )
                    },
                    allow_nan=False,
                ),
                flush=True,
            )
