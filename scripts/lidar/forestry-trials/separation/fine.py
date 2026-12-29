"""Smooth less to retain weak vertical peaks. These scales were explored on EN22063_10."""

from bench import finish, graph, inputs, np, paths, plots, score_cloud, time
from stems import route, stem_axes, vertical


def run():
    trees = []
    stats = []
    for k in sorted(plots, key=lambda s: s != "EN22063_10"):
        p, y, _lab = inputs(k)
        start = time.perf_counter()
        g = graph(p, step=0.13, scale=0.85, n=12)
        W = paths(g, 2.6)
        out = {}
        for c in (11, 14):
            a, s = vertical(p, c / 100, 6)
            for lim in (6, 12):
                seeds = a[s[:, 0] >= lim]
                name = "s" + str(c) + "n" + str(lim)
                if not len(seeds):
                    out[name] = np.zeros(len(p), "i2")
                    continue
                axes = stem_axes(p, seeds)
                out[name] = route(g, W, seeds, axes)[0].astype("i2")
                if lim == 6:
                    out[name + "Tight"] = route(g, W, seeds, axes, 0.12)[0].astype("i2")
        del W, g
        score_cloud(k, p, y, out, trees, stats)
        np.savez_compressed(k + "-fine.npz", **out)
        if k == "EN22063_10":
            for m in out:
                print(
                    m,
                    [
                        (z["tree"], round(z["iou"], 3))
                        for z in trees
                        if z["method"] == m and z["tree"] in [51, 52, 46, 58]
                    ],
                )
        print(k, round(time.perf_counter() - start, 2), flush=True)
    finish(stats, trees, "fine")


if __name__ == "__main__":
    run()
