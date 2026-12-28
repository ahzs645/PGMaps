"""Freeze a small forward and scoring reference using the earlier Hugging Face NumPy adapter."""

import os
import sys
from pathlib import Path

import numpy as np

base = Path(os.environ["EVIDENCE"]).resolve()
sys.path.insert(0, str(base))
os.environ["PILOT"] = str(base / "pilot")
target = Path("result").resolve()
weights = Path(os.environ["WEIGHTS"]).resolve()
os.chdir(base)
from networks import Model, expit

os.chdir(weights)
key = sys.argv[1] if len(sys.argv) > 1 else "EN22071_1"
d = dict(np.load(base / "out" / (key + "-voxels.npz")))
pos = d["pos"]
c = np.column_stack([np.zeros(len(pos), "i4"), d["grid"]])
for name in ("sat", "fora"):
    m = Model(name)
    x = np.column_stack([pos, d["z"] - (d["minz"] if name == "sat" else 0)])
    z = m.unet(x, c)
    head = {j: m.head(z, j) for j in ["semantic", "offset", "embedding"]}
    ref = np.load(base / "out" / (key + "-" + name + ".npz"))
    np.testing.assert_array_equal(ref["semantic"], head["semantic"].argmax(axis=1))
    # Score one fixed nonempty proposal from the archived predictions to isolate the scorer network.
    keep = np.flatnonzero(ref["standard"] == 1)
    if len(keep) < 10:
        keep = np.arange(300)
    small = m.unet(z[keep], c[keep], True)
    pooled = small.max(axis=0)
    prob = expit(pooled @ m["score_head.weight"].T + m["score_head.bias"])
    assert set(m.w) == m.used
    np.savez_compressed(
        target / (key + "-" + name + "-ref.npz"),
        x=x,
        c=c,
        z=z,
        keep=keep,
        prob=prob,
        **head,
    )
    print(key, name, len(pos), len(keep), prob)
