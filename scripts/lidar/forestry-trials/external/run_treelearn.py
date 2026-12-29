"""TreeLearn inference adapter. Run from a clean run directory with pinned upstream sources."""

import ast
import gc
import os
import sys
import time
from pathlib import Path
from types import ModuleType, SimpleNamespace

import numpy as np
import spconv.pytorch as spconv
import torch
from bench import plots, where
from jakteristics import compute_features
from pins import verify_source
from sklearn.cluster import DBSCAN, HDBSCAN
from sklearn.neighbors import KNeighborsClassifier

N_JOBS = 1


def load():
    verify_source("TreeLearn")
    # Import only the inference functions. No training, GIS export or CUDA launcher.
    util = ModuleType("tree_learn.util.train")
    util.cuda_cast = lambda f: f
    util.point_wise_loss = None
    sys.modules[util.__name__] = util
    from tree_learn.model import TreeLearn

    path = Path("TreeLearn/tree_learn/util/pipeline.py")
    code = ast.parse(path.read_text())
    names = {
        "get_instances",
        "group_dbscan",
        "group_hdbscan",
        "make_labels_consecutive",
        "assign_remaining_points_nearest_neighbor",
    }
    code.body = [
        x for x in code.body if isinstance(x, ast.FunctionDef) and x.name in names
    ]
    assert {x.name for x in code.body} == names
    ns = {
        "np": np,
        "torch": torch,
        "N_JOBS": N_JOBS,
        "DBSCAN": DBSCAN,
        "HDBSCAN": HDBSCAN,
        "KNeighborsClassifier": KNeighborsClassifier,
    }
    exec(compile(code, str(path), "exec"), ns)  # noqa: S102 - SHA-256 pinned upstream code
    return TreeLearn, SimpleNamespace(**{name: ns[name] for name in names})


def voxel_centers(points):
    x = points.round(2)
    grid = np.floor((x + np.abs(x).max() + 100) / 0.1).astype(np.int64)
    key = (grid[:, 0] * 8192 + grid[:, 1]) * 8192 + grid[:, 2]
    assert grid.min() >= 0 and grid.max() < 8192
    _, inv, n = np.unique(key, return_inverse=True, return_counts=True)
    centers = np.column_stack([np.bincount(inv, weights=v) / n for v in x.T])
    return centers, inv


def network(model, centers):
    # Published use_feats=False, use_coords=False -> 4 ones per occupied cell.
    # One sparse plot at a time. Keep xyz order as in upstream voxelize().
    xyz = (centers - centers.mean(0)).astype("f4")
    grid = np.floor((xyz - xyz.min(0)) / 0.1).astype(np.int32)
    sites, back = np.unique(grid, axis=0, return_inverse=True)
    ijk = torch.from_numpy(np.column_stack([np.zeros(len(sites), "i4"), sites]))
    features = torch.ones((len(sites), 4))
    inp = spconv.SparseConvTensor(features, ijk, [500, 500, 1000], 1)
    val = model.output_layer(model.unet(model.input_conv(inp)))
    assert torch.equal(ijk, val.indices)
    out = model.forward_head(val, torch.from_numpy(back))
    return out["semantic_prediction_logits"].numpy(), out["offset_predictions"].numpy()


def group(funcs, centers, verticality, logits, off, minimum=50):
    cfg = SimpleNamespace(
        tree_conf_thresh=0.5,
        tau_vert=0.6,
        tau_off=4,
        tau_group=0.15,
        tau_min=minimum,
        use_hdbscan=True,
    )
    seed = (
        (logits[:, 0] >= logits[:, 1]) & (verticality > 0.6) & (np.abs(off[:, 2]) < 4)
    )
    if seed.sum() < minimum:
        return np.zeros(len(centers), dtype="i4")
    ids = funcs.get_instances(centers, off, logits, cfg, verticality, 0, 0, -1, 1)
    active = ids != 0
    if (ids > 0).sum() >= 5 and (ids < 0).any():
        ids[active] = funcs.assign_remaining_points_nearest_neighbor(
            centers[active] + off[active], ids[active], -1
        )
    return np.maximum(ids, 0).astype("i4")


@torch.no_grad()
def run(weight, selected):
    cls, funcs = load()
    state = torch.load(weight + ".pt", map_location="cpu", weights_only=True, mmap=True)
    net = cls(use_feats=False, use_coords=False)
    net.load_state_dict(
        state.get("net", state.get("state_dict", state)), strict=True, assign=True
    )
    net.eval()
    for k in selected:
        start = time.perf_counter()
        x = np.load(Path(os.environ["las"]) / (k + ".npz"))["xyz"]
        mask = x[:, 2] >= 2
        np.testing.assert_array_equal(
            x[mask], np.load(where / "pilot" / (k + "-cloud.npz"))["xyz"]
        )
        v, inv = voxel_centers(x)
        del x
        a = compute_features(
            v, search_radius=0.6, feature_names=["verticality"], num_threads=2
        )[:, 0]
        a[np.isnan(a)] = np.nanmean(a)
        mid = time.perf_counter()
        logits, off = network(net, v)
        assert np.isfinite(logits).all() and np.isfinite(off).all()
        end = time.perf_counter()
        y = group(funcs, v, a, logits, off)
        snapshot = np.maximum(y[inv[mask]], 0)
        done = time.perf_counter()
        print(
            weight,
            k,
            len(inv),
            len(v),
            round((logits[:, 0] >= logits[:, 1]).mean(), 4),
            y.max(),
            *[round(t, 4) for t in (mid - start, end - mid, done - end, done - start)],
            flush=True,
        )
        np.savez_compressed(
            k + "-" + weight + ".npz", pred=snapshot, seconds=done - start
        )
        del y, off, v, inv, a, mask, logits, snapshot
        gc.collect()


if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2:] or plots)
