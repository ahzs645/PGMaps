"""The painter's projection, and the choice of where to look from."""

import math

import numpy as np


class View:
    """Looking along `bearing`. Near ground is tipped up (slope `near`), far ground lies flat (`far`), and both shrink with depth."""

    def __init__(v, hill, bearing, near, stretch, far=0.10):
        v.h = hill
        v.b = bearing
        v.near = near
        v.far = far
        v.E = stretch
        a = math.radians(bearing)
        v.f = (math.sin(a), math.cos(a))
        v.r = (math.cos(a), -math.sin(a))
        p = hill.pts
        d = p[:, 0] * v.f[0] + p[:, 1] * v.f[1]
        v.d0 = float(d.min())
        v.L = max(float(np.ptp(d)), hill.extent * 0.35)
        v.D = 2.6 * max(v.L, hill.extent * 0.7)
        s = np.concatenate([np.linspace(-0.6 * v.L, 1.3 * v.L, 2400), 1.3 * v.L + np.geomspace(1, 90_000, 2400)])
        v.ts = s
        t = np.clip(s / (1.05 * v.L), 0, 1)
        t = t * t * (3 - 2 * t)
        g = (near + (far - near) * t) * v.P(s) ** 2
        G = np.concatenate([[0], np.cumsum((g[1:] + g[:-1]) / 2 * np.diff(s))])
        v.tg = G - np.interp(0, s, G)

    def P(v, s):
        return 1 / (1 + np.maximum(s, -0.6 * v.L) / v.D)

    def su(v, e, n):
        return e * v.f[0] + n * v.f[1] - v.d0, e * v.r[0] + n * v.r[1]

    def en(v, s, u):
        d = s + v.d0
        return d * v.f[0] + u * v.r[0], d * v.f[1] + u * v.r[1]

    def flat(v, s, z):
        """Ground in front of the hill is not let up over its foot."""
        k = np.clip(-s / (0.15 * v.L), 0, 1)
        return np.where(z > v.h.z0, v.h.z0 + (z - v.h.z0) * (1 - k), z)

    def xy(v, s, u, z):
        p = v.P(s)
        return u * p, np.interp(s, v.ts, v.tg) + (v.flat(s, z) - v.h.z0) * v.E * p

    def project(v, e, n, z):
        s, u = v.su(e, n)
        x, y = v.xy(s, u, z)
        return x, y, s


def slices(v, n1, n2, far=48_000):
    return np.concatenate(
        [np.linspace(-0.6 * v.L, 1.3 * v.L, n1, endpoint=False), 1.3 * v.L + np.geomspace(v.L * 1.3 / n1, far, n2)]
    ).astype(np.float32)


def silhouette(v, xs, ss):
    """For each slice (row) and column: the ground's height on the picture, and the highest of all nearer ground."""
    s = ss[:, None]
    p = v.P(s)
    u = xs[None, :] / p
    e, n = v.en(s, u)
    y = (np.interp(ss, v.ts, v.tg)[:, None] + (v.flat(s, v.h.height(e, n)) - v.h.z0) * v.E * p).astype(np.float32)
    return y, np.maximum.accumulate(y, 0)


def crest(x, s, xs, ss, top):
    """The highest of the ground in front of each place."""
    c = np.clip(np.searchsorted(xs, x), 0, len(xs) - 1)
    i = np.clip(np.searchsorted(ss, s) - 2, 0, len(ss) - 1)
    return top[i, c]


def seen(v, x, y, s, xs, ss, top, slack):
    return y >= crest(x, s, xs, ss, top) - slack


def every(line, step):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(line[:, :2], axis=0).T))]
    n = max(2, int(d[-1] / step) + 1)
    t = np.linspace(0, d[-1], n)
    return np.column_stack([np.interp(t, d, line[:, i]) for i in range(3)])


def choose(hill):
    """The bearing, slope and stretch that show the runs best, by trying them."""
    step = hill.extent / 400
    runs = np.vstack([every(hill.local(p["line"]), step) for r in hill.d["runs"] for p in r["parts"]])
    who = np.concatenate(
        [np.full(len(every(hill.local(p["line"]), step)), i) for i, r in enumerate(hill.d["runs"]) for p in r["parts"]]
    )
    pick = np.arange(0, len(runs), max(1, len(runs) // 800))
    other = who[pick][:, None] != who[pick][None, :]
    lifts = [hill.local(l["line"])[[0, -1]] for l in hill.d["lifts"]]

    def score(b, near, E):
        v = View(hill, b, near, E)
        x, y, s = v.project(*runs.T)
        w = np.ptp(x)
        xs = np.linspace(x.min() - 0.02 * w, x.max() + 0.02 * w, 240)
        ss = slices(v, 260, 2, v.L)[:-2]
        _, top = silhouette(v, xs, ss)
        ok = seen(v, x, y, s, xs, ss, top, hill.extent * 0.004)
        k = min(2016 / w, 1000 / max(np.ptp(y), 1))
        X = x[pick] * k
        Y = y[pick] * k
        cell = (
            np.where(other, np.hypot(X[:, None] - X[None], Y[:, None] - Y[None]), 99)
            .min(1)
            .clip(0, 60)[ok[pick]]
            .mean()
        )
        up = []
        for l in lifts:
            X, Y, _ = v.project(*l.T)
            up.append((Y[1] - Y[0]) / max(1e-6, math.hypot(X[1] - X[0], Y[1] - Y[0])) * math.hypot(*(l[1] - l[0])[:2]))
        up = (
            sum(up) / sum(math.hypot(*(l[1] - l[0])[:2]) for l in lifts)
            if lifts
            else (Y_ := [v.project(*hill.local(p["line"])[[-1, 0]].T)[1] for r in hill.d["runs"] for p in r["parts"]])
            and float(np.mean([a[1] > a[0] for a in Y_]))
        )
        # Seen, well apart from each other on the page, lifts going up it, and no more stretch than that needs.
        return ok.mean() ** 2 * cell * (0.5 + 0.5 * max(up, 0)) * (1 - 0.12 * (E / least - 1)), ok.mean(), cell, up

    # Low hills are drawn taller: at least a third as high as they are wide.
    least = max(1, 0.32 * hill.extent / (hill.z1 - hill.z0))
    best = max(((score(b, 0.55, least * 1.2), b) for b in range(0, 360, 10)), key=lambda t: t[0][0])[1]
    tries = [
        (score(b, n, E), b, n, E)
        for b in range(best - 15, best + 16, 5)
        for n in (0.35, 0.5, 0.65, 0.8)
        for E in (least, least * 1.25, least * 1.5, least * 1.8)
    ]
    s, b, n, E = max(tries, key=lambda t: t[0][0])
    print(
        f"  view: bearing {b%360}, near {n}, stretch {E:.2f}; runs seen {s[1]:.0%}, room between runs {s[2]:.0f} px, lifts up {s[3]:.2f}",
        flush=True,
    )
    return View(hill, b % 360, n, E)
