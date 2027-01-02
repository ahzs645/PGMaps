"""Run the released SegmentAnyTreeV2 checkpoint on CPU and save proposals for the ranker.

The network, weights, window radius, score thresholds and window fusion are upstream's. Differences:
- CUDA-only calls and packages are stubbed. None of the stubbed packages is used by this model.
- Attention uses torch's fused kernel in FP32 (same formula, no flash attention).
- spconv's CPU convolution takes no bias, so the bias is added to its output.
- Windows are 8 m apart by default instead of upstream's 3 m. Set STEP=3 for upstream's spacing,
  which needs four times as many windows on these plots.
"""

import functools
import gc
import importlib
import inspect
import os
import sys
import textwrap
import time
import types
from pathlib import Path

os.environ.setdefault("SATV2_OPT_BATCH_VOXELS", "0")
os.environ.setdefault("SATV2_OPT_THREADS", "1")

import numpy as np
import torch
from bench import plots, where

from pins import verify_source

root = Path("SegmentAnyTreeV2")
# Imported by sibling models in Pointcept, never called by this one.
UNUSED = [
    "pointops",
    "pointops2",
    "pointops2.pointops",
    "pointops2.functions",
    "pointgroup_ops",
    "ocnn",
    "dwconv",
    "MinkowskiEngine",
    "torchsparse",
    "torchsparse.nn",
    "torchsparse.nn.functional",
    "torchsparse.nn.utils",
    "torchsparse.utils",
    "torchsparse.utils.collate",
    "torchsparse.utils.quantize",
    "torch_points3d",
    "torch_points_kernels",
    "clip",
    "peft",
    "swin3d",
]


class Missing(types.ModuleType):
    __path__ = []

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return type(name, (), {})


def stub_gpu():
    for name in UNUSED:
        try:
            importlib.import_module(name)
        except ImportError:
            sys.modules[name] = Missing(name)
    torch.Tensor.cuda = lambda self, *a, **k: self
    torch.nn.Module.cuda = lambda self, *a, **k: self

    from spconv.pytorch import ops

    original = ops.indice_conv
    signature = inspect.signature(original)

    def conv(*args, **kwargs):
        call = signature.bind(*args, **kwargs)
        bias = call.arguments.pop("bias", None)
        out = original(**call.arguments)
        return out if bias is None else out + bias

    ops.indice_conv = conv


def fuse_attention(module):
    """Replace only the explicit softmax attention block. Fail if upstream changes it."""
    cls = module.SerializedAttention
    src = textwrap.dedent(inspect.getsource(cls.forward))
    start = src.index("        if _ATTN_CHUNK > 0")
    end = src.index("    else:\n", src.index("feat = (attn @ v)"))
    call = (
        "        assert not self.enable_rpe\n"
        "        feat = torch.nn.functional.scaled_dot_product_attention("
        "q, k, v, scale=self.scale).transpose(1, 2).reshape(-1, C)\n"
    )
    scope = {}
    exec(src[:start] + call + src[end:], module.__dict__, scope)
    cls.forward = scope["forward"]


def load():
    verify_source("SegmentAnyTreeV2")
    stub_gpu()
    sys.path.insert(0, str(root.resolve()))
    import pointcept.models.point_transformer_v3.point_transformer_v3m1_base as ptv3
    from pointcept.models import modules
    from segmentanytreev2 import model, pipeline

    modules.is_ocnn_module = lambda m: False
    fuse_attention(ptv3)
    full = torch.load
    torch.load = lambda *a, **k: full(*a, **{**k, "weights_only": True})
    try:
        net, _ = model.load_model(
            str(root / "configs/segmentanytreev2_forinstance_v3.py"),
            "SAT2.pt",
            device="cpu",
            flash=False,
        )
    finally:
        torch.load = full
    window = model.predict_window
    pipeline.predict_window = lambda m, c, g, **k: window(
        m, c, g, device="cpu", amp=False
    )
    from segmentanytreev2.predict import segment_points

    step = float(os.getenv("STEP", "8"))
    return functools.partial(
        segment_points, net, s=pipeline.InferenceSettings(step=step)
    )


@torch.inference_mode()
def run(selected):
    predict = load()
    for k in selected:
        start = time.perf_counter()
        raw = np.load(Path(os.environ["las"]) / (k + ".npz"))["xyz"]
        mask = raw[:, 2] >= 2
        np.testing.assert_array_equal(
            raw[mask], np.load(where / "pilot" / (k + "-cloud.npz"))["xyz"]
        )
        # The point order of each block is shuffled upstream. Fix the seed per plot, not per run.
        torch.manual_seed(0)
        ids = predict(raw)[0].astype("i4")
        assert len(ids) == len(mask) and ids.min() >= 0
        t = time.perf_counter() - start
        print("SAT2", k, len(ids), int(ids.max()), round(t, 4), flush=True)
        np.savez_compressed(k + "-SAT2.npz", pred=ids[mask], seconds=t)
        del raw, ids, mask
        gc.collect()


if __name__ == "__main__":
    run(sys.argv[1:] or plots)
