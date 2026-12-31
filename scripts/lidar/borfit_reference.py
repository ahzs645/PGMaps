"""Prepare all BC point-labelled plots of BorFIT (PANGAEA.980505).

Only the ground flag is used for height normalization. Save reference IDs
separately so they cannot be supplied to the inventory by accident.
"""

import argparse
import csv
import hashlib
from pathlib import Path
from urllib.request import urlopen

import laspy
import numpy as np
from scipy import ndimage as ndi


def prepare(points):
    xyz = points.xyz
    ids = np.asarray(points["Tree"])
    if (
        not np.isfinite(xyz).all()
        or not np.isfinite(ids).all()
        or np.any(ids != np.floor(ids))
    ):
        raise ValueError("Invalid BorFIT coordinates or tree labels")
    ground = ids == 2
    if not np.any(ground):
        raise ValueError("No BorFIT ground returns")
    # Keep all points, including the wider, rotated plots. Anchor at the
    # plot centre, with a small margin so maxima are inside the half-open grid.
    centre = (xyz[:, :2].max(axis=0) + xyz[:, :2].min(axis=0)) / 2
    side = int(np.ceil(np.ptp(xyz[:, :2], axis=0).max())) + 1
    xyz[:, :2] += side / 2 - centre
    # Class values 7 and 18 can represent actual trees in this product.
    # Do not apply standard LAS noise filters or a capped Classification ID.
    cells = np.full((side * 2, side * 2), np.inf)
    xy = xyz[:, :2] * 2
    ij = np.floor(xy[ground]).astype(int)
    np.minimum.at(cells, tuple(ij.T), xyz[ground, 2])
    fill = ndi.distance_transform_edt(
        ~np.isfinite(cells), return_distances=False, return_indices=True
    )
    dtm = ndi.gaussian_filter(cells[tuple(fill)], 1)
    xyz[:, 2] -= ndi.map_coordinates(dtm, xy.T - 0.5, order=1, mode="nearest")
    return xyz, side, np.where(ids >= 3, ids.astype("i4"), -1), int(ground.sum())


def get_files(directory, manifest):
    directory.mkdir(exist_ok=True, parents=True)
    with manifest.open(newline="") as f:
        rows = list(csv.DictReader(f))
    for row in rows:
        file = row["file"]
        if Path(file).name != file or not file.endswith(".laz"):
            raise ValueError("Invalid reference filename")
        src = directory / file
        if not src.is_file():
            with urlopen(
                "https://download.pangaea.de/dataset/980505/files/" + file, timeout=120
            ) as stream:
                raw = stream.read()
            if hashlib.sha256(raw).hexdigest() != row["sha256"]:
                raise ValueError("Reference download checksum failed")
            with src.open("xb") as stream:
                stream.write(raw)
        if hashlib.sha256(src.read_bytes()).hexdigest() != row["sha256"]:
            raise ValueError("Reference checksum failed")
        p, side, y, n = prepare(laspy.read(src))
        k = row["site"] + "_" + row["plot"]
        np.savez_compressed(directory / (k + ".npz"), xyz=p, L=side)
        np.savez_compressed(directory / (k + "-truth.npz"), tree=y)
        print(k, len(y), side, n, np.unique(y[y > 0]).size, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument(
        "--manifest", type=Path, default=Path(__file__).with_name("borfit.csv")
    )
    args = parser.parse_args()
    get_files(args.directory, args.manifest)
