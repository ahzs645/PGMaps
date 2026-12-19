"""Exercise the pinned SCATR-ITS superpoint and segmentation checkpoints on CPU."""

import ast
import gc
import os
import sys
import time
from pathlib import Path

import numpy as np
import spconv.pytorch as spconv
import torch
from bench import plots, where
from pins import verify_source
from torch_scatter import scatter_mean

root = Path("scatr_its")
sys.path.insert(0, str(root.resolve() / "torch-graph-components/src"))


class Wrapper(torch.nn.Module):
    def __init__(self, **kwargs):
        super().__init__()


class Base3DDetector(Wrapper):
    pass


class Attr(dict):
    __getattr__ = dict.__getitem__


class Registry:
    def __init__(self):
        self.modules = {}

    def register_module(self):
        def store(cls):
            self.modules[cls.__name__] = cls
            return cls

        return store

    def build(self, cfg):
        if cfg is None:
            return None
        kwargs = cfg.copy()
        return self.modules[kwargs.pop("type")](**kwargs)


def load_module(path, registry, extra):
    # Only run the pinned Python class definitions and their math imports.
    source = path.read_text().replace(
        'torch.Generator(device="cuda")', 'torch.Generator(device="cpu")'
    )
    if path.name == "query_decoder.py":
        source = source.replace(
            "attn_mask=attn_mask)", "attn_mask=attn_mask,need_weights=False)"
        )
        if "scatr_its" in path.parts:
            source = source.replace(
                "            pred_masks.append(pred_mask)\n\n        aux_outputs",
                "            pred_masks[:] = [pred_mask]\n\n        aux_outputs",
            )
    if path.name == "scatr_its.py" and os.getenv("BOUNDED") == "1":
        # Downstream acceptance is strictly above score_th. Normalization only
        # decreases positive scores, and linear matrix NMS is ordered by
        # pre-decay score. Lower-scored masks cannot suppress a higher one.
        # Split the weighted means to avoid large temporary int64 matrices.
        start = source.index(
            "        pred_masks = pred_masks[topk_ind]",
            source.index("def _collect_pred_inst_masks("),
        )
        end = source.index('        if self.test_cfg.get("nms"', start)
        source = (
            source[:start]
            + """        assert sp_size_aware and self.test_cfg.obj_normalization
        assert self.test_cfg.matrix_nms_kernel == 'linear'
        normal=[]
        for part in topk_ind.split(32):
            values=pred_masks[part].sigmoid()
            flag=values>self.test_cfg.obj_normalization_thr
            normal.append((values*flag*superpoint_sizes).sum(1)/((flag*superpoint_sizes).sum(1)+1e-6))
        pred_scores=pred_scores*torch.cat(normal)
        possible=pred_scores > self.score_th
        pred_masks_sigmoid=pred_masks[topk_ind[possible]].sigmoid_()
        labels=labels[possible]
        pred_scores=pred_scores[possible]
"""
            + source[end:]
        )
    tree = ast.parse("from __future__ import annotations\n" + source)
    tree.body = [
        node
        for node in tree.body
        if (
            isinstance(node, (ast.ClassDef, ast.FunctionDef))
            or isinstance(node, ast.Import)
            and node.names[0].name not in ("MinkowskiEngine", "open3d")
            or isinstance(node, ast.ImportFrom)
            and node.module
            and node.module.split(".")[0]
            in {
                "__future__",
                "torch",
                "torch_scatter",
                "torch_cluster",
                "torch_graph_components",
                "typing",
                "collections",
                "spconv",
                "tqdm",
            }
        )
    ]
    ns = dict(
        MODELS=registry,
        BaseModule=torch.nn.Module,
        Base3DDetector=Base3DDetector,
        **extra,
    )
    exec(compile(tree, str(path), "exec"), ns)  # noqa: S102 - SHA-256 pinned upstream code
    return ns


def collate(self, points):
    # CPU equivalent of ME batch_sparse_collate + TensorField.sparse (unweighted mean).
    assert len(points) == 1
    v = points[0]
    grid = ((v - v.amin(0)) / self.voxel_size).floor().int()
    sites, inv = torch.unique(grid, dim=0, return_inverse=True)
    coords = torch.column_stack([torch.zeros(len(sites), dtype=torch.int32), sites])
    feats = scatter_mean(v - v.mean(0), inv, dim=0)
    shape = torch.clamp(sites.amax(0) + 1, min=self.min_spatial_shape).tolist()
    return coords, feats, inv, shape


def build_model(registry, key, **opts):
    model = registry.build(
        dict(
            in_channels=3,
            num_channels=32,
            voxel_size=0.2,
            num_semantic_classes=2,
            min_spatial_shape=128,
            test_mode=True,
            backbone={
                "type": "SpConvUNet",
                "num_planes": [32, 64, 96, 128, 160],
                "return_blocks": True,
            },
            cylinder_stride_mode="max_stride",
            **opts,
        )
    )
    model._collate = collate.__get__(model)
    raw = torch.load(
        key + "-inference.pt", mmap=True, map_location="cpu", weights_only=True
    )["state_dict"]
    # Undo the permutation of util/hooks.py before loading into spconv 2.3.8.
    state = {
        k: (v.permute(4, 0, 1, 2, 3).contiguous() if v.ndim == 5 else v)
        for k, v in raw.items()
    }
    model.load_state_dict(state, strict=True)
    model.eval()
    return model


def models(fi=False):
    verify_source("scatr_its")
    reg = Registry()
    src = root / "scatr_its"
    t = load_module(src / "tools.py", reg, {})
    use = {
        k: t[k]
        for k in [
            "Seq",
            "MLP",
            "generate_cylindrical_regions",
            "generate_cylindrical_regions_max_stride",
            "mask_matrix_nms",
        ]
    }
    for module in [
        "spconv_unet",
        "query_decoder",
        "dynamic_queries",
        "superpoint_generator",
        "scatr_its",
    ]:
        load_module(src / (module + ".py"), reg, use)
    sp = build_model(
        reg,
        "FIsp" if fi else "SCsp",
        type="SuperpointGenerator",
        radius=46 if fi else 32,
        num_points=5000000 if fi else 10000000,
        sp_merge_mode="order",
        test_cfg=Attr(),
    )
    net = build_model(
        reg,
        "FInet" if fi else "SCnet",
        type="SCATR_ITS",
        radius=16 if fi else 24,
        criterion=None,
        train_cfg={},
        dynamic_query_module={
            "type": "DynamicQueryModule",
            "in_channels": 32,
            "bins": {0: 100, 10: 250, 20: 300, 40: 400, 80: 500}
            if fi
            else {0: 150, 15: 300, 25: 900, 45: 1350, 75: 1800},
            "ordinal": True,
        },
        decoder={
            "type": "QueryDecoder",
            "num_layers": 6,
            "num_semantic_queries": 2,
            "in_channels": 32,
            "d_model": 256,
            "num_heads": 8,
            "hidden_dim": 1024,
            "dropout": 0.0,
            "activation_fn": "gelu",
            "iter_pred": True,
            "attn_mask": True,
            "fix_attention": True,
            "objectness_flag": True,
        },
        test_cfg=Attr(
            topk_insts=500 if fi else 1800,
            inst_score_thr=0.0,
            pan_score_thr=0.0,
            npoint_thr=10 if fi else 5,
            obj_normalization=True,
            obj_normalization_thr=0.01,
            sp_score_thr=0.15,
            z_diff_thr=5 if fi else 20,
            nms=True,
            matrix_nms_kernel="linear",
        ),
    )
    return sp, net


def superpoints(model, x):
    # A single cylinder contains the entire plot. No edge merging is required.
    assert np.linalg.norm(np.ptp(x.numpy()[:, :2], axis=0) / 2) < model.radius
    v, _, back = model._grid_sample(
        x, torch.arange(len(x)), model.voxel_size, model.num_points, model.chunk_size
    )
    coords, feats, idx, shape = model._collate([v])
    out = model.extract_feat(spconv.SparseConvTensor(feats, coords, shape, 1))[0]
    sem = (model.bg_fg_semantic_head(out) > 0).long().flatten()[idx]
    labels = model._generate_superpoints_bg_fg(v, model.embed(out)[idx], sem)
    print(
        "superpoints",
        len(v),
        int(labels.max()) + 1,
        round(sem.float().mean().item(), 3),
        flush=True,
    )
    return labels[back]


@torch.inference_mode()
def run(selected):
    torch.manual_seed(33)
    method = os.environ.get("MODEL", "SCATR")
    assert method in ("SCATR", "SCFI")
    sp, net = models(method == "SCFI")
    for k in selected:
        start = time.perf_counter()
        raw = np.load(Path(os.environ["las"]) / (k + ".npz"))["xyz"]
        mask = raw[:, 2] >= 2
        np.testing.assert_array_equal(
            raw[mask], np.load(where / "pilot" / (k + "-cloud.npz"))["xyz"]
        )
        x = torch.from_numpy(raw.astype("f4"))
        del raw
        lab = superpoints(sp, x)
        split = time.perf_counter()
        sem, ids, scores = net._predict_sp(x, lab, [(0, 0)], 1)
        done = time.perf_counter()
        assert len(ids) == len(mask) and ids.min() >= 0 and np.isfinite(scores).all()
        print(
            method,
            k,
            len(ids),
            int(ids.max()),
            round((ids > 0).mean(), 4),
            *[round(s, 4) for s in (split - start, done - split, done - start)],
            flush=True,
        )
        np.savez_compressed(
            k + "-" + method + ".npz", pred=ids[mask].astype("i4"), seconds=done - start
        )
        del x, lab, sem, ids, scores
        gc.collect()


if __name__ == "__main__":
    run(sys.argv[1:] or plots)
