"""Fold-isolated calibration of a frozen 1 m transfer feature with local road proxies."""

import time
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.ndimage import maximum_filter
from sklearn.ensemble import HistGradientBoostingClassifier
from terrain import lab, product, read, save, output, sites, raster
from fit import eval_score, contextual
import rasterio as rio
from affine import Affine


def run(fold):
    ids = fold["ids"]
    rng = np.random.default_rng(66)
    xs = []
    ys = []
    t = time.perf_counter()
    for i in sorted(
        sites(), key=lambda j: sum(read(product(j) / "summary.json")["bounds"][::2])
    ):
        if i in ids:
            continue
        with np.load(lab / "features" / f"{i}.npz") as f:
            y = f["y"]
            x = contextual(f["x"], f["mask"])
            idx = rng.choice(len(y), min(len(y), 12000), replace=False)
            xs.append(
                np.column_stack([x[idx], np.load(output / f"score-{i}.npy")[idx]])
            )
            ys.append(y[idx])
    model = HistGradientBoostingClassifier(
        max_iter=110,
        learning_rate=0.09,
        l2_regularization=1,
        max_leaf_nodes=31,
        early_stopping=False,
        random_state=9,
    )
    train = time.perf_counter()
    model.fit(np.concatenate(xs), np.concatenate(ys))
    fit = time.perf_counter() - train
    rows = []
    for i in ids:
        with np.load(lab / "features" / f"{i}.npz") as f:
            y, mask, x, g = f["y"], f["mask"], f["x"], Affine(*f["gt"])
        s = np.load(output / f"score-{i}.npy")
        west, south, east, north = read(product(i) / "summary.json")["bounds"]
        gt = rio.transform.from_origin(west, north, 1, 1)

        def corridor(k):
            a = raster(i, gt, np.ones((north - south, east - west), bool), "ften", k)
            return maximum_filter(a, 9)[2::5, 2::5][mask]

        retired = y & corridor("RETIRED") & ~corridor("ACTIVE")
        covered = y & (x[:, 17] >= 0.5) & (x[:, 18] >= 0.8)
        before = time.perf_counter()
        a = model.predict_proba(np.column_stack([contextual(x, mask), s]))[:, 1]
        rows.append(
            dict(
                i=i,
                predict=time.perf_counter() - before,
                transfer=eval_score(y, s, retired, covered),
                blend=eval_score(y, a, retired, covered),
            )
        )

        def ranks(z):
            vals = np.ones(len(z), "u1")
            idx = np.argsort(-z, kind="stable")
            vals[idx[: int(np.ceil(len(y) * 0.05))]] = 2
            vals[idx[: int(np.ceil(len(y) * 0.01))]] = 3
            out = np.zeros(mask.shape, "u1")
            out[mask] = vals
            return out

        with rio.open(
            output / f"compare-{i}.tif",
            "w",
            driver="GTiff",
            count=2,
            crs="EPSG:3153",
            height=mask.shape[0],
            width=mask.shape[1],
            transform=g,
            dtype="uint8",
            nodata=0,
            tiled=True,
            compress="deflate",
            photometric="MINISBLACK",
        ) as dest:
            for k, (name, score) in enumerate(
                [("Transfer", s), ("Local boosted + transfer", a)], 1
            ):
                dest.write(ranks(score), k)
                dest.set_band_description(
                    k, name + " 3 top 1 percent 2 next 4 percent 1 other"
                )
    save(
        output / f"blend-{ids[0]}.json",
        dict(ids=ids, fit=fit, wall=time.perf_counter() - t, rows=rows),
    )
    print(ids, round(fit, 2), flush=True)


if __name__ == "__main__":
    t = time.perf_counter()
    with ProcessPoolExecutor(3) as pool:
        list(pool.map(run, [read(f) for f in sorted(lab.glob("fold-*.json"))]))
    print("wall", time.perf_counter() - t)
