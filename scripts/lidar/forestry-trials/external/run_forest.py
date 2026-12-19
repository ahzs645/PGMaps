"""Inference-only adapter for the official ForestFormer3D 300-query checkpoint."""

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
from run_scatr import Attr, Registry, collate, load_module
from scipy.spatial import cKDTree
from torch_cluster import fps


def load():
    verify_source("ForestFormer3D")
    r = Registry()
    src = Path("ForestFormer3D/oneformer3d")
    blocks = load_module(src.parent / "tools/base_modules.py", r, {})
    nms = load_module(src / "mask_matrix_nms.py", r, {})
    for module in ["spconv_unet", "query_decoder", "oneformer3d"]:
        load_module(
            src / (module + ".py"),
            r,
            {
                "mask_matrix_nms": nms["mask_matrix_nms"],
                "MLP": blocks["MLP"],
                "Seq": blocks["Seq"],
                "FastBatchNorm1d": blocks["FastBatchNorm1d"],
            },
        )
    model = r.build(
        {
            "type": "ForAINetV2OneFormer3D_XAwarequery",
            "in_channels": 3,
            "num_channels": 32,
            "voxel_size": 0.2,
            "num_classes": 3,
            "min_spatial_shape": 128,
            "stuff_classes": [0],
            "thing_cls": [1, 2],
            "prepare_epoch": 1000,
            "query_point_num": 300,
            "radius": 16,
            "score_th": 0.4,
            "backbone": {
                "type": "SpConvUNet",
                "num_planes": [32, 64, 96, 128, 160],
                "return_blocks": True,
            },
            "decoder": {
                "type": "ForAINetv2QueryDecoder_XAwarequery",
                "num_layers": 6,
                "num_classes": 1,
                "num_instance_queries": 0,
                "num_semantic_queries": 3,
                "num_instance_classes": 3,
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
            "test_cfg": Attr(
                topk_insts=300,
                inst_score_thr=0.0,
                pan_score_thr=0.0,
                npoint_thr=10,
                obj_normalization=True,
                obj_normalization_thr=0.01,
                sp_score_thr=0.15,
                nms=True,
                matrix_nms_kernel="linear",
                num_sem_cls=3,
                stuff_cls=[0],
                thing_cls=[0],
            ),
        }
    )
    raw = torch.load(
        "FF-inference.pt", weights_only=True, mmap=True, map_location="cpu"
    )["state_dict"]
    state = {
        k: (v.permute(4, 0, 1, 2, 3).contiguous() if v.ndim == 5 else v)
        for k, v in raw.items()
    }
    model.load_state_dict(state, strict=True)
    model.eval()
    return model


def decoder(d, x, q):
    # Inference only. Release auxiliary masks after each decoder layer.
    inputs = [d.input_proj(x)]
    features = [d.x_mask(x)]
    queries = d._get_queries([q], 1)
    scores, masks, attn = d._forward_head(queries, features)
    for i, cross in enumerate(d.cross_attn_layers):
        del scores, masks
        queries = cross(inputs, queries, attn)
        queries = d.ffn_layers[i](d.self_attn_layers[i](queries))
        scores, masks, attn = d._forward_head(queries, features)
    return scores[0], masks[0]


def predict(net, points, cap=0):
    torch.manual_seed(33)
    n = len(points)
    center = (points[:, :2].amax(0) + points[:, :2].amin(0)) / 2
    assert (points[:, :2] - center).norm(dim=1).max() < net.radius
    v, _ = net.grid_sample(points, torch.arange(n), 0.2)
    if cap and len(v) > cap:
        v = v[torch.randperm(len(v))[:cap]]
    sites, feat, inv, shape = collate(net, [v])
    x = net.extract_feat(spconv.SparseConvTensor(feat, sites, shape, 1))[0]
    idx = torch.where(net.BiSemantic(x).argmax(1) == 1)[0]
    print("centroids", len(v), "voxels", len(x), "foreground", len(idx), flush=True)
    if len(idx) < 2:
        return np.zeros(n, "i4")
    picked = idx[
        fps(
            net.Embed(x)[idx],
            torch.zeros(len(idx), dtype=torch.long),
            ratio=min(300 / len(idx), 1.0),
        )
    ]
    scores, masks = decoder(net.decoder, x, x[picked])
    assert torch.isfinite(scores).all() and torch.isfinite(masks).all()
    sem = net.pred_sem(masks[-3:], inv)
    z = v[sem == 0, 2]
    hits, _, conf, _ = net.pred_inst_sem_test(
        masks[:-3],
        scores[:-3],
        inv,
        0.0,
        sem,
        v,
        z.max().item() if len(z) else float("inf"),
        picked,
    )
    del masks, scores
    valid = (conf > net.score_th) & ~hits[
        :, (v[:, :2] - center).norm(dim=1) > net.radius - 0.5
    ].any(1)
    hits, conf = hits[valid].numpy(), conf[valid].numpy()
    if not len(hits):
        return np.zeros(n, "i4")
    # Nearest centroid transfer with a KD-tree instead of O(N*M) cdist.
    nearest = cKDTree(v.numpy()).query(points.numpy())[1]
    owner = np.full(len(v), -1)
    for i in np.argsort(conf, kind="stable"):
        owner[hits[i]] = i
    owner[sem.numpy() == 0] = -1
    src = owner[nearest]
    use = np.flatnonzero(np.bincount(src[src >= 0]) >= 10)
    best = [(np.flatnonzero(hits[i][nearest]), i, float(conf[i])) for i in use]
    ids, _, _ = net.merge_overlapping_instances_by_score_speedup(
        src, best, overlap_threshold=0.3
    )
    return (ids + 1).astype("i4")


@torch.inference_mode()
def run(selected):
    net = load()
    for k in selected:
        start = time.perf_counter()
        raw = np.load(Path(os.environ["las"]) / (k + ".npz"))["xyz"]
        mask = raw[:, 2] >= 2
        np.testing.assert_array_equal(
            raw[mask], np.load(where / "pilot" / (k + "-cloud.npz"))["xyz"]
        )
        ids = predict(net, torch.from_numpy(raw.astype("f4")))
        t = time.perf_counter() - start
        print(
            "FF3D", k, len(ids), len(np.unique(ids[ids > 0])), round(t, 4), flush=True
        )
        np.savez_compressed(k + "-FF3D.npz", pred=ids[mask], seconds=t)
        del raw, ids, mask
        gc.collect()


if __name__ == "__main__":
    run(sys.argv[1:] or plots)
