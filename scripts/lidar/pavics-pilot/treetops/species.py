"""Out-of-block classification of matched municipal trees. No coordinates in predictors."""

import json
import sys
from pathlib import Path
from time import perf_counter as clock

import numpy as np
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import accuracy_score, balanced_accuracy_score, confusion_matrix
from sklearn.model_selection import GroupKFold

from maps import canopy

TARGETS = [
    "Fraxinus pennsylvanica",
    "Ulmus americana",
    "Picea pungens",
    "Picea glauca",
    "Betula papyrifera",
]


def features(c, idx, area):
    y, x = np.unravel_index(idx, c.shape)
    z = c[y, x]
    columns = [z, 2 * np.sqrt(area / np.pi)]
    for r in [1, 2, 4, 6]:
        dy, dx = np.mgrid[-r : r + 1, -r : r + 1]
        keep = dx**2 + dy**2 <= r * r
        vals = c[y[:, None] + dy[keep], x[:, None] + dx[keep]]
        columns.extend(
            (
                np.nanmean(vals, axis=1),
                np.nanstd(vals, axis=1),
                np.mean(vals > 0.75 * z[:, None], axis=1),
                np.mean(np.isfinite(vals), axis=1),
            )
        )
    return np.column_stack(columns)


def compare(root):
    t = clock()
    c, _ = canopy(root)
    p = np.load("paired.npz", allow_pickle=False)
    ok = np.isin(p["names"], TARGETS)
    names = p["names"][ok]
    blocks = p["groups"][ok]
    assert set(names) == set(TARGETS)
    results = dict(
        rows=len(names),
        paired=len(ok),
        blocks=len(np.unique(blocks)),
        classes=TARGETS,
        counts=[int((names == s).sum()) for s in TARGETS],
        load_s=clock() - t,
    )
    t = clock()
    X = features(c, p["cells"][ok], p["area"][ok])
    results["feature_s"] = clock() - t
    assert np.isfinite(X).all()
    folds = list(GroupKFold(5).split(X, names, groups=blocks))
    for key, n in [
        ("majority", 0),
        ("height", 1),
        ("height_width", 2),
        ("canopy", X.shape[1]),
    ]:
        t = clock()
        pred = np.empty_like(names)
        for train, test in folds:
            assert set(blocks[train]).isdisjoint(blocks[test])
            if n == 0:
                values, counts = np.unique(names[train], return_counts=True)
                pred[test] = values[np.argmax(counts)]
            else:
                clf = ExtraTreesClassifier(
                    n_estimators=160, min_samples_leaf=6, random_state=2024, n_jobs=1
                )
                clf.fit(X[train, :n], names[train])
                pred[test] = clf.predict(X[test, :n])
        results[key] = dict(
            seconds=clock() - t,
            accuracy=accuracy_score(names, pred),
            balanced_accuracy=balanced_accuracy_score(names, pred),
            confusion=confusion_matrix(names, pred, labels=TARGETS).tolist(),
        )
    Path("species.json").write_text(json.dumps(results, indent=2))
    print(results)


if __name__ == "__main__":
    compare(Path(sys.argv[1]))
