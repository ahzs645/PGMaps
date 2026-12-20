"""Spatial CV against mapped corridor labels, never a road condition classifier."""

from concurrent.futures import ProcessPoolExecutor
from time import perf_counter
import numpy as np
from scipy import ndimage as ndi
from sklearn.ensemble import HistGradientBoostingClassifier, ExtraTreesClassifier
from sklearn.metrics import average_precision_score
from terrain import lab, sites, output, read, save, raster, product
from affine import Affine
import rasterio as rio


def contextual(x, mask):
    # 25 and 55 m neighbourhoods of selected BEM and canopy measures on the 5 m grid.
    layers = [x]
    field = np.zeros_like(mask, dtype="f")
    for k in [5, 11]:
        valid = ndi.uniform_filter(mask.astype("f"), k)[mask]
        for j in [0, 1, 4, 5, 7, 12, 16, 17, 22, 23]:
            field[mask] = x[:, j]
            layers.append((ndi.uniform_filter(field, k)[mask] / valid)[:, None])
    return np.column_stack(layers)


def eval_score(y, z, retired, canopy):
    r = np.argsort(-z, kind="stable")
    top = r[: int(np.ceil(len(r) * 0.01))]
    five = r[: int(np.ceil(len(r) * 0.05))]
    return dict(
        n=len(y),
        mapped=y.sum(),
        review=len(top),
        hits=y[top].sum(),
        wide=len(five),
        hits5=y[five].sum(),
        ap=average_precision_score(y, z) if y.any() else None,
        retired=retired.sum(),
        retired_hits=retired[top].sum(),
        covered=canopy.sum(),
        covered_hits=canopy[top].sum(),
    )


def run(fold):
    ids = fold["ids"]
    path = output / f"test-{ids[0]}.json"
    if path.exists():
        return
    t = perf_counter()
    rng = np.random.default_rng(66)
    xs = []
    ys = []
    keys = sorted(
        sites(), key=lambda i: sum(read(product(i) / "summary.json")["bounds"][::2])
    )
    for i in keys:
        if i in ids:
            continue
        with np.load(lab / "features" / f"{i}.npz") as f:
            x, y = f["x"], f["y"]
            idx = rng.choice(len(y), min(len(y), 12000), replace=False)
            xs.append(contextual(x, f["mask"])[idx])
            ys.append(y[idx])
    x = np.concatenate(xs)
    y = np.concatenate(ys)
    stats = {"ids": ids, "read_s": perf_counter() - t, "rows": []}
    models = {
        "trees": ExtraTreesClassifier(
            n_estimators=32, min_samples_leaf=12, max_depth=24, n_jobs=1, random_state=9
        ),
        "boost": HistGradientBoostingClassifier(
            max_iter=110,
            learning_rate=0.09,
            l2_regularization=1,
            max_leaf_nodes=31,
            early_stopping=False,
            random_state=9,
        ),
    }
    for k, model in models.items():
        t = perf_counter()
        model.fit(x[:, :25] if k == "trees" else x, y)
        stats[k] = perf_counter() - t
    for i in ids:
        with np.load(lab / "features" / f"{i}.npz") as f:
            raw, y, mask, g = f["x"], f["y"], f["mask"], Affine(*f["gt"])
        t = perf_counter()
        x = contextual(raw, mask)
        row = {"i": i, "context_s": perf_counter() - t}
        west, south, east, north = read(product(i) / "summary.json")["bounds"]
        grid = rio.transform.from_origin(west, north, 1, 1)
        ok = np.ones((north - south, east - west), bool)

        def corridor(status):
            return ndi.maximum_filter(raster(i, grid, ok, "ften", status), 9)[
                2::5, 2::5
            ][mask]

        retired = y & corridor("RETIRED") & ~corridor("ACTIVE")
        canopy = y & (raw[:, 17] >= 0.5) & (raw[:, 18] >= 0.8)
        scores = {}
        for k, model in models.items():
            t = perf_counter()
            scores[k] = model.predict_proba(raw if k == "trees" else x)[:, 1]
            row[k + "_s"] = perf_counter() - t
            row[k] = eval_score(y, scores[k], retired, canopy)
        orig = next(v for v in fold["both"]["rows"] if v["i"] == i)
        assert orig["top"]["hits"] == row["trees"]["hits"]
        band = np.zeros_like(mask, dtype="uint8")
        order = np.argsort(-scores["boost"], kind="stable")
        vals = np.ones(len(y), "u1")
        vals[order[: row["boost"]["wide"]]] = 2
        vals[order[: row["boost"]["review"]]] = 3
        band[mask] = vals
        with rio.open(
            output / f"boost-{i}.tif",
            "w",
            driver="GTiff",
            height=mask.shape[0],
            width=mask.shape[1],
            crs="EPSG:3153",
            transform=g,
            dtype="uint8",
            nodata=0,
            count=1,
            compress="deflate",
        ) as dest:
            dest.write(band, 1)
            dest.set_band_description(1, "Rank 3 top 1 pct, 2 next 4 pct, 1 other")
        # Compare every model on precisely the same supported points of the transfer window.
        with np.load(output / f"net-{i}.npz") as f:
            rr, cc = np.nonzero(mask)
            rr = 5 * rr + 2 - int(f["top"])
            cc = 5 * cc + 2 - int(f["left"])
            ix = (rr >= 0) & (cc >= 0) & (rr < 768) & (cc < 768)
            window = {k: v[ix] for k, v in scores.items()}
            window["transfer"] = f["logit"][rr[ix], cc[ix]]
        for k, z in window.items():
            row["window_" + k] = eval_score(y[ix], z, retired[ix], canopy[ix])
        stats["rows"].append(row)
        print(i, row["trees"]["hits"], row["boost"]["hits"], int(ix.sum()), flush=True)
    save(path, stats)


if __name__ == "__main__":
    t = perf_counter()
    folds = [read(p) for p in sorted(lab.glob("fold-*.json"))]
    assert sorted(i for f in folds for i in f["ids"]) == sites()
    with ProcessPoolExecutor(3) as pool:
        list(pool.map(run, folds))
    print("wall", perf_counter() - t)
