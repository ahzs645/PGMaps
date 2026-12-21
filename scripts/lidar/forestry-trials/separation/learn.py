"""Rank deterministic proposals using only other BorFIT sites as training targets."""

from scipy.spatial import cKDTree
from sklearn.ensemble import ExtraTreesRegressor

from bench import finish, groups, inputs, np, plots, score_cloud


def features(p, y, candidates):
    masks = []
    mats = []
    q = []
    geo = []
    true = np.bincount(y.clip(min=0).astype(int))
    for val in candidates.values():
        tags, rows = groups(p[:, 2], val)
        for j, idx in zip(tags, rows):
            masks.append(idx.astype("i4"))
            n = len(idx)
            pts = p[idx]
            z = pts[:, 2]
            h = z.max()
            xy = pts[:, :2]
            top = xy[z >= h - 0.65].mean(0)
            offset = np.linalg.norm(xy - top, axis=1)
            mid = xy.mean(0)
            dist = np.linalg.norm(xy - mid, axis=1)
            ht = np.minimum(4, (5 * z / h).astype(int))
            cells = np.floor((xy - mid) / 0.3).astype(int)
            cell = (
                (cells[:, 0] - cells[:, 0].min()) * 512
                + cells[:, 1]
                - cells[:, 1].min()
            )
            center = xy[cell == np.argmax(np.bincount(cell))].mean(0)
            axis = np.linalg.norm(xy - center, axis=1)
            part = [
                n,
                h,
                h - z.min(),
                z.std(),
                n / (h * h),
                *np.percentile(dist, [50, 90, 99]),
                *np.percentile(offset, [50, 90]),
                *np.percentile(axis, [50, 90]),
                np.linalg.norm(mid - top),
                np.linalg.norm(center - top),
                *np.linalg.eigvalsh(np.cov(pts.T)),
                *np.bincount(ht, minlength=5) / n,
            ]
            for width in [0.2, 0.4]:
                u = z[axis < width]
                part.extend([len(u) / n, len(np.unique((u * 2).astype(int))) / h])
            for l in range(5):
                u = xy[ht == l]
                if len(u) < 3:
                    part.extend([-1, -1])
                else:
                    part.extend(
                        [np.linalg.norm(u.mean(0) - top), np.linalg.norm(u.std(0))]
                    )
            mats.append(part)
            geo.append([*top, h])
            count = np.bincount(y[idx].clip(min=0).astype(int), minlength=len(true))
            count[0] = 0
            q.append((count / (n + true - count)).max())
    geo = np.array(geo)
    extra = []
    for i, nb in enumerate(cKDTree(geo[:, :2]).query_ball_tree(cKDTree(geo[:, :2]), 3)):
        dd = np.linalg.norm(geo[nb, :2] - geo[i, :2], axis=1)
        gap = geo[nb, 2] - geo[i, 2]
        extra.append(
            [
                sum(gap > 2),
                sum((dd < 0.4) & (abs(gap) < 1)),
                max(gap),
                dd[gap > 2].min(initial=3.5),
            ]
        )
    feat = [np.array(mats), np.array(extra)]
    for val in candidates.values():
        c = val.clip(min=0).astype(int)
        size = np.bincount(c)
        block = []
        for ix in masks:
            x = np.bincount(c[ix], minlength=len(size))
            x[0] = 0
            j = np.argmax(x)
            block.append(
                [
                    (x / (len(ix) + size - x)).max(),
                    x[j] / len(ix),
                    x[j] / max(1, size[j]),
                    (x > (0.2 * len(ix))).sum(),
                ]
            )
        feat.append(np.array(block))
    return np.column_stack(feat).astype("f4"), np.array(q)


def props(k, lab):
    a = {t: lab[t] for t in ["raw", "coarse", "grid", "sam"]}
    for suffix, names in [
        ("stem", ["v6Path", "v10Path"]),
        ("fine", ["s11n6", "s14n6"]),
    ]:
        with np.load(k + "-" + suffix + ".npz") as f:
            a.update({n: f[n] for n in names})
    return a


def run():
    allx = {}
    ally = {}
    trees = []
    stats = []
    for k in plots:
        p, y, lab = inputs(k)
        c = props(k, lab)
        allx[k], ally[k] = features(p, y, c)
        print(k, allx[k].shape, flush=True)
        del p, y, lab, c
    for site in sorted({k[:7] for k in plots}):
        tr = [k for k in plots if not k.startswith(site)]
        te = [k for k in plots if k.startswith(site)]
        assert set(te).isdisjoint(tr)
        xx = np.vstack([allx[k] for k in tr])
        yy = np.concatenate([ally[k] for k in tr])
        probs = {k: {} for k in te}
        for seed in [17, 23, 42]:
            model = ExtraTreesRegressor(
                n_estimators=72,
                min_samples_leaf=4,
                random_state=seed,
                max_features=0.45,
                n_jobs=1,
            ).fit(xx, yy)
            for k in te:
                probs[k][seed] = model.predict(allx[k])
            del model
        for k in te:
            p, y, lab = inputs(k)
            c = props(k, lab)
            ix = [u for a in c.values() for u in groups(p[:, 2], a)[1]]
            out = {}
            opts = {"rf" + str(s): v for s, v in probs[k].items()}
            avg = np.mean(list(probs[k].values()), axis=0)
            opts.update(rfMean=avg, rfStrict=avg, rfLoose=avg)
            for name, v in opts.items():
                cutoff = {"rfLoose": 0.20, "rfStrict": 0.42}.get(name, 0.30)
                labels = np.zeros(len(p), "i2")
                j = 0
                for i in np.argsort(-v, kind="stable"):
                    if v[i] < cutoff:
                        break
                    rows = ix[i]
                    free = rows[labels[rows] == 0]
                    if len(free) < 0.60 * len(rows):
                        continue
                    j += 1
                    labels[free] = j
                out[name] = labels
            np.savez_compressed(
                k + "-learn.npz",
                rfMean=out["rfMean"],
                rfLoose=out["rfLoose"],
                rfStrict=out["rfStrict"],
            )
            score_cloud(k, p, y, out, trees, stats)
            print(k, stats[-3]["matched"], flush=True)
            del ix, out, c, lab, p, y
    finish(stats, trees, "learn")


if __name__ == "__main__":
    run()
