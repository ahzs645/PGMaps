"""Test the existing proposal ranker with optional external masks on separate ALS plots."""

import argparse
import os
from pathlib import Path
from time import perf_counter

import numpy as np
from bench import graph, groups, inputs, paths, plots
from generate import checked, digest
from learn import features
from sklearn.ensemble import ExtraTreesRegressor
from stems import route, stem_axes, vertical


def generators(p):
    # Stable metric grid, independent of the plot radius. Input is centred at zero.
    local = p + [30, 30, 0]
    if local[:, :2].min() < 0:
        raise ValueError("Use plot-local coordinates")
    g = graph(local, step=0.13, scale=0.85, n=12)
    weights = paths(g, 2.6)
    out = {}
    for width, cut, name in [
        (0.17, 6, "v6Path"),
        (0.17, 10, "v10Path"),
        (0.11, 6, "s11n6"),
        (0.14, 6, "s14n6"),
    ]:
        a, s = vertical(local, width, 3 if width == 0.17 else 6)
        seeds = a[s[:, 0] >= cut]
        out[name] = (
            route(g, weights, seeds, stem_axes(local, seeds))[0]
            if len(seeds)
            else np.zeros(len(p), "i4")
        )
    return out


def base(d):
    return {
        n: d[v]
        for n, v in [
            ("raw", "wb05_raw"),
            ("coarse", "wb25_raw"),
            ("grid", "grid"),
            ("sam", "sam"),
        ]
    }


def train(k, folder, extra):
    p, y, lab = inputs(k)
    m = {name: lab[name] for name in ("raw", "coarse", "grid", "sam")}
    for suffix, keys in [("stem", ["v6Path", "v10Path"]), ("fine", ["s11n6", "s14n6"])]:
        with np.load(Path(os.environ["w"]) / f"{k}-{suffix}.npz") as f:
            m.update({name: f[name] for name in keys})
    for name in extra:
        m[name] = np.load(folder / f"{k}-{name}.npz")["pred"]
    return features(p, y, m)


def assign(p, m, scores):
    choices = [
        (name, tag, ix)
        for name, ids in m.items()
        for tag, ix in zip(*groups(p[:, 2], ids))
    ]
    if len(choices) != len(scores):
        raise ValueError("Candidate order")
    pred = np.zeros(len(p), "i4")
    source = ["background"]
    orig = [0]
    prob = [0.0]
    for i in np.argsort(-scores, kind="stable"):
        if scores[i] < 0.30:
            break
        name, tag, ix = choices[i]
        free = ix[pred[ix] == 0]
        if len(free) >= 0.60 * len(ix):
            pred[free] = len(source)
            source.append(name)
            orig.append(int(tag))
            prob.append(scores[i])
    return {"pred": pred, "source": source, "proposal_id": orig, "estimated_iou": prob}


def run(files, folder, extra, dest, proposals):
    dest.mkdir(exist_ok=True, parents=True)
    start = perf_counter()
    if len(plots) != 13:
        raise ValueError("Expected 13 frozen BorFIT label plots")
    x, y = zip(*(train(k, folder, extra) for k in plots))
    models = [
        ExtraTreesRegressor(
            n_estimators=72,
            min_samples_leaf=4,
            random_state=s,
            max_features=0.45,
            n_jobs=1,
        ).fit(np.vstack(x), np.concatenate(y))
        for s in (17, 23, 42)
    ]
    print("training", perf_counter() - start, flush=True)
    for f in files:
        start = perf_counter()
        k = f.stem
        with np.load(f) as d:
            p = d["xyz"]
            m = base(d)
        if p.ndim != 2 or p.shape[1] != 3 or not len(p) or not np.isfinite(p).all():
            raise ValueError(f"{f} requires finite local XYZ points")
        if any(
            a.shape != (len(p),) or a.dtype.kind not in "iu" or np.any(a < -1)
            for a in m.values()
        ):
            raise ValueError(f"Invalid candidate arrays for {f}")
        if p[:, 2].min() < 2:
            raise ValueError("Expected only elevated source rows")
        if (
            len(p) < 30
            or p[:, 2].max() < 5
            or len(np.unique(np.floor((p - p.min(0)) / 0.13), axis=0)) <= 12
        ):
            raise ValueError(f"{f} lacks enough elevated returns for the ranker")
        m.update(generators(p))
        for name in extra:
            m[name] = checked(proposals / f"{k}-{name}.npz", p)
        if not any(len(groups(p[:, 2], ids)[0]) for ids in m.values()):
            raise ValueError(f"No eligible candidate in {f}")
        # Every volume and stem field remains outside the proposal selection.
        x, _ = features(p, np.zeros(len(p), dtype=int), m)
        scores = np.mean([reg.predict(x) for reg in models], axis=0)
        result = assign(p, m, scores)
        seconds = perf_counter() - start
        np.savez_compressed(
            dest / f"{k}.npz", sha256=digest(p), seconds=seconds, **result, **m
        )
        print(k, int(result["pred"].max()), round(seconds, 3), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--training", type=Path, default=Path("original"))
    parser.add_argument("--proposals", type=Path, default=Path("proposals"))
    parser.add_argument("--variant", choices=["rank", "plusFI", "pair"], default="rank")
    parser.add_argument("--dest", type=Path, required=True)
    a = parser.parse_args()
    run(
        a.files,
        a.training,
        {"rank": [], "plusFI": ["SCFI"], "pair": ["SCFI", "FF3D"]}[a.variant],
        a.dest,
        a.proposals,
    )
