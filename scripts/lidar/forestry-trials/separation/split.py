"""Replace a likely merge with stable vertical groups when two resolutions agree."""

from bench import finish, groups, inputs, np, plots, save, score_cloud


def split_groups(p, base, fine, check, level):
    tags, rows = groups(p[:, 2], fine)
    cb = np.bincount(base)
    cc = np.bincount(check)
    cut = {}
    coverage = {}
    records = []
    for j, idx in zip(tags, rows):
        if len(idx) < 80:
            continue
        a = np.bincount(base[idx], minlength=len(cb))
        a[0] = 0
        b = np.bincount(check[idx], minlength=len(cc))
        b[0] = 0
        parent = np.argmax(a)
        if not parent or cb[parent] == 0:
            continue
        agreement = (b / (cc + len(idx) - b)).max()
        if (
            agreement < level
            or a[parent] / len(idx) < 0.5
            or a[parent] / cb[parent] < 0.05
        ):
            continue
        q = p[idx]
        h = q[:, 2]
        u = np.unique((h / 0.50).astype(int))
        if len(u) < 8 or np.ptp(h) < 4:
            continue
        # Require vertical occupancy close to the top centre. Use no manual labels.
        median = np.median(q[h >= np.percentile(h, 90), :2], axis=0)
        core = np.linalg.norm(q[:, :2] - median, axis=1) < 0.45
        n = len(np.unique((h[core] / 0.50).astype(int)))
        if n < 7:
            continue
        cut.setdefault(parent, []).append((idx, j, agreement))
        coverage[parent] = coverage.get(parent, 0) + int(a[parent])
    new = base.copy()
    n = base.max()
    for parent, data in cut.items():
        if len(data) < 2 or coverage[parent] < 0.8 * cb[parent]:
            continue
        for idx, j, agreement in data:
            n += 1
            new[idx] = n
            records.append(
                {
                    "parent": parent,
                    "new": n,
                    "child": j,
                    "agreement": agreement,
                    "points": len(idx),
                }
            )
        # Any remaining points in the broken group follow the dominant child.
        labels = [r for r in records if r["parent"] == parent]
        new[new == parent] = max(labels, key=lambda r: r["points"])["new"]
    return new, records


def run():
    records = []
    stats = []
    trees = []
    for k in plots:
        p, y, lab = inputs(k)
        out = {}
        fine = np.load(k + "-fine.npz")
        for name, v in [
            ("rank", np.load(k + "-learn.npz")["rfMean"]),
            ("column", lab["column"]),
        ]:
            for level in [0.75, 0.90]:
                tag = name + str(round(level * 100))
                out[tag], r = split_groups(p, v, fine["s14n6"], fine["s11n6"], level)
                records.extend(dict(plot=k, method=tag, **row) for row in r)
        np.savez_compressed(k + "-split.npz", **out)
        score_cloud(k, p, y, out, trees, stats)
        print(k, len(r), flush=True)
    finish(stats, trees, "split")
    save("actions", records)


if __name__ == "__main__":
    run()
