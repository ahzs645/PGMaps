"""Remote test of the spatial matching policy and the exported city rasters."""

import sys
import time
from pathlib import Path

import numpy as np

from accuracy import pairs
from maps import canopy, load_band, municipal, read
from native import detect
from parity import cases


def one_to_one():
    # Tree 0 has two options. Tree 1 has only the shared peak.
    graph = (
        np.array([0, 0, 1, 2]),
        np.array([8, 9, 8, 10]),
        np.array([1.0, 4.0, 1.0, 9.0]),
    )
    rows, cols = pairs(graph, np.ones(3, bool), 2.5)
    assert rows.tolist() == [0, 1] and cols.tolist() == [9, 8]
    assert len(pairs(graph, np.ones(3, bool), 1)[0]) == 1
    assert len(pairs(graph, np.array([False, True, True]), 3)[0]) == 2
    assert not len(pairs(graph, np.zeros(3, bool), 3)[0])


def city_check(root):
    grid_data, grid = canopy(root)
    city = municipal(root, grid, grid_data.shape)

    def load(p):
        return load_band(p, grid, grid_data.shape)

    excluded = load("exclusions.tif")
    scores = read("accuracy.json")["trials"]
    for cut, adaptive, name, trial in [
        (5, False, root / "city/treetops.tif", "fixed5"),
        (5, True, Path("adaptive.tif"), "variable5"),
        (3, True, Path("selected/treetops.tif"), "variable3_mask"),
    ]:
        t = time.perf_counter()
        m = detect(grid_data, cut, adaptive)
        seconds = time.perf_counter() - t
        if cut == 3:
            m[(m == 1) & (excluded != 0)] = 0
        assert np.array_equal(m, load(name)), name
        assert np.count_nonzero((m == 1) & city) == scores[trial]["n"]
        print(name, round(seconds, 4), "full grid matched", flush=True)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Enable Python assertions")
    one_to_one()
    cases()
    if len(sys.argv) > 1:
        city_check(Path(sys.argv[1]))
