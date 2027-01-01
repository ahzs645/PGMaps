"""How well City LiDAR and photos tell the labelled trees apart. Whole tiles are held out: a tree is always scored by a
classifier that saw no tree from its tile.

    python species_score.py

Needs species.json from species_features.py with at least three tiles. Larch is left out of conifer or broadleaf.
"""

import json
from collections import Counter
from multiprocessing import Pool

import numpy as np
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import confusion_matrix, roc_auc_score

from common import LIDAR_YEARS, PHOTO_YEARS, WORK
from labels import CONIFERS
from species_features import LIDAR_NAMES, PHOTO_NAMES

every = json.load(open(WORK / "species.json"))
A, B = len(LIDAR_NAMES), len(PHOTO_NAMES)
last = (len(LIDAR_YEARS) - 1) * A
trees = [
    r for r in every if np.isfinite(r["li"] + r["ph"]).all() and r["li"][last] > 0.7 * r["li"][A]
]  # still standing in 2026
label, tile = (np.array([r[k] for r in trees]) for k in "lt")
li, ph = (np.array([r[k] for r in trees]) for k in ("li", "ph"))
size = np.array([[r["h"], r["area"]] for r in trees])
lidar = {y: li[:, n * A : (n + 1) * A] for n, y in enumerate(LIDAR_YEARS)}
photo = {y: ph[:, n * B : (n + 1) * B] for n, y in enumerate(PHOTO_YEARS)}
conifer, not_larch = np.isin(label, CONIFERS), label != "larch"
spruce = np.where(np.isin(label, ("white spruce", "blue spruce")), "spruce", label)
common_groups = [k for k, v in Counter(spruce).items() if v >= 20]
shape = [n for n, k in enumerate(LIDAR_NAMES) if not any(w in k for w in ("brightness", "return"))]
INPUTS = {
    # leaves on in 2018, off in 2023 and 2026; "shape" leaves out brightness and return counts
    **{f"LiDAR {y}": np.c_[size, lidar[y]] for y in LIDAR_YEARS},
    **{f"LiDAR {y} shape": np.c_[size, lidar[y][:, shape]] for y in LIDAR_YEARS},
    "LiDAR 3 years": np.c_[size, li],
    "photo 2020": photo[2020],
    "photos 4 years": ph,
    "everything": np.c_[size, li, ph],
}
TASKS = {
    "conifer or broadleaf": (np.where(conifer, "conifer", "broadleaf"), not_larch),
    "spruce, birch, aspen/poplar or Douglas-fir": (
        spruce,
        np.isin(spruce, ("spruce", "Douglas-fir", "birch", "aspen/poplar")),
    ),
    "white or blue spruce": (label, np.isin(label, ("white spruce", "blue spruce"))),
    "all common groups": (spruce, np.isin(spruce, common_groups) & not_larch),
}


def held_out(job):
    task, name, out, seed = job
    y, use = TASKS[task]
    test, train = (tile == out) & use, (tile != out) & use
    if not test.any() or len(set(y[train])) < 2:
        return None
    model = ExtraTreesClassifier(
        300, min_samples_leaf=3, class_weight="balanced_subsample", random_state=seed, n_jobs=1
    )
    model.fit(INPUTS[name][train], y[train])
    return task, name, np.nonzero(test)[0], model.classes_, model.predict_proba(INPUTS[name][test])


def one_number(name, value):
    """A single measure with its cut-off picked on the other tiles."""
    ok = not_larch & np.isfinite(value)
    area = roc_auc_score(conifer[ok], value[ok])
    value = value if area >= 0.5 else -value
    called = np.zeros(len(value), bool)
    for out in np.unique(tile):
        train = (tile != out) & ok
        cuts = np.quantile(value[train], np.linspace(0.02, 0.98, 97))
        both = [(value > c)[train & conifer].mean() + (value <= c)[train & ~conifer].mean() for c in cuts]
        called[tile == out] = value[tile == out] > cuts[int(np.argmax(both))]
    print(
        f"  {name:32s} AUC {max(area, 1 - area):.3f}  conifers found {called[ok & conifer].mean():.0%}  broadleaf found {(~called[ok & ~conifer]).mean():.0%}"
    )


if __name__ == "__main__":
    print(len(trees), "trees standing in all years, of", len(every), dict(Counter(label)))
    print("One number, conifer or broadleaf:")
    shine, single, ndvi = (
        names.index(k)
        for names, k in ((LIDAR_NAMES, "brightness"), (LIDAR_NAMES, "single returns"), (PHOTO_NAMES, "ndvi50"))
    )
    for y in LIDAR_YEARS:
        one_number(f"LiDAR {y} brightness", lidar[y][:, shine])
        one_number(f"LiDAR {y} single returns", lidar[y][:, single])
    one_number("NDVI 2020", photo[2020][:, ndvi])
    one_number("NDVI May 2026 over summer 2020", photo[2026][:, ndvi] / photo[2020][:, ndvi].clip(0.05))
    votes = {}
    jobs = [
        (task, name, out, seed) for task in TASKS for name in INPUTS for out in np.unique(tile) for seed in range(2)
    ]
    with Pool(4) as pool:
        for r in filter(None, pool.imap_unordered(held_out, jobs, chunksize=4)):
            task, name, rows, classes, p = r
            for c, v in zip(classes, p.T):
                votes.setdefault((task, name), {}).setdefault(c, np.zeros(len(trees)))[rows] += v
    for task, (y, use) in TASKS.items():
        top, n = Counter(y[use]).most_common(1)[0]
        print(f"\n{task}: {use.sum()} trees, always {top} {n / use.sum():.1%}")
        for name in INPUTS:
            v = votes[task, name]
            classes = sorted(v)
            called = np.array(classes)[np.array([v[c] for c in classes])[:, use].argmax(0)]
            found = {c: f"{(called[y[use] == c] == c).mean():.0%}" for c in classes}
            print(f"  {name:16s} right {(called == y[use]).mean():.1%}  found", found)
        if len(classes) > 2:
            print("  field label (rows) v called, everything:", classes)
            print(confusion_matrix(y[use], called, labels=classes))
