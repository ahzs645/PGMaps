"""Validate the regional grids, owned seed points, and one-to-one position agreement."""

import argparse
import json
from pathlib import Path

import numpy as np
import rasterio
import shapefile
from scipy.spatial import cKDTree
from scipy.sparse.csgraph import maximum_bipartite_matching

from crown_grid import METHODS
from validate_faib import points, REFS
from faib_sources import sha


def match(ref, xy):
    graph = (
        cKDTree(ref)
        .sparse_distance_matrix(cKDTree(xy), 2, output_type="coo_matrix")
        .tocsr()
    )
    # An explicit zero is a coincident detection and is a valid matching edge.
    graph.data.fill(1)
    pairs = maximum_bipartite_matching(graph, perm_type="column")
    n = int((pairs >= 0).sum())
    return dict(ref=len(ref), matches_2m=n, f1=round(2 * n / (len(ref) + len(xy)), 5))


def check(sheet, references=None):
    results = {}
    official = None
    if references is not None and sheet.name in REFS:
        (path,) = references.glob("bc_" + sheet.name + "_*_FAIB.zip")
        if sha(path) != REFS[sheet.name]:
            raise ValueError("Unexpected official reference")
        official = np.array([p for p, height in points(path).items() if height >= 5])
    with shapefile.Reader(str(sheet / "treetops.shp")) as reader:
        ref = np.array(
            [f.shape.points[0] for f in reader.iterShapeRecords() if f.record[0] >= 5]
        )
    for name in METHODS:
        table = np.loadtxt(sheet / (name + ".csv"), skiprows=1, delimiter=",", ndmin=2)
        with rasterio.open(sheet / (name + ".tif")) as ds:
            labels = ds.read(1)
            ids, counts = np.unique(labels[labels > 0], return_counts=True)
            np.testing.assert_array_equal(table[:, 0], ids)
            np.testing.assert_array_equal(table[:, 4], counts)
            owned = table[table[:, 5] == 1]
            r, c = rasterio.transform.rowcol(ds.transform, owned[:, 1], owned[:, 2])
            np.testing.assert_array_equal(labels[r, c], owned[:, 0])
        xy = owned[owned[:, 3] >= 5, 1:3]
        results[name] = dict(
            all_owned=len(owned),
            neighbour_owned=len(table) - len(owned),
            at_least_5m=len(xy),
            local=match(ref, xy),
            provincial=match(official, xy) if official is not None else None,
        )
    return results


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive", type=Path, required=True, nargs="+")
    p.add_argument("--references", type=Path)
    p.add_argument("--output", type=Path, required=True)
    a = p.parse_args()
    checks = {
        path.name: check(path, a.references)
        for archive in a.archive
        for path in sorted(archive.glob("093*"))
        if path.is_dir()
    }
    a.output.write_text(json.dumps(checks, indent=2) + "\n")
