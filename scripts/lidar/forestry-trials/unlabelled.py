import numpy as np
from score_crown_review import _index


def propose(p, m):
    z = p[:, 2]
    candidates = []
    ix = []
    parts = []
    for name in ("wb05_raw", "wb25_raw", "grid", "sam"):
        raw = m[name]
        tags, index = _index(z, raw)
        ix0 = np.argsort(index, kind="stable")
        for j, (a, b) in enumerate(
            zip(
                *[
                    np.searchsorted(index, np.arange(h, h + len(tags)), sorter=ix0)
                    for h in (0, 1)
                ]
            )
        ):
            u = ix0[a:b]
            n = len(u)
            x = p[u]
            h = x[:, 2]
            ht = h.max()
            xy = x[:, :2]
            center = xy.mean(0)
            d = np.linalg.norm(xy - center, axis=1)
            tops = xy[h > ht - 0.8].mean(0)
            rad = np.linalg.norm(xy - tops, axis=1)
            bins = np.minimum(5, (h / ht * 6).astype(int))
            shape = np.bincount(bins, minlength=6) / n
            drift = [
                np.linalg.norm(xy[bins == i].mean(0) - tops)
                if np.any(bins == i)
                else -1
                for i in range(6)
            ]
            eig = np.maximum(0, np.linalg.eigvalsh(np.cov(x.T)))
            widths = np.percentile(d, [50, 90, 99])
            feats = [
                n,
                ht,
                ht - h.min(),
                h.std(),
                *widths,
                np.linalg.norm(tops - center),
                *eig,
                *shape,
                *drift,
                n / (0.03 + widths[1] ** 2) / ht,
                rad.mean(),
                sum(np.bincount((h * 2).astype(int)) > 2) / ht,
            ]
            candidates.append((name, int(tags[j]), 0))
            parts.append(feats)
            ix.append(u)
    data = {"geometry": np.array(parts)}
    comp = []
    for name in ("grid", "sam", "wb05_raw", "wb25_raw", "col25", "col05"):
        r = m[name]
        cnt = np.bincount(r.clip(min=0))
        sub = []
        for u in ix:
            n = np.bincount(r[u].clip(min=0), minlength=len(cnt))
            n[0] = 0
            sub.append(
                [(n / (len(u) + cnt - n)).max(), n.max() / len(u), n.sum() / len(u)]
            )
        comp.append(np.array(sub))
    data["cross"] = np.column_stack(comp)
    return dict(
        **data,
        name=np.array([x[0] for x in candidates]),
        tag=np.array([x[1] for x in candidates]),
    ), ix
