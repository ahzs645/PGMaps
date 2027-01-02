"""Repeat PGMaps' candidate ranking experiment after adding pretrained predictions."""

import os
from pathlib import Path

import numpy as np
from bench import groups, inputs, plots
from learn import features
from sklearn.ensemble import ExtraTreesRegressor

from score import pretrained

variant = os.getenv("VARIANT", "hybrid")
extra = {
    "hybrid": pretrained,
    "pair": ["SCFI", "FF3D"],
    "plusFI": ["SCFI"],
    "plusSAT": ["SCFI", "SAT2"],
    # Needs no non-commercial model code: SegmentAnyTreeV2 is MIT.
    "satOnly": ["SAT2"],
}[variant]


def masks(k, lab):
    methods = {name: lab[name] for name in ("raw", "coarse", "grid", "sam")}
    for suffix, keys in [("stem", ["v6Path", "v10Path"]), ("fine", ["s11n6", "s14n6"])]:
        with np.load(Path(os.environ["w"]) / (k + "-" + suffix + ".npz")) as f:
            methods.update({name: f[name] for name in keys})
    for name in extra:
        methods[name] = np.load(k + "-" + name + ".npz")["pred"]
    return methods


def run():
    x, y = {}, {}
    for key in plots:
        p, ref, lab = inputs(key)
        m = masks(key, lab)
        # Reference IDs are used only to compute the regression targets.
        x[key], y[key] = features(p, ref, m)
        if key == plots[0]:
            np.testing.assert_array_equal(features(p, np.zeros_like(ref), m)[0], x[key])
        print("features", key, x[key].shape, flush=True)
        del p, ref, lab, m
    for site in sorted({k[:7] for k in plots}):
        train = [k for k in plots if not k.startswith(site)]
        test = [k for k in plots if k.startswith(site)]
        assert len({k[:7] for k in train}) == 3 and not set(train).intersection(test)
        estimates = {k: [] for k in test}
        for seed in (17, 23, 42):
            reg = ExtraTreesRegressor(
                n_estimators=72,
                min_samples_leaf=4,
                random_state=seed,
                max_features=0.45,
                n_jobs=1,
            )
            reg.fit(
                np.vstack([x[k] for k in train]), np.concatenate([y[k] for k in train])
            )
            for k in test:
                estimates[k].append(reg.predict(x[k]))
            del reg
        for k in test:
            p, _, lab = inputs(k)
            m = masks(k, lab)
            choices = [
                (key, ix) for key, ids in m.items() for ix in groups(p[:, 2], ids)[1]
            ]
            avg = np.mean(estimates[k], axis=0)
            assert len(choices) == len(avg)
            pred = np.zeros(len(p), "i4")
            source = ["background"]
            for i in np.argsort(-avg, kind="stable"):
                if avg[i] < 0.30:
                    break
                name, ix = choices[i]
                free = ix[pred[ix] == 0]
                if len(free) >= 0.60 * len(ix):
                    pred[free] = len(source)
                    source.append(name)
            np.savez_compressed(
                f"{k}-{variant}.npz",
                pred=pred,
                source=source,
            )
            print(k, len(source) - 1, flush=True)


if __name__ == "__main__":
    run()
