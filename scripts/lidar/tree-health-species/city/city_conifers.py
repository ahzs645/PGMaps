"""Conifer or broadleaf for every crown city_crowns.py found, and how often that is right.

    python city_conifers.py score     # held-out accuracy only
    python city_conifers.py map       # writes citywide/map/

Learns from two sets, each counted equally: the City's tree inventory, and forest crowns judged by eye from photos
(make_map_check_sheets.py: mapcheck/key.json and labels.txt; and forest_labels.csv with tile,x,y,label if there is one).
Without the forest crowns, forest accuracy drops by about 2 points. Brightness is taken relative to the tile's bare ground:
relative to its typical tree, as in species_features.py, it misleads in tiles that are all conifer.

Every score comes from a classifier that saw nothing from the crown's own tile.
"""

import csv
import json
import sys
from collections import Counter
from multiprocessing import Pool

import numpy as np
import rasterio
from rasterio.transform import from_origin
from scipy.spatial import cKDTree
from sklearn.ensemble import ExtraTreesClassifier

from city_crowns import COLUMNS, OUT, every
from common import WORK, bounds
from labels import CONIFERS, group, old_enough

FIRST = COLUMNS.index("height")
BRIGHT, LOWEST_TENTH = COLUMNS.index("brightness"), COLUMNS.index("z10")
SURE = 0.7
CELL = 10  # metres


def load(tile):
    """Rows, measures and which rows are trees; seam crowns belong to the tile whose east or north edge they cross."""
    z = np.load(OUT / f"{tile}.npz")
    rows, seam = z["rows"], OUT / f"seam_{tile}.npz"
    if seam.exists():
        extra = np.load(seam)["rows"]
        if len(extra) > 1:  # a crown over a corner can come from both edges
            twins = cKDTree(extra[:, :2]).query_pairs(1)
            extra = np.delete(extra, [b for _, b in twins], 0)
        rows = np.concatenate([rows, extra])
    x = np.c_[rows[:, 2:4], rows[:, FIRST:]].astype(np.float32)
    x[:, BRIGHT - FIRST + 2] /= float(z["ground"])
    # power lines and poles are part unclassified points (30-50%; trees under 5%); roofs and wires are flat
    tree = np.isfinite(x).all(1) & (rows[:, 4] < 0.15) & (rows[:, LOWEST_TENTH] < 0.85)
    return rows, x, tree


def inventory_rows(job):
    """Inventory trees standing on a crown of this tile."""
    tile, wanted = job
    rows, x, tree = load(tile)
    rows, x = rows[tree], x[tree]
    if not len(rows):
        return []
    radius, best = np.sqrt(rows[:, 3] / np.pi), {}
    near = cKDTree(rows[:, :2]).query_ball_point([w[:2] for w in wanted], 8)
    for (u, v, kind), c in zip(wanted, near):
        if c:
            d = np.hypot(rows[c, 0] - u, rows[c, 1] - v)
            k = int((d - radius[c]).argmin())
            if d[k] - radius[c[k]] <= 1.5 and (c[k] not in best or d[k] < best[c[k]][0]):
                best[c[k]] = d[k], kind
    return [(tile, x[c], kind) for c, (_, kind) in best.items()]


def forest_rows(job):
    tile, wanted = job
    rows, x, _ = load(tile)
    d, k = cKDTree(rows[:, :2]).query([w[:2] for w in wanted])
    return [(tile, x[i], w[2], w[3]) for e, i, w in zip(d, k, wanted) if e < 1.5 and np.isfinite(x[i]).all()]


def by_tile(rows):
    out = {}
    for tile, *r in rows:
        out.setdefault(tile, []).append(r)
    return list(out.items())


def references():
    done = [t for t in every if (OUT / f"{t}.npz").exists()]
    boxes = {t: bounds(t) for t in done}
    trees = []
    for t in json.load(open(WORK / "trees.json")):
        kind = group(t["attributes"])
        if kind and old_enough(t["attributes"]):
            x, y = t["geometry"]["x"], t["geometry"]["y"]
            trees += [(k, x, y, kind) for k, b in boxes.items() if b[0] <= x < b[2] and b[1] <= y < b[3]]
    forest = []
    if (WORK / "mapcheck/labels.txt").exists():
        key, said = json.load(open(WORK / "mapcheck/key.json")), (WORK / "mapcheck/labels.txt").read_text().split()
        assert len(key) == len(said), "one letter per crown"
        forest += [(k["t"], k["x"], k["y"], s, k["tile"]) for k, s in zip(key, said)]
    if (WORK / "forest_labels.csv").exists():
        for r in csv.DictReader(open(WORK / "forest_labels.csv")):
            forest.append((r["tile"], float(r["x"]), float(r["y"]), r["label"], 0))  # not drawn at random: weight 0
    with Pool(3) as pool:
        a = [r for rows in pool.map(inventory_rows, by_tile(trees)) for r in rows]
        b = [r for rows in pool.map(forest_rows, by_tile([f for f in forest if f[0] in boxes])) for r in rows]
    a = [r for r in a if r[2] != "larch"]
    b = [r for r in b if r[2] in "CB"]
    print("inventory", len(a), dict(Counter(r[2] for r in a)), "\nforest", len(b), dict(Counter(r[2] for r in b)))
    x = np.array([r[1] for r in a + b])
    conifer = np.array([r[2] in CONIFERS for r in a] + [r[2] == "C" for r in b])
    tile = np.array([r[0] for r in a + b])
    return x, conifer, tile, np.arange(len(x)) >= len(a), np.array([0] * len(a) + [r[3] for r in b], float)


def fit(x, conifer, forest, trees=200, seed=0, jobs=1):
    weight = np.zeros(len(x))
    for part in (forest, ~forest):
        for kind in (conifer, ~conifer):
            weight[part & kind] = 1 / max((part & kind).sum(), 1)
    weight *= len(x) / weight.sum()
    model = ExtraTreesClassifier(trees, min_samples_leaf=3, random_state=seed, n_jobs=jobs)
    return model.fit(x, conifer, sample_weight=weight)


def held_out(tile):
    test = data[2] == tile
    return tile, fit(data[0][~test], data[1][~test], data[3][~test]).predict_proba(data[0][test])[:, 1]


def right(name, p, conifer, weight=None):
    hit, sure = (p > 0.5) == conifer, np.maximum(p, 1 - p) >= SURE
    line = f"{name}: {len(p)} crowns, right {hit.mean():.1%}, conifers {hit[conifer].mean():.1%} of {conifer.sum()}"
    line += f", broadleaves {hit[~conifer].mean():.1%} of {(~conifer).sum()}"
    line += f"; at {SURE:.0%} confidence {sure.mean():.0%} of crowns, {hit[sure].mean():.1%} right"
    print(line + (f"; weighted by crowns per tile {np.average(hit, weights=weight):.1%}" if weight is not None else ""))


def predict(tile):
    rows, x, tree = load(tile)
    rows, x = rows[tree], x[tree]
    if not len(rows):
        return tile, 0, 0, 0, 0, 0
    # crowns in tiles that gave examples are scored without them, as in the test
    model = fit(*(d[data[2] != tile] for d in (data[0], data[1], data[3]))) if tile in data[2] else whole
    p = model.predict_proba(x)[:, 1]
    np.savez_compressed(OUT / "map" / f"{tile}.npz", x=rows[:, 0], y=rows[:, 1], h=rows[:, 2], area=rows[:, 3], p=p)
    sure = np.maximum(p, 1 - p) >= SURE
    c = p > 0.5
    return tile, len(p), int((sure & c).sum()), int((sure & ~c).sum()), rows[c, 3].sum(), rows[~c, 3].sum()


if __name__ == "__main__":
    data = references()
    x, conifer, tile, forest, weight = data
    with Pool(4) as pool:  # forks here, so workers see `data`
        p = np.zeros(len(x))
        for t, v in pool.imap_unordered(held_out, np.unique(tile), chunksize=4):
            p[tile == t] = v
    drawn = weight > 0
    right("City inventory", p[~forest], conifer[~forest])
    if forest.any():
        right("Forest, random crowns", p[drawn], conifer[drawn], weight[drawn])
        right("Forest, all judged", p[forest], conifer[forest])
    if sys.argv[1:] != ["map"]:
        raise SystemExit
    (OUT / "map").mkdir(exist_ok=True)
    whole = fit(x, conifer, forest)
    done = [t for t in every if (OUT / f"{t}.npz").exists()]
    with Pool(4) as pool:
        table = []
        for r in pool.imap_unordered(predict, done):
            table.append(r)
            if len(table) % 100 == 0:
                print(len(table), "tiles", flush=True)
    with open(OUT / "map/tiles.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow("tile crowns conifer_sure broadleaf_sure conifer_m2 broadleaf_m2".split())
        w.writerows(sorted(table))
    n, c, b = (sum(r[k] for r in table) for k in (1, 2, 3))
    print(f"{len(table)} tiles, {n:,} crowns: {c:,} conifer, {b:,} broadleaf, {n - c - b:,} unsure")

    box = np.array([bounds(t) for t in done])
    west, north = np.floor(box[:, 0].min() / CELL) * CELL, np.ceil(box[:, 3].max() / CELL) * CELL
    shape = int(np.ceil((north - box[:, 1].min()) / CELL)), int(np.ceil((box[:, 2].max() - west) / CELL))
    total, share = np.zeros(shape), np.zeros(shape)
    for t in done:
        path = OUT / "map" / f"{t}.npz"
        if path.exists():
            z = np.load(path)
            at = ((north - z["y"]) / CELL).astype(int), ((z["x"] - west) / CELL).astype(int)
            np.add.at(total, at, z["area"])
            np.add.at(share, at, z["area"] * (z["p"] > 0.5))
    percent = np.where(total >= 10, np.round(100 * share / np.maximum(total, 1)), 255).astype(np.uint8)
    cover = np.minimum(100 * total / CELL**2, 100).round().astype(np.uint8)
    for name, a, none in (("conifer_percent_10m", percent, 255), ("crown_cover_percent_10m", cover, None)):
        meta = dict(driver="GTiff", width=shape[1], height=shape[0], count=1, dtype="uint8", crs="EPSG:26910")
        meta |= dict(transform=from_origin(west, north, CELL, CELL), compress="deflate", nodata=none, tiled=True)
        with rasterio.open(OUT / "map" / f"{name}.tif", "w", **meta) as g:
            g.write(a, 1)
