"""Run one model over all PGMaps source rows with two processes sharing a T4.

Run in a fresh directory. Results stay in that directory. Emit aggregate
coverage and input hashes for verification when using ephemeral workers.
"""

import argparse
import hashlib
import json
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path
from time import perf_counter
from types import SimpleNamespace
import zipfile

from benchmark_tree_cuda import FORA, SAT, MODELS, fetch, prepare
from benchmark_windows import URL
from pointgroup_cache import payload_path, verified_bytes
from prepare_full_tile import prepare as shard, SOURCE_SHA, atomic_json


def split_inputs(base, workers):
    """Each worker sees every neighbouring input, with disjoint output ownership."""
    manifest = json.loads((base / "manifest.json").read_text())
    groups = [[] for _ in range(workers)]
    loads = [0] * workers
    for tile in sorted(manifest["tiles"], key=lambda t: -t["returns"]):
        worker = loads.index(min(loads))
        groups[worker].append(f"{tile['x']}-{tile['y']}")
        loads[worker] += tile["returns"]
    return groups


def worker(task):
    from run_full_pointgroup import run

    args, keys = task
    run(args, verified_revision=SAT if args.model == "sat" else FORA, owned=set(keys))


def collect(base, outputs, target):
    """Verify all worker settings and tile ownership before permitting a merge."""
    manifest = json.loads((base / "manifest.json").read_text())
    expected = {f"{t['x']}-{t['y']}": t["returns"] for t in manifest["tiles"]}
    target.mkdir()
    signature = None
    owners = {}
    for part in outputs:
        config = json.loads((part / "run.json").read_text())
        if signature is not None and signature != config:
            raise ValueError("Inconsistent worker configurations")
        signature = config
        for path in part.glob("tile-*.json"):
            meta = json.loads(path.read_text())
            key = meta["tile"]
            if (
                key in owners
                or key not in expected
                or meta["core_returns"] != expected[key]
                or meta["core_missing_returns"]
                or meta["stage"] != "core_inference_completed"
            ):
                raise ValueError("Invalid core coverage")
            verified_bytes(path, meta)
            owners[key] = path
    if (
        set(owners) != set(expected)
        or sum(expected.values()) != manifest["point_count"]
    ):
        raise ValueError("Incomplete tile set")
    digest = hashlib.sha256()
    windows = 0
    for key in sorted(owners):
        path = owners[key]
        meta = json.loads(path.read_text())
        for win in meta["window_inputs"]:
            fields = [
                key,
                win["x_index"],
                win["y_index"],
                win["representative_source_ids_sha256"],
            ]
            digest.update(json.dumps(fields, separators=(",", ":")).encode())
            windows += 1
        payload = payload_path(path, meta)
        payload.replace(target / payload.name)
        path.replace(target / path.name)
    atomic_json(target / "run.json", signature)
    report = dict(
        signature,
        stage="all_core_tiles_inferred",
        completed_tiles=len(expected),
        core_returns_processed=sum(expected.values()),
        window_hash=digest.hexdigest(),
        windows=windows,
        requires_cross_tile_instance_merge=True,
    )
    atomic_json(target / "inference-completed.json", report)
    return report


def main(key, directory, workers, cache="auto"):
    start = perf_counter()
    directory.mkdir(parents=True, exist_ok=False)
    url, digest, root, weights, weight_sha, _ = MODELS[key]
    source = fetch(directory / "source.laz", URL, SOURCE_SHA)
    base = directory / "shards"
    manifest = shard(source, base)
    if manifest["point_count"] != 84608005 or len(manifest["tiles"]) != 969:
        raise ValueError("Unexpected input")
    with zipfile.ZipFile(fetch(directory / "model.zip", url, digest)) as archive:
        archive.extractall(directory)
    repo = directory / root
    prepare(repo)
    checkpoint = fetch(directory / "model.pt", weights, weight_sha)
    groups = split_inputs(base, workers)
    tasks = [
        (
            SimpleNamespace(
                input=base,
                output=directory / f"worker-{i}",
                repo=repo,
                weights=checkpoint,
                model=key,
                device="cuda",
                threads=2,
                cache=cache,
                only=None,
            ),
            keys,
        )
        for i, keys in enumerate(groups)
    ]
    ready = perf_counter()
    print(
        json.dumps(
            dict(
                loaded=key,
                cores=len(manifest["tiles"]),
                workers=workers,
                preparation_s=round(ready - start, 2),
            )
        ),
        flush=True,
    )
    with ProcessPoolExecutor(workers, mp_context=get_context("spawn")) as pool:
        list(pool.map(worker, tasks))
    from merge_full_pointgroup import merge

    target = directory / "results"
    report = collect(base, [args.output for args, _ in tasks], target)
    inferred = perf_counter()
    merge(base, target)
    summary = json.loads((target / "merged/summary.json").read_text())
    summary.update(
        windows=report["windows"],
        window_hash=report["window_hash"],
        workers=workers,
        inference_s=round(inferred - ready, 3),
        total_s=round(perf_counter() - start, 3),
        device=report["gpu"],
        torch=report["torch"],
        cuda=report["cuda"],
    )
    print(json.dumps({"full_tile": summary}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", choices=["sat", "forainet"])
    parser.add_argument("--directory", required=True, type=Path)
    parser.add_argument("--workers", default=2, type=int, choices=(1, 2))
    parser.add_argument("--cache", choices=["auto", "npz", "zstd"], default="auto")
    args = parser.parse_args()
    main(args.model, args.directory, args.workers, args.cache)
