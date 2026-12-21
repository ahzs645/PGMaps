"""Opt-in research adapter. One compact, buffered, height-normalized NPZ per plot."""

import argparse
import hashlib
import time
from pathlib import Path

import numpy as np


def digest(p):
    return hashlib.sha256(np.ascontiguousarray(p, dtype="<f8")).hexdigest()


def checked(path, p):
    with np.load(path) as f:
        pred = f["pred"]
        if (
            str(f["sha256"]) != digest(p)
            or pred.shape != (len(p),)
            or pred.dtype.kind not in "iu"
            or np.any(pred < 0)
        ):
            raise ValueError(f"Invalid or unaligned tree IDs in {path}")
        return pred


def run(files, dest, variant):
    import torch

    torch.set_num_threads(1)
    torch.manual_seed(33)
    if variant == "SCFI":
        from run_scatr import models, superpoints

        sp, net = models(True)
    else:
        from run_forest import load, predict

        net = load()
        # One window contains circular BC plots (radius <=16.93 m) + 4 m context.
        net.radius = 22
    dest.mkdir(exist_ok=True, parents=True)
    with torch.inference_mode():
        for f in files:
            with np.load(f) as data:
                raw = data["xyz"]
            if (
                raw.ndim != 2
                or raw.shape[1] != 3
                or len(raw) < 30
                or not np.isfinite(raw).all()
            ):
                raise ValueError(
                    f"{f} requires finite local XYZ metres with heights above ground"
                )
            d = raw[:, :2]
            if (
                np.linalg.norm(d - (d.min(0) + d.max(0)) / 2, axis=1).max() >= 22
                or len(raw) > 100000
            ):
                raise ValueError("Use a buffered crop within 22 m and 100,000 points")
            keep = raw[:, 2] >= 2
            if not keep.any():
                raise ValueError("No elevated points")
            torch.manual_seed(33)
            start = time.perf_counter()
            x = torch.from_numpy(raw.astype("f4"))
            if variant == "SCFI":
                spids = superpoints(sp, x)
                _, ids, scores = net._predict_sp(x, spids, [(0, 0)], 1)
                if not np.isfinite(scores).all():
                    raise ValueError("Nonfinite scores")
            else:
                ids = predict(net, x)
            duration = time.perf_counter() - start
            pred = np.asarray(ids)[keep].astype("i4")
            if np.any(pred < 0):
                raise ValueError("Unexpected negative ID")
            path = dest / f"{f.stem}-{variant}.npz"
            np.savez_compressed(
                path,
                pred=pred,
                sha256=digest(raw[keep]),
                source_sha256=digest(raw),
                seconds=duration,
                model=variant,
                raw_count=len(raw),
                seed=33,
                threads=1,
                radius=net.radius,
            )
            checked(path, raw[keep])
            print(
                f.stem,
                variant,
                len(pred),
                len(np.unique(pred[pred > 0])),
                duration,
                flush=True,
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--model", choices=["SCFI", "FF3D"], default="SCFI")
    parser.add_argument("--dest", type=Path, default=Path("proposals"))
    a = parser.parse_args()
    run(a.files, a.dest, a.model)
