"""Cross-date crown identity benchmark on McGlade's public tree pairs.

Source: https://doi.org/10.5281/zenodo.14903035 (CC BY 4.0).
Inputs are *already delineated* tree crowns. Their associated stem lines are
predictions, not surveyed trunk locations. No ground-truth ID enters matching.
"""

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree
from tree_registration import associate


def vertices(path):
    # Reader restricted to this archive's binary Open3D XYZ and XYZ-normal PLY.
    with path.open("rb") as f:
        lines = []
        for _ in range(16):
            line = f.readline(150).strip()
            if line == b"end_header":
                break
            lines.append(line)
        else:
            raise ValueError("Missing PLY header")
        names = [x.split()[-1] for x in lines if x.startswith(b"property double ")]
        if lines[:2] != [b"ply", b"format binary_little_endian 1.0"] or names not in (
            [b"x", b"y", b"z"],
            [b"x", b"y", b"z", b"nx", b"ny", b"nz"],
        ):
            raise ValueError("Expected Open3D XYZ or XYZ-normal")
        count = int(next(x for x in lines if x.startswith(b"element vertex ")).split()[-1])
        xyz = np.fromfile(f, dtype="<f8").reshape(-1, len(names))[:, :3]
        if len(xyz) != count or not len(xyz) or not np.isfinite(xyz).all():
            raise ValueError("Invalid vertex count or value")
        return xyz


def read_trees(folder, epoch):
    rows = []
    for d in sorted(folder.glob("tree_*")):
        cloud = vertices(d / f"03_{epoch}_filtered_{d.name}.ply")
        stem = vertices(d / f"02_{epoch}_{d.name}_stem.ply")
        h = cloud[:, 2].max()
        for method, p in [
            ("apex", cloud[cloud[:, 2].argmax(), :2]),
            ("upper_median", np.median(cloud[cloud[:, 2] >= 0.83 * h, :2], axis=0)),
            ("whole_median", np.median(cloud[:, :2], axis=0)),
            ("modelled_stem", stem[stem[:, 2].argmin(), :2]),
        ]:
            rows.append(dict(key=d.name, method=method, x=p[0], y=p[1], h=h))
    if not rows:
        raise ValueError("No tree pair folders")
    return pd.DataFrame(rows)


def score(first, second):
    # Random order guards against accidental matching by directory index.
    a = first.sample(frac=1, random_state=191).reset_index(drop=True)
    b = second.sample(frac=1, random_state=774).reset_index(drop=True)
    if not a.key.is_unique or not b.key.is_unique or set(a.key) != set(b.key) or len(a) < 2:
        raise ValueError("Expected one crown from each date per reference tree")
    A = a[["x", "y", "h"]].to_numpy()
    B = b[["x", "y", "h"]].to_numpy()
    spacing = cKDTree(A[:, :2]).query(A[:, :2], k=2)[0][:, 1]
    rows = []
    for radius in [1.0, 1.5, 2.0, 3.0]:
        for use_height in [True, False]:
            links = associate(A, B, radius, use_height=use_height)
            pick = {j["stem"]: j for j in links}
            for i, k in enumerate(a.key):
                j = pick.get(i)
                got = b.key.iloc[j["candidate"]] if j else ""
                # Only this scoring step sees the true pairing.
                truth = b[b.key == k].iloc[0]
                err = np.linalg.norm(A[i, :2] - np.array([truth.x, truth.y]))
                rows.append(
                    dict(
                        tree=k,
                        radius=radius,
                        height_gate=use_height,
                        correct=int(got == k),
                        wrong=int(bool(got) and got != k),
                        missed=int(not got),
                        distinct=bool(j and j["distinct"]),
                        nearest_m=spacing[i],
                        true_pair_m=err,
                    )
                )
    return pd.DataFrame(rows)


def run(folder, out):
    a = read_trees(folder, "t1")
    b = read_trees(folder, "t2")
    rows = []
    for name, part in a.groupby("method"):
        rows.append(score(part, b[b.method == name]).assign(method=name))
    table = pd.concat(rows)
    out.mkdir(exist_ok=True, parents=True)
    table.to_csv(out / "pair_details.csv", index=False)
    result = (
        table.groupby(["method", "height_gate", "radius"])
        .agg(
            n=("tree", "size"),
            correct=("correct", "sum"),
            wrong=("wrong", "sum"),
            missed=("missed", "sum"),
            distinct=("distinct", "sum"),
            median_m=("true_pair_m", "median"),
            spacing_m=("nearest_m", "median"),
        )
        .reset_index()
    )
    result.to_csv(out / "pair_scores.csv", index=False)
    print(result[result.radius == 2].round(3).to_string(index=False))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("pairs", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    run(args.pairs, args.out)
