"""Reproduce the 72-window PGMaps tree pilot on both devices in an isolated job."""

import argparse
import hashlib
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import zipfile

import numpy as np

from benchmark_tree_cuda import MODELS, SAT, FORA, fetch, prepare
from prepare_full_tile import SOURCE_SHA, prepare as shard
from run_full_pointgroup import run
from pointgroup_cache import read_tile

URL = "https://nrs.objectstore.gov.bc.ca/gdwuts/093/093g/2024/pointcloud/bc_093g086_4_4_4_xyes_8_utm10_20240713_20240713.laz"
CORE = "27-6"


def compare(cpu, gpu):
    from sklearn.metrics import adjusted_rand_score

    for name in ("source_rows", "core", "predictions_per_return"):
        np.testing.assert_array_equal(cpu[name], gpu[name])
    core = cpu["core"]
    if core.sum() != 103663 or (cpu["predictions_per_return"][core] == 0).any():
        raise ValueError("Incomplete core")
    a, b = cpu["instance"][core], gpu["instance"][core]
    both = (a >= 0) & (b >= 0)
    return dict(
        core=int(core.sum()),
        semantic_differences=int(
            np.count_nonzero(cpu["semantic"][core] != gpu["semantic"][core])
        ),
        assigned_cpu=int((a >= 0).sum()),
        assigned_cuda=int((b >= 0).sum()),
        both=int(both.sum()),
        ari=float(adjusted_rand_score(a[both], b[both])) if both.sum() > 1 else None,
    )


def pilot(key, base, work):
    import torch

    if not torch.cuda.is_available():
        raise RuntimeError("This comparison requires CUDA")
    url, digest, root, weights, weight_sha, _ = MODELS[key]
    with zipfile.ZipFile(fetch(work / "model.zip", url, digest)) as archive:
        archive.extractall(work)
    prepare(work / root)
    checkpoint = fetch(work / "model.pt", weights, weight_sha)
    summary = dict(
        model=key,
        device=torch.cuda.get_device_name(),
        torch=torch.__version__,
        cuda=torch.version.cuda,
    )
    for device in ("cuda", "cpu"):
        out = work / device
        args = SimpleNamespace(
            input=base,
            output=out,
            repo=work / root,
            weights=checkpoint,
            model=key,
            device=device,
            threads=2,
            only=CORE,
        )
        run(args, verified_revision=SAT if key == "sat" else FORA)
        meta = json.loads((out / f"tile-{CORE}.json").read_text())
        if meta["windows"] != 72 or meta["buffered_returns"] != 275802:
            raise ValueError("Unexpected window footprint")
        ids = [w["representative_source_ids_sha256"] for w in meta["window_inputs"]]
        checksum = hashlib.sha256("".join(ids).encode()).hexdigest()
        if summary.setdefault("window_hash", checksum) != checksum:
            raise ValueError("Sampling mismatch")
        summary[device + "_seconds"] = round(meta["seconds"], 4)
        if device == "cuda":
            summary["peak_torch_mib"] = round(
                torch.cuda.max_memory_allocated() / 2**20, 2
            )
    summary.update(
        compare(
            read_tile(work / "cpu" / f"tile-{CORE}.json"),
            read_tile(work / "cuda" / f"tile-{CORE}.json"),
        )
    )
    print(json.dumps(dict(pilot=summary), allow_nan=False), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["prepare", "sat", "forainet"])
    parser.add_argument("--directory", type=Path, required=True)
    args = parser.parse_args()
    args.directory.mkdir(parents=True, exist_ok=True)
    base = args.directory / "shards"
    if args.action == "prepare":
        manifest = shard(fetch(args.directory / "source.laz", URL, SOURCE_SHA), base)
        print(
            json.dumps(
                dict(prepared=manifest["point_count"], cores=len(manifest["tiles"]))
            )
        )
    else:
        with tempfile.TemporaryDirectory() as tmp:
            pilot(args.action, base, Path(tmp))
