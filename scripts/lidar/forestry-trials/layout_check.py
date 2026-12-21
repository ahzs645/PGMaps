"""Decode both pointwise layouts on the three smallest voxel files, with clustering held fixed."""

import csv
import os
import sys
from pathlib import Path

import numpy as np

root = Path(os.environ["EVIDENCE"]).resolve()
target = Path("result").resolve()
sys.path.insert(0, str(root))
weights = Path(os.environ["WEIGHTS"]).resolve()
os.chdir(root)
from networks import Model, accept, score

os.chdir(weights)
records = []
for path in sorted((root / "out").glob("*-voxels.npz"), key=lambda f: f.stat().st_size)[
    :3
]:
    key = path.name.split("-")[0]
    d = dict(np.load(path))
    raw = np.load(root / "pilot" / (key + "-cloud.npz"))
    for name in ("sat", "fora"):
        m = Model(name)
        for k, w in list(m.w.items()):
            if k.endswith("proj.0.weight"):
                m.w[k] = w.reshape(w.shape[-1], w.shape[0]).T.reshape(w.shape)
        sem, cl, sc = m.infer(d)
        changed = accept(len(sem), cl, sc, 0.6, 100)
        old = np.load(root / "out" / (key + "-" + name + ".npz"))
        scored = score(
            raw["xyz"],
            raw["ref"],
            {"KRSC": old["standard"][d["inverse"]], "flat": changed[d["inverse"]]},
        )
        n = int(np.sum(sem != old["semantic"]))
        for layout, s in scored.items():
            r = dict(
                key=key,
                model=name,
                layout=layout,
                n=len(sem),
                different_classes=n,
                **s["summary"],
            )
            records.append(r)
            print(
                key,
                name,
                len(sem),
                n,
                layout,
                r["reference"],
                r["predicted"],
                r["matched"],
                flush=True,
            )
        with (target / "layout-check.csv").open("w") as f:
            out = csv.DictWriter(f, fieldnames=records[0])
            out.writeheader()
            out.writerows(records)
