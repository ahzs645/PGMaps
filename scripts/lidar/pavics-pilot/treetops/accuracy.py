"""Association with mapped park trees. Keep the baseline support and controls fixed."""

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter as clock

import numpy as np
import pyarrow.parquet as pq
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import maximum_bipartite_matching
from sklearn.model_selection import GroupKFold

from maps import canopy, load_band, municipal, project, read
from native import detect

OFFSETS = ((0, 0), (20, 0), (-20, 0), (0, 20), (0, -20))


def trees():
    rows = []
    for f in read("trees.geojson")["features"]:
        d = f["properties"]
        year = d["YearPlanted"] or 0
        if d["TreePlantDate"]:
            year = max(
                year,
                datetime.fromtimestamp(d["TreePlantDate"] / 1000, timezone.utc).year,
            )
        if year >= 2024 or d["TreeRemoveDate"]:
            continue
        name = (str(d["GenusName"] or "") + " " + str(d["SpeciesName"] or "")).strip()
        rows.append((*project.transform(*f["geometry"]["coordinates"][:2]), name))
    x, y, names = map(np.asarray, zip(*rows))
    return x, y, names


def positions(x, y, grid, city, base):
    p = []
    for dx, dy in OFFSETS:
        u = x + dx - grid.c
        v = grid.f - y - dy
        row, col = np.floor(v).astype(int), np.floor(u).astype(int)
        h, w = city.shape
        ok = (row >= 6) & (row < h - 6) & (col >= 6) & (col < w - 6)
        row, col = row.clip(6, h - 7), col.clip(6, w - 7)
        ok &= city[row, col] & (base[row, col] != 2)
        p.append((u, v, row, col, ok))
    return p


def edges(pos, city, mask):
    u, v, y, x, support = pos
    dy, dx = np.mgrid[-5:6, -5:6]
    yy = y[:, None] + dy.ravel()
    xx = x[:, None] + dx.ravel()
    squared = (xx + 0.5 - u[:, None]) ** 2 + (yy + 0.5 - v[:, None]) ** 2
    i, j = np.nonzero(
        support[:, None] & city[yy, xx] & (mask[yy, xx] == 1) & (squared <= 25)
    )
    return i, yy[i, j] * city.shape[1] + xx[i, j], squared[i, j]


def pairs(graph, eligible, radius):
    # Maximum-cardinality one-to-one matching. Nearest edges first where possible.
    i, ids, d2 = graph
    take = np.flatnonzero(eligible[i] & (d2 <= radius**2))
    if not len(take):
        return np.array([], int), np.array([], int)
    pick = take[np.lexsort((ids[take], d2[take], i[take]))]
    unique, cols = np.unique(ids[pick], return_inverse=True)
    starts = np.r_[0, np.cumsum(np.bincount(i[pick], minlength=len(eligible)))]
    matrix = csr_matrix(
        (np.ones(len(cols), dtype="u1"), cols, starts),
        shape=(len(eligible), len(unique)),
    )
    match = maximum_bipartite_matching(matrix, perm_type="column")
    rows = np.flatnonzero(match >= 0)
    return rows, unique[match[rows]]


def metrics(graphs, locations, which, radius=2.5):
    take = which & locations[0][-1]
    matches = len(pairs(graphs[0], take, radius)[0])
    hits = controls = n = 0
    for loc, g in zip(locations[1:], graphs[1:]):
        ok = take & loc[-1]
        n += int(ok.sum())
        hits += len(pairs(graphs[0], ok, radius)[0])
        controls += len(pairs(g, ok, radius)[0])
    return dict(
        eligible=int(take.sum()),
        matched=matches,
        paired=n,
        hits=hits,
        controls=controls,
        excess_pp=round(100 * (hits - controls) / n, 4),
    )


def blocks(x, y):
    return (x // 1000).astype(int) * 10000 + (y // 1000).astype(int)


def calibrate(graphs, loc, x, y):
    results = []
    base = "fixed5"
    options = list(graphs)
    groups = blocks(x, y)
    for train, test in GroupKFold(5).split(x, groups=groups):
        train_mask = np.zeros(len(x), bool)
        train_mask[train] = True
        scores = {
            key: metrics(graphs[key], loc, train_mask)["excess_pp"] for key in options
        }
        best = max(scores, key=scores.get)
        results.append(
            dict(
                choice=best,
                train_blocks=len(set(groups[train])),
                test_blocks=len(set(groups[test])),
                fixed=metrics(graphs[base], loc, ~train_mask),
                selected=metrics(graphs[best], loc, ~train_mask),
            )
        )
    return results


def crown_check(labels, locations, inside_ids):
    def counts(pos, take):
        _, _, y, x, _ = pos
        ids = labels[y[take], x[take]]
        ids = ids[inside_ids[ids]]
        return int(ids.size), int(np.unique(ids).size)

    a = locations[0]
    total, unique = counts(a, a[-1])
    n = h = c = 0
    for other in locations[1:]:
        use = a[-1] & other[-1]
        n += int(use.sum())
        h += counts(a, use)[1]
        c += counts(other, use)[1]
    return dict(
        covered=total, distinct=unique, pairs=n, distinct_hits=h, distinct_controls=c
    )


def evaluate(root):
    started = clock()
    c, grid = canopy(root)
    city = municipal(root, grid, c.shape)

    def band(file):
        return load_band(file, grid, c.shape)

    base = band(root / "city/treetops.tif")
    variable = band("adaptive.tif")
    exclude = band("exclusions.tif")
    labels = band("labels.tif")
    points = pq.read_table(
        "crowns.parquet", columns=["crown_id", "area_m2"], use_threads=False
    )
    areas = np.zeros(int(labels.max()) + 1, "i4")
    areas[points["crown_id"].to_numpy()] = points["area_m2"].to_numpy()
    x, y, names = trees()
    loc = positions(x, y, grid, city, base)
    stats = {"load_s": clock() - started}
    trials = {}
    graphs = {}
    valid = loc[0][-1]

    def measure(name, mask):
        t = clock()
        ids = city & (mask == 1)
        infra = np.bincount(exclude[ids], minlength=4)
        graphs[name] = [edges(p, city, mask) for p in loc]
        trial = dict(
            n=int(ids.sum()),
            overlaps=infra.tolist(),
            supported=int(np.count_nonzero(city & (mask != 2))),
            m2_5=metrics(graphs[name], loc, valid),
            m5=metrics(graphs[name], loc, valid, 5),
            check_s=clock() - t,
        )
        print(name, trial, flush=True)
        trials[name] = trial

    measure("fixed5", base)
    measure("variable5", variable)

    def masked(m):
        return np.where((m == 1) & (exclude != 0), np.uint8(0), m)

    measure("fixed5_mask", masked(base))
    seeds = masked(variable)
    measure("variable5_mask", seeds)
    t = clock()
    pruned = seeds.copy()
    yy, xx = np.where((pruned == 1) & city)
    ids = labels[yy, xx]
    assert (ids != 0).all() and (areas[ids] > 0).all()
    small = areas[ids] < 4
    pruned[yy[small], xx[small]] = 0
    stats["prune_s"] = clock() - t
    measure("variable5_mask_area4", pruned)
    stats["crowns"] = crown_check(labels, loc, areas > 0)
    # Precompute choices, select by the training difference to matched controls.
    for adaptive in (False, True):
        prefix = "variable" if adaptive else "fixed"
        t = clock()
        three = detect(c, 3.0, adaptive)
        stats[prefix + "_3m_s"] = clock() - t
        assert np.array_equal(
            (three == 1) & (c >= 5), (variable if adaptive else base) == 1
        )
        measure(prefix + "3", three)
        measure(prefix + "3_mask", masked(three))
        for cut in (4, 7):
            chosen = three.copy()
            chosen[(three == 1) & (c < cut)] = 0
            measure(prefix + str(cut) + "_mask", masked(chosen))
    t = clock()
    stats["folds"] = calibrate(graphs, loc, x, y)
    stats["calibration_s"] = clock() - t
    stats["trials"] = trials
    tree, cells = pairs(graphs["variable5_mask"][0], valid, 2.5)
    np.savez(
        "paired.npz",
        cells=cells,
        trees=tree,
        names=names[tree],
        groups=blocks(x, y)[tree],
        area=areas[labels.ravel()[cells]],
    )
    stats["total_s"] = clock() - started
    Path("accuracy.json").write_text(json.dumps(stats, indent=2))


if __name__ == "__main__":
    evaluate(Path(sys.argv[1]))
