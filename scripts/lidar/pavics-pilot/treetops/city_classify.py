"""Spatially test expanded tree labels, then score every selected PG peak on CPU."""

import argparse
import gzip
import json
import struct
from hashlib import sha256
from pathlib import Path
from time import perf_counter

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from scipy.spatial import cKDTree
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import accuracy_score, balanced_accuracy_score, confusion_matrix
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import LinearSVC

# Pin the inventory and the meaning of every byte in this atlas revision.
ATLAS = "1cc7074b9e2649f149c01eee0750e47bc197b558ab3b03803ba071644099e3a5"
CONIFER = {"Abies", "Larix", "Picea", "Pinus", "Pseudotsuga"}
LABELS = {
    "Acer freemanii": "Freeman maple",
    "Acer negundo": "Manitoba maple",
    "Acer platanoides": "Norway maple",
    "Acer rubrum": "Red maple",
    "Acer saccharinum": "Silver maple",
    "Acer saccharum": "Sugar maple",
    "Betula papyrifera": "Paper birch",
    "Fraxinus nigra": "Black ash",
    "Fraxinus pennsylvanica": "Green ash",
    "Malus spp": "Crabapple (genus)",
    "Picea glauca": "White spruce",
    "Picea pungens": "Colorado blue spruce",
    "Pinus sylvestris": "Scots pine",
    "Populus nigra": "Black poplar",
    "Populus tremula 'Erecta'": "Swedish columnar aspen",
    "Populus trichnocarpa": "Black cottonwood",
    "Prunus padus": "Mayday tree",
    "Prunus virginiana": "Chokecherry",
    "Pseudotsuga menziesii": "Douglas-fir",
    "Quercus macrocarpa": "Bur oak",
    "Sorbus aucuparia": "European mountain ash",
    "Tilia americana": "American linden",
    "Tilia cordata": "Littleleaf linden",
    "Ulmus americana": "American elm",
}
OTHER = "Other"
MODELS = {"canopy": 18, "profile": 34, "season": 35}
# Per-peak flags. A score is the model's support among its available classes.
HELD, NO_SEASON, FAR, NOVEL, DISAGREE, EXTREME = 1, 2, 4, 8, 16, 32


def reference(path, paired, peaks):
    raw = path.read_bytes()
    assert sha256(raw).hexdigest() == ATLAS
    with gzip.open(path) as f:
        meta = json.loads(f.read(int.from_bytes(f.read(4), "little")))
        for key in ("flat", "ids"):
            a = np.frombuffer(f.read(4 * meta["n"]), "<u4")
            assert np.array_equal(np.cumsum(a), peaks[key])
    links = {p[2]: p for p in meta["park"] if p[2] >= 0}
    rows = np.searchsorted(peaks["flat"], paired["cells"])
    assert len(set(rows)) == len(links) == len(rows) == 3301
    assert np.array_equal(peaks["flat"][rows], paired["cells"])
    assert [links[i][5] for i in rows] == paired["names"].tolist()
    keep = []
    for j, i in enumerate(rows):
        common, latin = links[i][4:6]
        if not latin or not common:
            continue
        if (latin, common) in {
            ("Fraxinus pennsylvanica", "Flowering Crabapple"),
            ("Picea glauca", "Hybrid Spruce"),
            ("Aesculus hippocastanu", "Hybrid Maple"),
        }:
            continue
        keep.append(j)
    names = paired["names"][keep].copy()
    names[names == "Malus"] = "Malus spp"
    groups = paired["groups"][keep]
    labels = [
        k
        for k in LABELS
        if (names == k).sum() >= 15 and len(set(groups[names == k])) >= 3
    ]
    labels.append(OTHER)
    group = np.array([t.split()[0] in CONIFER for t in names], dtype=int)
    species = np.array(
        [labels.index(t) if t in labels else len(labels) - 1 for t in names]
    )
    return rows[keep], groups, labels, species, group


def forest(y, x):
    return ExtraTreesClassifier(
        n_estimators=160, min_samples_leaf=4, n_jobs=4, random_state=2024
    ).fit(x, y)


def independent(y, x):
    return make_pipeline(
        StandardScaler(),
        LinearSVC(C=0.1, dual="auto", random_state=2024, max_iter=5000),
    ).fit(x, y)


def calc(y, pred):
    return {
        "n": len(y),
        "correct": int((y == pred).sum()),
        "accuracy": float(accuracy_score(y, pred)),
        "balanced": float(balanced_accuracy_score(y, pred)),
    }


def percent(p):
    return np.rint(p * 100).clip(0, 100).astype("u1")


def scores(y, x, folds):
    # Predictions from a model that has not seen any label from the test block.
    p = np.zeros((len(y), y.max() + 1))
    for train, test in folds:
        clf = forest(y[train], x[train])
        p[np.ix_(test, clf.classes_)] = clf.predict_proba(x[test])
    assert np.allclose(p.sum(axis=1), 1)
    return p


def evaluate(x, groups, targets, labels, rows):
    folds = list(GroupKFold(5).split(x, groups=groups))
    fold_id = np.full(len(x), -1)
    linear = np.empty(len(x), int)
    for fold, (train, test) in enumerate(folds):
        assert set(groups[train]).isdisjoint(groups[test])
        fold_id[test] = fold
        linear[test] = independent(targets[0][train], x[train, :34]).predict(
            x[test, :34]
        )
    assert np.all(fold_id >= 0)
    report = {
        "blocks": len(set(groups)),
        "n": len(x),
        "folds": 5,
        "comparison": {},
        "linear": calc(targets[0], linear),
    }
    oof = [{}, {}]
    for key, width in MODELS.items():
        report["comparison"][key] = []
        for j, y in enumerate(targets):
            z = scores(y, x[:, :width], folds)
            if key == "season":
                missing = ~np.isfinite(x[:, 34])
                z[missing] = oof[j]["profile"][missing]
            oof[j][key] = z
            report["comparison"][key].append(calc(y, z.argmax(1)))
        print(key, report["comparison"][key], flush=True)
    result = []
    for j, y in enumerate(targets):
        # Equal weight to pooled accuracy and average per-class recall.
        def rank(key, target=j):
            v = report["comparison"][key][target]
            return v["accuracy"] + v["balanced"]

        key = max(MODELS, key=rank)
        p = oof[j][key]
        pred = p.argmax(1)
        report[["species", "group"][j]] = {
            "model": key,
            "confusion": confusion_matrix(y, pred).tolist(),
        }
        result.append(p)
    y = targets[0]
    pred = result[0].argmax(1)
    best = percent(result[0].max(1))
    report["reliability"] = []
    for lo, hi in [(0, 20), (20, 40), (40, 60), (60, 80), (80, 101)]:
        m = (best >= lo) & (best < hi)
        report["reliability"].append([lo, int(m.sum()), int((m & (pred == y)).sum())])
    table = {
        "peak_row": rows,
        "block": groups,
        "fold": fold_id,
        "reference": y,
        "prediction": pred,
        "score": best,
        "linear": linear,
        "group_reference": targets[1],
        "conifer_score": percent(result[1][:, 1]),
    }
    pq.write_table(pa.table(table), "validation.parquet")
    np.savez(
        "validation.npz", species=result[0], group=result[1], linear=linear, rows=rows
    )
    return report


def fit_predict(x, rows, y, key, output, group=False):
    w = MODELS[key]
    clf = forest(y, x[rows, :w])
    fallback = forest(y, x[rows, :34]) if w == 35 and np.isnan(x[:, 34]).any() else None
    for first in range(0, len(x), 80000):
        sl = slice(first, first + 80000)
        p = clf.predict_proba(x[sl, :w])
        if fallback is not None:
            mask = ~np.isfinite(x[sl, 34])
            if mask.any():
                p[mask] = fallback.predict_proba(x[sl, :34][mask])
        if group:
            output[2, sl] = percent(p[:, 1])
        else:
            output[0, sl] = p.argmax(1)
            output[1, sl] = percent(p.max(1))
        if first % 800000 == 0:
            print("group" if group else "species", first, flush=True)


def apply(x, rows, targets, report, peaks, labels):
    start = perf_counter()
    n = len(x)
    data = np.zeros((4, n), "u1")
    chosen = [report[k]["model"] for k in ("species", "group")]
    for j, key in enumerate(chosen):
        fit_predict(x, rows, targets[j], key, data, j == 1)
    # Do not show training-set predictions for the labelled cohort.
    v = np.load("validation.npz")
    assert np.array_equal(v["rows"], rows)
    data[0, rows] = v["species"].argmax(1)
    data[1, rows] = percent(v["species"].max(1))
    data[2, rows] = percent(v["group"][:, 1])
    flags = data[3]
    flags[rows] |= HELD
    flags[~np.isfinite(x[:, 34])] |= NO_SEASON
    flags[x[:, 0] > 60] |= EXTREME
    linear = independent(targets[0], x[rows, :34])
    # These diagnostics do not enter either classifier. Flag distance from
    # sampled sites and unusual multivariate canopy geometry separately.
    xy = np.column_stack(np.unravel_index(peaks["flat"], (27954, 21781)))
    spatial = cKDTree(xy[rows])
    select = [0, 1, 6, 7, 12, 14, 18, 23, 28, 30]
    scaler = StandardScaler().fit(x[rows][:, select])
    ref = scaler.transform(x[rows][:, select])
    support = cKDTree(ref)
    radius = float(np.percentile(support.query(ref, k=[6])[0], 99))
    for a in range(0, n, 100000):
        sl = slice(a, a + 100000)
        out = flags[sl]
        test = scaler.transform(x[sl][:, select])
        out[support.query(test, k=[5], workers=4)[0][:, 0] > radius] |= NOVEL
        out[spatial.query(xy[sl], workers=4)[0] > 1000] |= FAR
        out[linear.predict(x[sl, :34]) != data[0, sl]] |= DISAGREE
    # Recalculate the independent-model flag with out-of-block decisions.
    flags[rows] &= np.uint8(255 - DISAGREE)
    flags[rows[v["linear"] != data[0, rows]]] |= DISAGREE
    counts = np.bincount(data[0], minlength=len(labels))
    names = [
        {
            "latin": k,
            "name": LABELS.get(k, "Other inventory types"),
            "conifer": k.split()[0] in CONIFER if k != OTHER else None,
        }
        for k in labels
    ]
    header = {
        "version": 1,
        "n": n,
        "sha256": report["sha256"],
        "classes": names,
        "models": chosen,
    }
    assert int(counts.sum()) == n and data[1:3].max() <= 100
    wire = json.dumps(header, separators=(",", ":")).encode()
    with (
        open("pg-species.bin.gz", "wb") as raw,
        gzip.GzipFile(
            fileobj=raw, filename="", mode="wb", mtime=0, compresslevel=4
        ) as f,
    ):
        f.write(struct.pack("<I", len(wire)))
        f.write(wire)
        f.write(data.tobytes())
    with gzip.open("pg-species.bin.gz") as f:
        assert json.loads(f.read(int.from_bytes(f.read(4), "little"))) == header
        assert np.array_equal(np.frombuffer(f.read(), "u1"), data.ravel())
    table = pa.table(
        {
            "crown_id": peaks["ids"],
            "apex_cell": peaks["flat"],
            "class_index": data[0],
            "score": data[1],
            "conifer_score": data[2],
            "flags": flags,
        }
    )
    pq.write_table(table, "predictions.parquet", compression="zstd")
    assert pq.read_table("predictions.parquet", use_threads=False).equals(table)
    report.update(header)
    report.update(
        counts=counts.tolist(),
        flags={
            str(bit): int(((flags & bit) != 0).sum()) for bit in [1, 2, 4, 8, 16, 32]
        },
        radius=radius,
        histogram=np.bincount(data[1], minlength=101).tolist(),
        inference_s=perf_counter() - start,
        output_sha256=sha256(Path("pg-species.bin.gz").read_bytes()).hexdigest(),
    )
    print(
        "output",
        n,
        report["flags"],
        report["inference_s"],
        report["output_sha256"],
        flush=True,
    )
    Path("city-report.json").write_text(json.dumps(report, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["validate", "predict"])
    parser.add_argument("atlas", type=Path)
    parser.add_argument("paired", type=Path)
    args = parser.parse_args()
    start = perf_counter()
    peaks = dict(np.load("peaks.npz"))
    rows, groups, labels, y, g = reference(args.atlas, np.load(args.paired), peaks)
    x = np.column_stack((np.load("shape.npy", mmap_mode="r"), np.load("season.npy")))
    assert x.shape == (4_872_648, 35) and np.isfinite(x[:, :34]).all()
    print(
        "labels",
        len(rows),
        len(set(groups)),
        len(labels),
        np.bincount(y).tolist(),
        flush=True,
    )
    fingerprint = sha256(
        Path(__file__).read_bytes()
        + x[rows].tobytes()
        + rows.tobytes()
        + y.tobytes()
        + groups.tobytes()
    ).hexdigest()
    if args.stage == "validate":
        report = evaluate(x[rows], groups, [y, g], labels, rows)
        report.update(
            inputs=json.loads(Path("inputs.json").read_text()),
            fingerprint=fingerprint,
            labels=labels,
            validation_s=perf_counter() - start,
        )
        report["sha256"] = sha256(
            peaks["flat"].astype("<u4").tobytes() + peaks["ids"].astype("<u4").tobytes()
        ).hexdigest()
        assert report["sha256"] == report["inputs"]["sha256"]
        Path("validation.json").write_text(json.dumps(report, indent=2))
        print(
            "selected",
            report["species"]["model"],
            report["group"]["model"],
            report["reliability"],
            report["validation_s"],
        )
    else:
        report = json.loads(Path("validation.json").read_text())
        assert fingerprint == report["fingerprint"] and labels == report["labels"]
        apply(x, rows, [y, g], report, peaks, labels)


if __name__ == "__main__":
    main()
