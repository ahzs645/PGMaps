from areas import bounds
from runner import (
    merge,
    refs,
    products,
    features,
    study,
    cf,
    clock,
    write,
    tif,
    lab,
    box,
    np,
)
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import average_precision_score as ap
from affine import Affine
from scipy.ndimage import uniform_filter as mean, minimum_filter, maximum_filter


def make(q):
    i = q["i"]
    f = features / f"{i}.npz"
    if f.exists():
        return
    t = clock()
    b, c, g = merge(q)
    ok = np.isfinite(b)
    r, layers, m, geom = refs(q, g, ok)
    roads = layers["dra"] | layers["ften"]
    t = clock()
    sl = np.s_[2::5, 2::5]
    keep = minimum_filter(ok, size=39, mode="constant", cval=0)[sl]
    y = maximum_filter(roads, size=9)[sl][keep]

    def sample(a):
        return a[sl][keep]

    b[~ok] = 0

    def grad(a):
        return np.hypot(*np.gradient(a))

    slope = grad(b)
    res = np.abs(b - mean(b, 3))
    xs = [sample(slope)]
    for k in (5, 13, 31):
        smooth = mean(b, k)
        xs.extend(
            [
                sample(b - smooth),
                sample(grad(smooth)),
                sample(mean(slope, k)),
                sample(mean(res, k)),
                sample(maximum_filter(slope, k) - minimum_filter(slope, k)),
            ]
        )
    cut = len(xs)
    elapsed = clock() - t
    t = clock()
    okc = np.isfinite(c)
    c[~okc] = 0
    for k in (5, 13, 31):
        support = mean(okc.astype("f"), k)
        xs.extend(
            [
                sample(mean(c, k) / np.maximum(0.001, support)),
                sample(mean((c > 5).astype("f"), k) / np.maximum(0.001, support)),
                sample(support),
            ]
        )
    ch = clock() - t
    np.savez(
        f,
        x=np.column_stack(xs),
        y=y,
        mask=keep,
        cut=cut,
        bem=elapsed,
        chm=ch,
        gt=tuple(g * Affine.scale(5))[:6],
        bounds=bounds(q),
    )
    print("features", i, len(y), int(y.sum()), flush=True)


def stats(y, sel):
    tp = int(y[sel].sum())
    return dict(
        n=len(y),
        mapped=int(y.sum()),
        review=int(sel.sum()),
        hits=tp,
        precision=tp / max(1, int(sel.sum())),
        recall=tp / max(1, int(y.sum())),
    )


def foldtest(fold):
    t = clock()
    train = []
    target = []
    tests = []
    rng = np.random.default_rng(66)
    for i in ids:
        with np.load(features / f"{i}.npz") as f:
            if i in fold:
                tests.append((i, f["x"], f["y"], f["mask"], f["gt"]))
                continue
            x = f["x"]
            y = f["y"]
            cut = int(f["cut"])
            ix = rng.choice(len(y), min(12000, len(y)), replace=False)
            train.append(x[ix])
            target.append(y[ix])
    train = np.concatenate(train)
    target = np.concatenate(target)
    result = {
        "read": clock() - t,
        "ids": fold,
        "training_n": len(target),
        "positives": int(target.sum()),
    }
    bags = {i: [] for i in fold}
    for method, n in [("terrain", cut), ("both", train.shape[1])]:
        clf = ExtraTreesClassifier(
            n_estimators=32, min_samples_leaf=12, max_depth=24, n_jobs=1, random_state=9
        )
        t = clock()
        clf.fit(train[:, :n], target)
        fit = clock() - t
        pred = 0
        rows = []
        for i, x, y, mask, gt in tests:
            t = clock()
            score = clf.predict_proba(x[:, :n])[:, 1]
            pred += clock() - t
            rank = np.argsort(-score, kind="stable")
            sel = np.empty(len(y), "i")
            sel[rank] = np.arange(len(y))
            rows.append(
                dict(
                    i=i,
                    ap=ap(y, score) if y.any() else 0,
                    top=stats(y, sel < len(y) * 0.01),
                    five=stats(y, sel < len(y) * 0.05),
                )
            )
            band = np.zeros_like(mask, "u1")
            band[mask] = np.where(
                sel < len(y) * 0.01, 3, np.where(sel < len(y) * 0.05, 2, 1)
            )
            bands = bags[i]
            bands.append((method + " review: 3 top 1 pct, 2 next 4 pct, 1 other", band))
            raw = np.zeros_like(mask, "u1")
            raw[mask] = np.rint(score * 100).astype("u1") + 1
            bands.append((method + " score x100 plus 1 (uncalibrated)", raw))
            if method == "both":
                ref = np.zeros_like(mask, "u1")
                ref[mask] = 1 + y.astype("u1")
                bands.append(("DRA or FTEN vicinity: 2 inside 1 outside", ref))
                tif(products / str(i) / "road-review.tif", Affine(*gt), bands)
        result[method] = dict(fit=fit, predict=pred, rows=rows)
    write(lab / ("fold-" + str(fold[0]) + ".json"), result)
    print("tested", fold, flush=True)


if __name__ == "__main__":
    start = clock()
    ids = [q["i"] for q in study]
    with cf.ProcessPoolExecutor(3) as pool:
        list(pool.map(make, study))
    ids.sort(key=lambda i: sum(np.load(features / f"{i}.npz")["bounds"][::2]))
    folds = [list(map(int, a)) for a in np.array_split(ids, 4)]
    for test in folds:
        for i in test:
            b = box(*np.load(features / f"{i}.npz")["bounds"])
            assert not any(
                b.intersection(box(*np.load(features / f"{j}.npz")["bounds"])).area
                for j in ids
                if j not in test
            )
    with cf.ProcessPoolExecutor(3) as pool:
        list(pool.map(foldtest, folds))
    print("total", clock() - start)
