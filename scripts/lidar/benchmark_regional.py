"""Adjacent FAIB sheets and actual grouped species training on CPU and CUDA."""

import argparse
import hashlib
import io
import json
from pathlib import Path
import time
import urllib.request
import zipfile

import numpy as np
import rasterio
import torch
import xgboost as xgb

from benchmark_compute import median_ms, reference_cover, species_inputs, tensor_cover

REFS = {
    "093B096444": "c1b86561e233ef62bbc737bb5581abd17a0926f3c5f00df85f4ed3305566ed8e",
    "093B096443": "6cbb206f93828286510c9756f2ef904b6a2f89246bf69d9b59cbbf4c91775f39",
}
BASE = (
    "https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/"
)


def mosaic(folder):
    parts = []
    for sheet, sha256 in REFS.items():
        name = f"bc_{sheet}_xli_bcalb_20240508_20240508_FAIB.zip"
        if folder:
            data = (folder / name).read_bytes()
        else:
            with urllib.request.urlopen(BASE + name, timeout=60) as reply:
                data = reply.read()
        if hashlib.sha256(data).hexdigest() != sha256:
            raise ValueError(f"Wrong archive for {sheet}")
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            (path,) = [
                n for n in z.namelist() if "_bem_chm_" in n and n.endswith(".tif")
            ]
            with rasterio.MemoryFile(z.read(path)) as mem, mem.open() as ref:
                if (
                    ref.descriptions[1] != "CHM"
                    or ref.crs.to_epsg() != 3153
                    or ref.res != (1, 1)
                ):
                    raise ValueError("Unexpected grid")
                parts.append((ref.bounds, ref.read(2, masked=True).filled(np.nan)))
    left = min(b.left for b, _ in parts)
    top = max(b.top for b, _ in parts)
    shape = (
        int(top - min(b.bottom for b, _ in parts)),
        int(max(b.right for b, _ in parts) - left),
    )
    result = np.full(shape, np.nan, "f4")
    shared = 0
    for bounds, a in parts:
        i, j = int(top - bounds.top), int(bounds.left - left)
        view = result[i : i + a.shape[0], j : j + a.shape[1]]
        shared += int(np.count_nonzero(np.isfinite(view) & np.isfinite(a)))
        # The first archive owns any shared pixel.
        np.copyto(view, a, where=~np.isfinite(view))
    return result, shared


def cover(folder, device, repeat=7):
    data, overlap = mosaic(folder)
    cpu, ref = median_ms(lambda: reference_cover(data), repeat)
    kernel = torch.ones((1, 1, 1, 21), device=device)
    x = torch.from_numpy(data)
    uploaded = x.to(device)
    resident, _ = median_ms(lambda: tensor_cover(uploaded, kernel), repeat, device)
    total, out = median_ms(
        lambda: tensor_cover(x.to(device), kernel).cpu().numpy(), repeat, device
    )
    np.testing.assert_allclose(out, ref, rtol=0, atol=1e-5, equal_nan=True)
    return dict(
        shape=data.shape,
        overlap=overlap,
        valid=int(np.isfinite(out).sum()),
        scipy_ms=cpu,
        resident_ms=resident,
        transfer_included_ms=total,
        repeat=repeat,
        max_error_pp=float(np.nanmax(abs(out - ref))),
    )


def fit(inputs, devices):
    x, y, g, _ = species_inputs(inputs)
    groups = np.unique(g)
    report = dict(stands=len(groups), plots=len(x), rounds=24)
    results = {}
    targets = np.stack([y[g == group][0] for group in groups])
    baseline = (targets.sum(axis=0) - targets) / (len(groups) - 1)
    report["mean_baseline_mae_pp"] = float(np.mean(abs(baseline - targets)))
    for device in devices:
        fit_s = 0
        predictions = []
        start = time.perf_counter()
        for group in groups:
            train = g != group
            _, inv, counts = np.unique(
                g[train], return_inverse=True, return_counts=True
            )
            # Equal mass per training stand, mean row weight one.
            weights = 1.0 / counts[inv]
            dtrain = xgb.DMatrix(
                x[train], label=y[train], weight=weights / weights.mean(), nthread=2
            )
            then = time.perf_counter()
            booster = xgb.train(
                dict(
                    device=device,
                    tree_method="hist",
                    max_depth=4,
                    eta=0.1,
                    nthread=2,
                    seed=42,
                ),
                dtrain,
                num_boost_round=report["rounds"],
            )
            if device == "cuda":
                torch.cuda.synchronize()
            fit_s += time.perf_counter() - then
            actual = json.loads(booster.save_config())["learner"]["generic_param"][
                "device"
            ]
            if actual.split(":")[0] != device:
                raise ValueError(f"Unexpected training device {actual}")
            p = booster.predict(xgb.DMatrix(x[~train], nthread=2)).mean(axis=0).clip(0)
            predictions.append(100 * p / p.sum())
        results[device] = np.stack(predictions)
        report[device] = dict(
            fit_s=round(fit_s, 4),
            overall_s=round(time.perf_counter() - start, 4),
            mae_pp=float(np.mean(abs(results[device] - targets))),
        )
    if "cuda" in results:
        report["max_prediction_delta_pp"] = float(
            np.max(abs(results["cuda"] - results["cpu"]))
        )
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cpu-check", action="store_true")
    parser.add_argument("--inputs", type=Path)
    parser.add_argument("--references", type=Path)
    args = parser.parse_args()
    devices = ["cpu"] if args.cpu_check else ["cpu", "cuda"]
    torch.set_num_threads(2)
    torch.backends.cudnn.allow_tf32 = False
    torch.backends.cudnn.deterministic = True
    print(
        json.dumps(
            dict(
                gpu=None if args.cpu_check else torch.cuda.get_device_name(),
                torch=torch.__version__,
                xgboost=xgb.__version__,
            )
        ),
        flush=True,
    )
    print(
        json.dumps(dict(training=fit(args.inputs, devices)), allow_nan=False),
        flush=True,
    )
    with torch.no_grad():
        print(
            json.dumps(
                dict(mosaic=cover(args.references, devices[-1])), allow_nan=False
            ),
            flush=True,
        )
