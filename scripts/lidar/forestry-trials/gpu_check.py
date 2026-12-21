"""Compare a second implementation using spconv operators with frozen NumPy outputs.
Use --cuda for a CUDA-capable PyTorch and spconv installation. This does not validate clustering."""

import hashlib
import json
import os
import sys
from pathlib import Path

import numpy as np
import spconv.pytorch as sp
import torch
import torch.nn.functional as F
from safetensors.torch import load_file
from spconv.core import ConvAlgo

torch.set_num_threads(1)
cuda = "--cuda" in sys.argv
if cuda and not torch.cuda.is_available():
    raise RuntimeError("No CUDA device. Refusing silent fallback.")
device = "cuda" if cuda else "cpu"
torch.backends.cuda.matmul.allow_tf32 = False
key = next((s for s in sys.argv[1:] if not s.startswith("-")), "EN22071_1")


def tensor(x):
    return torch.as_tensor(x, device=device)


def norm(y, k):
    a = k + ".module."
    return F.batch_norm(
        y,
        w[a + "running_mean"],
        w[a + "running_var"],
        w[a + "weight"],
        w[a + "bias"],
        training=False,
    )


def hashgrid(v):
    t = v.to(torch.int64)
    return ((t[:, 0] * 2048 + t[:, 1]) * 2048 + t[:, 2]) * 2048 + t[:, 3]


control = "--unchanged-1x1" in sys.argv


def projection_probe():
    with torch.inference_mode():
        m = sp.SubMConv3d(4, 8, 1, bias=False, algo=ConvAlgo.Native).to(device).eval()
        weight = torch.arange(32, device=device, dtype=torch.float32).view_as(m.weight)
        m.weight.copy_(weight)
        v = sp.SparseConvTensor(
            torch.eye(4, device=device),
            tensor([[0, 0, 0, i] for i in range(4)]).int(),
            [1, 1, 4],
            1,
        )
        out = m(v).features
        if torch.equal(out, weight.view(8, 4).T):
            return "out-in"
        if torch.equal(out, weight.view(4, 8)):
            return "flat-in-out"
        raise RuntimeError("Unexpected spconv pointwise layout")


layout = projection_probe()
print("Projection basis test", layout, "untouched", control, flush=True)


def conv(v, goal, k, how):
    weight = w[k + ".weight"]
    ch, s, _, _, ic = weight.shape
    op = {
        "down": sp.SparseConv3d,
        "same": sp.SubMConv3d,
        "up": sp.SparseConvTranspose3d,
    }[how]
    m = (
        op(
            ic,
            ch,
            s,
            stride=1 if how == "same" else 2,
            padding=s // 2,
            bias=False,
            algo=ConvAlgo.Native,
        )
        .to(device)
        .eval()
    )
    if s == 1 and layout == "flat-in-out" and not control:
        weight = weight.view(ch, ic).T.contiguous().view_as(weight)
    m.weight.copy_(weight)
    shape = (v[1][:, 1:].max(dim=0).values + 1).tolist()
    if how == "up":
        shape = [t + 1 for t in shape]
    a = sp.SparseConvTensor(v[0].contiguous(), v[1].int().contiguous(), shape, 1)
    o = m(a)
    if how == "same":
        assert torch.equal(o.indices, goal)
        return o.features
    # Gather only represented parents on the way down and the skip grid on the way up.
    hh, order = torch.sort(hashgrid(o.indices))
    ix = torch.searchsorted(hh, hashgrid(goal))
    assert torch.equal(o.indices[order[ix]], goal)
    return o.features[order[ix]]


def layer(v, goal, k, how):
    y = F.relu(norm(conv(v, goal, k + ".conv", how), k + ".norm"))
    for i in range(2):
        a = k + ".blocks." + str(i)
        r = (
            y
            if a + ".proj.0.weight" not in w
            else norm(conv((y, goal), goal, a + ".proj.0", "same"), a + ".proj.1")
        )
        t = F.relu(norm(conv((y, goal), goal, a + ".conv1", "same"), a + ".norm1"))
        y = F.relu(norm(conv((t, goal), goal, a + ".conv2", "same"), a + ".norm2") + r)
    return y, goal


def unet(x, c, scorer=False):
    steps = 2 if scorer else 7
    model = "scorer" if scorer else "backbone"
    current = (x, c)
    grids = [c]
    paths = []
    for i in range(steps):
        down = i > 0 or scorer
        if down:
            goal = current[1].clone()
            goal[:, 1:] //= 2
            goal = torch.unique(goal, dim=0)
            grids.append(goal)
        current = layer(
            current, grids[-1], model + ".encoder." + str(i), "down" if down else "same"
        )
        paths.append(current)
    for i in range(steps):
        if i:
            skip, loc = paths[-1 - i]
            assert torch.equal(loc, current[1])
            current = (torch.cat([current[0], skip], dim=1), loc)
        up = len(grids) > 1
        if up:
            grids.pop()
        current = layer(
            current, grids[-1], model + ".decoder." + str(i), "up" if up else "same"
        )
    return current[0]


hashes = {
    "sat": "71fa4e4ce042992a14c5fde8d7df18522badf1b043ea054e220d2e9dcd4211db",
    "fora": "69fba70608eff22a02ff0f93c6e752e0c38676c9737bc6fac95f8108c4dc039d",
}
print(device, torch.__version__, torch.cuda.is_available(), flush=True)
with torch.inference_mode():
    for name, expected in hashes.items():
        file = Path(os.environ["WEIGHTS"]) / (name + ".safetensors")
        with file.open("rb") as handle:
            assert hashlib.file_digest(handle, "sha256").hexdigest() == expected
        w = load_file(str(file), device=device)
        ref = dict(np.load("result/" + key + "-" + name + "-ref.npz"))
        c = tensor(ref["c"])
        z = unet(tensor(ref["x"]), c)
        data = {"z": z}
        for k in ("semantic", "offset", "embedding"):
            a = k + "_head."
            v = F.leaky_relu(
                norm(F.linear(z, w[a + "lins.0.weight"]), a + "norms.0"),
                negative_slope=0.2,
            )
            data[k] = F.linear(v, w[a + "lins.1.weight"], w[a + "lins.1.bias"])
        ix = tensor(ref["keep"])
        u = unet(z[ix], c[ix], True)
        data["prob"] = torch.sigmoid(
            F.linear(u.max(dim=0).values, w["score_head.weight"], w["score_head.bias"])
        )
        result = {
            "device": device,
            "layout": layout,
            "unaltered_control": control,
            "torch": torch.__version__,
            "model": name,
            "plot": key,
            "n": len(c),
            "different_classes": int(
                (data["semantic"].argmax(1) != tensor(ref["semantic"]).argmax(1)).sum()
            ),
        }
        for k, a in data.items():
            err = np.abs(a.cpu().numpy() - ref[k])
            result[k + "_max_abs"] = float(err.max())
            result[k + "_mean_abs"] = float(err.mean())
        print(json.dumps(result), flush=True)
        Path(
            "result/"
            + key
            + "-"
            + name
            + "-"
            + device
            + ("-control" if control else "")
            + ".json"
        ).write_text(json.dumps(result, indent=2))
        if not control:
            assert (
                result["different_classes"] == 0
                and max(v for k, v in result.items() if k.endswith("max_abs")) < 0.002
            )
        w.clear()
