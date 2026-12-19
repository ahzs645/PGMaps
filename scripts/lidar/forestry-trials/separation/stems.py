"""Column peaks across height slices and 3D point assignment. Reference markers are isolated controls."""

from scipy.ndimage import gaussian_filter, maximum_filter

from bench import (
    cKDTree,
    finish,
    graph,
    groups,
    inputs,
    np,
    paths,
    plots,
    score_cloud,
    time,
    tips,
)


def vertical(p, sigma=0.17, limit=3, step=0.10):
    # Collapse each 50 cm stratum separately before summing. Clip dense branches.
    xy = (p[:, :2] / step).astype(int)
    z = (p[:, 2] / 0.5).astype(int)
    shape = xy.max(axis=0) + 1
    size = int(np.prod(shape))
    u = xy[:, 0] * shape[1] + xy[:, 1]
    layer = np.unique(u + size * z)
    occupied = np.bincount(layer % size, minlength=size).reshape(shape)
    den = gaussian_filter(occupied.astype(float), sigma / step)
    peaks = np.column_stack(
        np.where((maximum_filter(den, size=9) == den) & (den >= 0.025))
    )
    center = (peaks + 0.5) * step
    nb = cKDTree(p[:, :2]).query_ball_point(center, 0.27)
    candidate = []
    for j, ix in enumerate(nb):
        if len(ix) < 12:
            continue
        h = p[ix, 2]
        depth = len(np.unique(np.floor(h / 0.5)))
        if depth < limit or h.max() < 5:
            continue
        candidate.append((ix[np.argmax(h)], j, depth, den[tuple(peaks[j])]))
    if not candidate:
        return np.zeros((0, 3)), np.zeros((0, 2))
    ii, jj, s, t = map(np.array, zip(*candidate))
    return np.column_stack([center[jj], p[ii, 2]]), np.column_stack([s, t])


def stem_axes(p, seeds, drift=0.32):
    # From a centre near the tip, track down in 1 m slices, limited lateral drift.
    n = len(seeds)
    levels = (p[:, 2].max() + 1).astype(int) + 1
    a = np.tile(seeds[None, :, :2], (levels, 1, 1))
    height = seeds[:, 2]
    z = p[:, 2].astype(int)
    ix = np.argsort(z)
    bounds = np.searchsorted(z, np.arange(levels + 1), sorter=ix)
    for b in range(levels - 2, 1, -1):
        a[b] = a[b + 1]
        q = p[ix[bounds[b] : bounds[b + 1]], :2]
        if len(q) == 0:
            continue
        dd, nn = cKDTree(a[b]).query(q)
        w = np.exp(-0.5 * (dd / drift) ** 2) * (dd < drift * 2)
        count = np.bincount(nn, weights=w, minlength=n)
        shift = np.stack(
            [
                np.bincount(nn, weights=r * w, minlength=n) / (count + 1)
                for r in (q - a[b, nn]).T
            ],
            1,
        )
        use = height > b - 0.4
        a[b, use] += (shift[use] * 0.55).clip(-0.16, 0.16)
    a[0] = a[1] = a[2]
    return a


def route(g, W, seeds, axes, rad=0.20):
    from scipy.sparse.csgraph import dijkstra

    inv, v = g[:2]
    n = len(seeds)
    z = v[:, 2].astype(int)
    _, j = cKDTree(seeds[:, :2]).query(v[:, :2], k=min(6, n))
    if n == 1:
        j = j[:, None]
    d = np.linalg.norm(v[:, None, :2] - axes[z[:, None], j], axis=2)
    dz = np.maximum(0, v[:, 2, None] - seeds[j, 2] - 0.1)
    d += 1.8 * dz
    best = np.argmin(d, axis=1)
    near = j[np.arange(len(j)), best]
    dist = d.min(axis=1)
    mark = dist <= rad
    ind = np.where(mark, near + 1, 0)
    # Start near each tip even where the local column is missing.
    _, initial = cKDTree(v).query(seeds)
    ind[initial] = np.arange(1, n + 1)
    _, _, source = dijkstra(
        W,
        directed=True,
        indices=np.flatnonzero(ind),
        return_predecessors=True,
        min_only=True,
    )
    pred = np.zeros(len(v), "i4")
    ok = source >= 0
    pred[ok] = ind[source[ok]]
    return pred[inv], (near + 1)[inv]


def markers(p, labels):
    _tags, rows = groups(p[:, 2], labels)
    centers = []
    for row in rows:
        q = p[row]
        h = q[:, 2].max()
        centers.append([*np.median(q[q[:, 2] > h - 0.7, :2], axis=0), h])
    return np.array(centers)


def run():
    stats = []
    trees = []
    for k in plots:
        p, y, lab = inputs(k)
        start = time.perf_counter()
        g = graph(p, step=0.13, scale=0.85, n=12)
        W = paths(g, 2.6)
        out = {}
        auto, stats0 = vertical(p)
        c = markers(p, lab["column"])
        extra = (cKDTree(c[:, :2]).query(auto[:, :2])[0] > 0.72) & (stats0[:, 0] >= 9)
        for name, seeds in [
            ("v6", auto[stats0[:, 0] >= 6]),
            ("v10", auto[stats0[:, 0] >= 10]),
            ("v14", auto[stats0[:, 0] >= 14]),
            ("top", c),
            ("added", np.vstack([c, auto[extra]])),
            ("known", p[tips(p, y)]),
        ]:
            if not len(seeds):
                out[name + "Path"] = out[name + "Axis"] = np.zeros(len(p), "i2")
                continue
            a = stem_axes(p, seeds)
            x, v = route(g, W, seeds, a)
            out[name + "Path"] = x.astype("i2")
            out[name + "Axis"] = v.astype("i2")
        print(
            k,
            len(c),
            len(auto),
            sum(extra),
            round(time.perf_counter() - start, 2),
            flush=True,
        )
        del g, W
        np.savez_compressed(k + "-stem.npz", **out)
        score_cloud(k, p, y, out, trees, stats)
        del out, lab
    finish(stats, trees, "stem")


if __name__ == "__main__":
    run()
