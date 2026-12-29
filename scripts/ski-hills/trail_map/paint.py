"""Paints a page: sky, snow or grass, woods, roads and buildings, in one of the styles. Runs and lifts are drawn by the site."""

import math

import numpy as np
from PIL import Image, ImageDraw

from ground import Raster, blur

ROAD_M = 9


def rgb(h):
    return np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)], np.float32)


# `sky` runs from the top of the page to the horizon. The page fades into its first colour above and `foot` below, which
# the site carries on past the picture. A style's `-night` is the same page after dark, for the site's dark theme: `lamp` is
# the light on the runs OpenStreetMap marks as lit and in the windows, `frost` the snow on a tree and its shaded side,
# `glint` what the light adds to a tree that faces it. `-sunset` is the page in the last sun, for the Golden hour look.
STYLES = {
    "painted": dict(
        lit="#fffdf6",
        snow="#eef5fb",
        shade="#7fa6d6",
        deep="#4a76b4",
        floor="#5f8a92",
        far="#8fb2d8",
        farlit="#f4f8fd",
        haze="#a9c8e6",
        sky=["#2f78bd", "#8fc3ea", "#dcedf8"],
        foot="#e6eff7",
        road="#aab4bf",
        roof=["#ffffff", "#c9d9ea"],
        wall=["#94714f", "#5f4637"],
        trees=[("#1c4a44", "#3f7a5e", "#0f2f3a"), ("#21544a", "#4c8a66", "#12343e"), ("#184038", "#35705a", "#0d2a36")],
        snowy=0.55,
        brush=0.10,
        treeshade=0.55,
        clouds=0.8,
    ),
    "simple": dict(
        lit="#ffffff",
        snow="#f3f6f8",
        shade="#c3d3e2",
        deep="#9db6cd",
        floor="#bcd0c6",
        far="#c9d8e4",
        farlit="#ffffff",
        haze="#dde8f0",
        sky=["#cfe3f1", "#e2eef6", "#f3f8fb"],
        foot="#f6f9fb",
        road="#b4bcc5",
        roof=["#ffffff", "#e4e9ee"],
        wall=["#a7afb9", "#828c98"],
        trees=[("#7fa596", "#93b6a7", "#668c80"), ("#8aae9f", "#9dbfb0", "#6f9488")],
        snowy=0,
        brush=0,
        treeshade=0.22,
        clouds=0,
    ),
    "painted-night": dict(
        lit="#7d95c0",
        snow="#4d6592",
        shade="#2a3d66",
        deep="#162343",
        floor="#1a2e38",
        far="#2c3f66",
        farlit="#5a709b",
        haze="#2d3f64",
        sky=["#070d1d", "#12203f", "#30456d"],
        foot="#1b2844",
        road="#3c4a66",
        roof=["#9db0d0", "#5d7096"],
        wall=["#4b3c38", "#2d2629"],
        trees=[("#122b30", "#2b4b4d", "#0a1720"), ("#152f33", "#325452", "#0c1b24"), ("#0f262b", "#264346", "#09141c")],
        snowy=0.5,
        brush=0.10,
        treeshade=0.55,
        clouds=0,
        frost=("#8398be", "#43577f"),
        glint=(2, 7, 14),
        stars=1.0,
        lamp="#ffdf9e",
    ),
    "painted-sunset": dict(
        lit="#ffe3bd",
        snow="#f7cfb8",
        shade="#a58fbe",
        deep="#66609c",
        floor="#64708a",
        far="#a993c0",
        farlit="#ffd6b4",
        haze="#e2b4b4",
        sky=["#44599c", "#c48fb2", "#ffd3a0"],
        foot="#f3dacd",
        road="#b3a3b4",
        roof=["#ffe8d2", "#cdb4cc"],
        wall=["#9a6a4a", "#5c4142"],
        trees=[("#24433f", "#6f7750", "#162c37"), ("#294a42", "#7d8056", "#1a313b"), ("#203c38", "#66704b", "#132732")],
        snowy=0.55,
        brush=0.10,
        treeshade=0.6,
        clouds=0.75,
        cloud=("#b183ab", "#ffd0a6"),
        frost=("#ffe4ca", "#b09cc4"),
        glint=(38, 20, -10),
    ),
    "simple-sunset": dict(
        lit="#fff0da",
        snow="#fbe3d1",
        shade="#cdbbd2",
        deep="#a99bc2",
        floor="#c3bfc0",
        far="#cfbdd0",
        farlit="#ffecd8",
        haze="#ecd2cb",
        sky=["#b7b4d6", "#e2c4cf", "#ffe2bd"],
        foot="#faeee3",
        road="#c4b5b4",
        roof=["#fff1e2", "#ddcbd2"],
        wall=["#b39c8f", "#8b7a83"],
        trees=[("#8c9c8a", "#a8ab8f", "#738380"), ("#96a591", "#b1b397", "#7b8a86")],
        snowy=0,
        brush=0,
        treeshade=0.24,
        clouds=0,
    ),
    "simple-night": dict(
        lit="#4a5d80",
        snow="#3e4f70",
        shade="#2c3a57",
        deep="#1f2a42",
        floor="#22323a",
        far="#2b3a56",
        farlit="#45577a",
        haze="#2b3954",
        sky=["#0f1729", "#18233c", "#2a3a58"],
        foot="#1e2940",
        road="#5a6881",
        roof=["#8b9ab5", "#66758f"],
        wall=["#525a6b", "#3a4151"],
        trees=[("#1b3035", "#25403f", "#14252b"), ("#1e353a", "#294645", "#16292f")],
        snowy=0,
        brush=0,
        treeshade=0.3,
        clouds=0,
        stars=0.35,
        lamp="#ffe4b0",
    ),
}


# The same pages with the snow gone: grass on the slopes, bare rock above the woods (`rock`, `rocklit`) and snow left only
# on the highest ground (`cap`). `grass` is what the ski runs are among the woods. Everything not named is the winter page's.
SUMMER = {
    "painted": dict(
        lit="#dfe39a",
        snow="#b3c873",
        shade="#6f9a58",
        deep="#3f6f52",
        grass="#c3d67c",
        floor="#4f7a4c",
        rock="#8f9088",
        rocklit="#d9d3c1",
        cap="#f5f8fb",
        far="#86a9b4",
        farlit="#cfdcc4",
        haze="#b4d0df",
        sky=["#2c7cc6", "#8ac4ec", "#e2f0f4"],
        foot="#cfdca6",
        road="#d9cdb0",
        roof=["#b5574a", "#8c4238"],
        wall=["#c79f74", "#7f5c44"],
        trees=[("#2a5c3c", "#5f9450", "#173c30"), ("#326544", "#74a55a", "#1c4434"), ("#235236", "#548a4a", "#14362c")],
    ),
    "simple": dict(
        lit="#eef2d2",
        snow="#e0eac0",
        shade="#c2d6a4",
        deep="#a6c191",
        grass="#e6eec6",
        floor="#b5cfa2",
        rock="#c9c8bf",
        rocklit="#ebe8de",
        cap="#ffffff",
        far="#c5d6d2",
        farlit="#eef2e4",
        haze="#dbe8ea",
        sky=["#cbe3f3", "#dfeef6", "#f3f9f8"],
        foot="#eef3dc",
        road="#d3cab4",
        roof=["#d59a8d", "#bd8276"],
        wall=["#c9b59d", "#a08d79"],
        trees=[("#7fac7c", "#97c08c", "#658f6a"), ("#8ab685", "#a3c995", "#6e9971")],
    ),
    "painted-night": dict(
        lit="#4f6b66",
        snow="#3a5550",
        shade="#22393c",
        deep="#12242c",
        grass="#48645a",
        floor="#152a2c",
        rock="#3a465c",
        rocklit="#66738c",
        cap="#8d9fc2",
        far="#263a55",
        farlit="#475d78",
        foot="#1a2c31",
        road="#5a6268",
        roof=["#5b4650", "#3f323d"],
    ),
    "simple-night": dict(
        lit="#41584f",
        snow="#374d47",
        shade="#28393b",
        deep="#1d2b31",
        grass="#40574b",
        floor="#20322f",
        rock="#3d475a",
        rocklit="#566074",
        cap="#76859f",
        foot="#1e2b30",
        road="#626a70",
        roof=["#6d5660", "#54434d"],
    ),
    "painted-sunset": dict(
        lit="#f6d283",
        snow="#cfb566",
        shade="#8a8558",
        deep="#565a56",
        grass="#dcc06c",
        floor="#5b6847",
        rock="#96808a",
        rocklit="#f0bf98",
        cap="#ffe0c6",
        foot="#e3cb95",
        road="#dcbf9a",
        roof=["#c0604a", "#8d4440"],
        trees=[("#334f36", "#8b8a48", "#1e3830"), ("#3b5839", "#9b944e", "#233f34"), ("#2d4832", "#7e8044", "#1a322b")],
    ),
    "simple-sunset": dict(
        lit="#faebc2",
        snow="#ecdcac",
        shade="#cdc29a",
        deep="#afaa92",
        grass="#f2e2b2",
        floor="#bfbd94",
        rock="#cbbcb8",
        rocklit="#f3dccb",
        cap="#fff2e6",
        foot="#f7ebcf",
        road="#dcc7ae",
        roof=["#dba08c", "#c08577"],
        trees=[("#96a57a", "#b5b985", "#7b8a6c"), ("#a1ae80", "#c0c18c", "#84926f")],
    ),
}
SUMMER = {style: {**st, **SUMMER[style], "snowy": 0, "eave": 0.12} for style, st in STYLES.items()}


def noise(shape, cell, rng):
    h, w = int(shape[0] / cell) + 3, int(shape[1] / cell) + 3
    a = Image.fromarray(rng.random((h, w)).astype(np.float32)).resize((int(w * cell), int(h * cell)), Image.BICUBIC)
    return np.asarray(a)[: shape[0], : shape[1]]


def fbm(shape, cell, rng, n=5):
    return sum(noise(shape, max(cell / 2**i, 1.5), rng) * 0.5**i for i in range(n)) / sum(0.5**i for i in range(n))


# Snow on a tree by day, and its shaded side.
FROST = ("#ecf4fb", "#b0cbe8")


def conifer(tall, colors, rng, snowy, frost):
    """One tree, drawn large and scaled down: boughs in tiers, lit from the left, some with snow on them."""
    H = 160
    w = int(H * 0.52)
    im = Image.new("RGBA", (w, H))
    d = ImageDraw.Draw(im)
    mid, lit, dark = [tuple(int(c) for c in rgb(c)) for c in colors]
    white, grey = [tuple(int(c) for c in rgb(c)) + (255,) for c in frost]
    cx = w / 2
    d.rectangle([cx - 3, H * 0.86, cx + 3, H - 1], fill=(66, 52, 50, 255))
    n = rng.integers(8, 11)
    lean = rng.uniform(-3, 3)
    for i in range(n, -1, -1):
        t = i / n
        y = H * (0.02 + 0.80 * t)
        r = w * 0.5 * (0.10 + 0.88 * t**0.85) * rng.uniform(0.86, 1.06)
        drop = H * (0.13 + 0.05 * t)
        x = cx + lean * (1 - t)
        L = [(x, y - H * 0.03)]
        k = 5
        for j in range(k + 1):
            q = -1 + 2 * j / k
            L.append((x + q * r, y + drop * (0.55 + 0.45 * abs(q)) + rng.uniform(-3, 3)))
            if j < k:
                L.append((x + (q + 1 / k) * r, y + drop * 0.62 + rng.uniform(-2, 2)))
        d.polygon(L, fill=mid + (255,))
        d.polygon(
            [(x, y), (x + r * 0.98, y + drop), (x + r * 0.45, y + drop * 0.7), (x + r * 0.1, y + drop * 0.95)],
            fill=dark + (255,),
        )
        d.polygon([(x, y), (x - r * 0.9, y + drop * 0.95), (x - r * 0.35, y + drop * 0.62)], fill=lit + (255,))
        if snowy and rng.random() < 0.35 + snowy * 0.6:
            d.polygon(
                [
                    (x, y - 2),
                    (x - r * 0.85, y + drop * 0.86),
                    (x - r * 0.5, y + drop * 0.62),
                    (x - r * 0.1, y + drop * 0.45),
                ],
                fill=white,
            )
            if rng.random() < 0.4:
                d.polygon(
                    [(x + r * 0.2, y + drop * 0.4), (x + r * 0.8, y + drop * 0.86), (x + r * 0.4, y + drop * 0.62)],
                    fill=grey,
                )
    return im.resize((max(3, round(w * tall / H)), max(4, round(tall))), Image.LANCZOS)


def mix(a, b, t):
    return a + (b - a) * t[..., None].astype(np.float32)


class Strokes:
    """Lines and shapes marked on the hill's own ground, to be read back wherever the page shows it."""

    def __init__(s, reach, cell):
        s.R, s.d = reach, cell
        s.image = Image.new("L", (int(2 * reach / cell),) * 2)
        s.draw = ImageDraw.Draw(s.image)

    def spot(s, a):
        return [((x + s.R) / s.d, (s.R - y) / s.d) for x, y in a[:, :2]]

    def line(s, a, wide):
        s.draw.line(s.spot(a), fill=255, width=max(1, round(wide / s.d)), joint="curve")

    def shape(s, a):
        s.draw.polygon(s.spot(a), fill=255)

    def raster(s, soft):
        return Raster(blur(np.asarray(s.image, np.float32) / 255, soft), -s.R, s.R, s.d)


class Ground:
    """What every pixel of a page shows: how far off, where on the hill, how lit and how wooded. One for all the styles."""

    def __init__(g, page):
        p, h, v = page, page.h, page.v
        g.p = p
        rows = np.interp((np.arange(p.hh) + 0.5) / p.SS, p.Gy[::-1], p.gy[::-1])
        idx = np.empty((p.hh, p.w), np.int32)
        for c in range(p.w):
            idx[::-1, c] = np.searchsorted(p.top[:, c], rows[::-1])
        g.sky = idx >= len(p.ss)
        i = np.clip(idx, 1, len(p.ss) - 1)
        col = np.arange(p.w)[None, :]
        a, b = p.y[i - 1, col], p.y[i, col]
        f = np.where(p.top[i - 1, col] == a, (rows[:, None] - a) / np.maximum(b - a, 1e-6), 1).clip(0, 1)
        g.s = (p.ss[i - 1] * (1 - f) + p.ss[i] * f).astype(np.float32)
        del f, a, b, i, idx
        e, n = v.en(g.s, p.xs[None, :].astype(np.float32) / v.P(g.s))
        g.e, g.n = e.astype(np.float32), n.astype(np.float32)

        # Light: from the upper left of the page, on ground smoothed as a brush would.
        def slope(r, soft):
            a = blur(r.a, soft / r.d)
            gy, gx = np.gradient(a, r.d)
            return Raster(gx, r.w, r.n, r.d), Raster(-gy, r.w, r.n, r.d)

        far = slope(h.land, 60)
        close = h.near.inside(g.e, g.n, h.extent * 0.12)

        def light(near):
            gx, gy = [near[q].at(g.e, g.n) * close + far[q].at(g.e, g.n) * (1 - close) for q in (0, 1)]
            E = v.E * 1.5
            across = (gx * v.r[0] + gy * v.r[1]) * E
            away = (gx * v.f[0] + gy * v.f[1]) * E
            sun = np.array([-0.72, -0.25, 0.64])
            sun /= np.linalg.norm(sun)
            return (-across * sun[0] - away * sun[1] + sun[2]) / np.sqrt(1 + across**2 + away**2)

        lit = light(slope(h.near, h.extent * 0.012)) * 0.62 + light(slope(h.near, h.extent * 0.003)) * 0.38
        q = np.quantile(lit[(~g.sky) & (g.s < v.L * 1.2)], [0.03, 0.5, 0.97])
        q = [min(q[0], q[1] - 0.22), q[1], max(q[2], q[1] + 0.13)]
        g.lit = np.interp(lit, q, [0.08, 0.66, 1]).astype(np.float32)

        # Run and lift cuts are kept clear in the woods, at least as wide as a line needs on the page.
        reach, cell = h.extent * 0.9, max(h.extent / 1200, 1.0)
        cuts, roads = Strokes(reach, cell), Strokes(reach, cell / 2)
        clear = max(26, 17 / p.k)
        if h.summer:
            for r in h.whole["runs"]:
                for q in r["parts"]:
                    cuts.line(h.local(q["line"]), clear * 0.45)
            meadow = Strokes(reach, cell)
            for r in h.whole["meadows"]:
                for q in r["parts"]:
                    meadow.line(h.local(q["line"]), clear * (0.55 if r["gladed"] else 1.2))
        for r in h.whole.get("meadows", h.whole["runs"]):
            for q in r["parts"]:
                cuts.line(h.local(q["line"]), clear * (0.55 if r["gladed"] else 1))
        for l in h.whole["lifts"]:
            cuts.line(h.local(l["line"]), clear * 0.6)
        ways, g.buildings = p.scenery()
        wide = max(ROAD_M, 4.5 / p.k)
        for a in ways:
            cuts.line(a, wide * 2.2)
            roads.line(a, wide)
        for a, _ in g.buildings:
            cuts.shape(a.mean(0) + (a - a.mean(0)) * 1.8)
        g.cuts = cuts.raster(1.5)
        g.edge = lambda e, n: g.cuts.inside(e, n, 50)
        if h.summer:
            g.open = meadow.raster(3).at(g.e, g.n) * g.edge(g.e, g.n)
            g.high = h.height(g.e, g.n) - h.treeline
        g.wood = h.woods(g.e, g.n, h.height(g.e, g.n)) * (1 - g.cuts.at(g.e, g.n) * g.edge(g.e, g.n))
        # The runs lit after dark, and the light that spills off them.
        lamps = Strokes(reach, cell)
        for r in h.whole["runs"]:
            for q in r["parts"]:
                if q.get("lit"):
                    lamps.line(h.local(q["line"]), clear * 0.7)
        g.lamp = lamps.raster(2).at(g.e, g.n) * g.edge(g.e, g.n)
        g.spill = lamps.raster(max(3, clear * 0.8 / cell)).at(g.e, g.n) * g.edge(g.e, g.n)
        g.road = roads.raster(1).at(g.e, g.n) * g.edge(g.e, g.n)
        g._trees()

    def _trees(g):
        """Where the trees stand: as many to the page's square inch wherever the woods are closed, however steep or far."""
        p, h, v, rng = g.p, g.p.h, g.p.v, np.random.default_rng(7)
        SS = p.SS
        tall = np.clip(18 * p.k * 0.55, 25, 64) * SS
        space = tall / (p.k * SS) * 0.27
        far = v.L * 3.2
        side = np.abs(p.xs).max() * (1 + far / v.D) * 1.02
        grid = []
        for lo, hi, step in ((-0.5 * v.L, v.L * 1.2, 1.0), (v.L * 1.2, far, 1.9)):
            sp = space * step
            s, u = np.meshgrid(np.arange(lo, hi, sp), np.arange(-side, side, sp), indexing="ij")
            s = s + rng.uniform(-0.5, 0.5, s.shape) * sp
            u = u + rng.uniform(-0.5, 0.5, u.shape) * sp
            grid.append((s.ravel(), u.ravel(), np.full(s.size, sp)))
        s, u, sp = [np.concatenate(q) for q in zip(*grid)]
        keep = np.abs(p.px(u * v.P(s)) - p.W / 2) < p.W / 2 + 30
        s, u, sp = s[keep], u[keep], sp[keep]
        e, n = v.en(s, u)
        z = h.height(e, n)
        x, y = v.xy(s, u, z)
        eps = space * 0.5
        up = v.xy(s + eps, u, h.height(*v.en(s + eps, u)))[1]
        area = np.abs(p.py(up) - p.py(y)) / eps * np.abs(p.px(x + eps) - p.px(x)) / eps * v.P(s) * SS * SS
        size = tall * (v.P(s) / v.P(v.L * 0.35)) ** 1.1 * rng.uniform(0.62, 1.28, s.size)
        cover = h.woods(e, n, z) * (1 - np.clip(g.cuts.at(e, n) * 1.6, 0, 1) * (g.edge(e, n) > 0))
        want = np.clip(cover * 1.3 - 0.22, 0, 1) ** 1.2 / (size * size * 0.30 * 0.42)
        take = rng.random(s.size) < want * area * sp * sp
        s, x, y, size = [q[take] for q in (s, x, y, size)]
        X, Y = p.px(x) * SS, p.py(y) * SS
        c = np.clip(X.astype(int), 0, p.w - 1)
        # The nearest ridge in front, on the page: a tree behind it shows only over it.
        lid = p.py(p.top[np.clip(np.searchsorted(p.ss, s) - 3, 0, len(p.ss) - 1), c]) * SS
        ok = (Y - size < lid - 2) & (Y > -5) & (Y - size < p.hh)
        # No tree stands in front of a run or a lift that can be seen.
        lines = Image.new("L", (p.w, p.hh))
        d = ImageDraw.Draw(lines)
        for a, wide in g._drawn():
            d.line(a, fill=255, width=wide * SS)
        lines = np.asarray(lines)
        for q in (0.3, 0.6, 0.85):
            ok &= lines[np.clip((Y - size * q).astype(int), 0, p.hh - 1), c] == 0
        order = np.argsort(-s[ok], kind="stable")
        g.trees = [q[ok][order] for q in (X, Y, size, lid, s)]

    def _drawn(g):
        """The runs and lifts as the page shows them, each stretch in sight on its own."""
        lines, _ = g.p.lines()
        for kind, wide in (("runs", 9), ("lifts", 7)):
            for item in lines[kind].values():
                for q in item["parts"] if kind == "runs" else [item]:
                    xy = np.array(q["xy"]).reshape(-1, 2) / 10 * g.p.SS
                    off = [0, *q.get("off", []), len(xy)]
                    if off[1] == 0:
                        off = off[1:]
                        spans = list(zip(off[1::2], off[2::2]))
                    else:
                        spans = list(zip(off[0::2], off[1::2]))
                    for a, b in spans:
                        if b - a > 1:
                            yield [tuple(t) for t in xy[a:b].tolist()], wide


def building(d, st, page, outline, high, dull):
    """One building at least large enough to see: walls round its outline, and deep snow on the roof."""
    p, h, v = page, page.h, page.v
    mid = outline.mean(0)
    span = max(np.ptp(outline[:, 0]), np.ptp(outline[:, 1]), 1)
    a = mid + (outline - mid) * np.clip(15 / (span * p.k), 1, 4)
    z = float(h.height(*mid[:, None])[0])
    x, y, _ = v.project(a[:, 0], a[:, 1], np.full(len(a), z))
    X, Y = p.px(x) * p.SS, p.py(y) * p.SS
    up = np.clip(high * p.k * v.E * 0.8, 6, 20) * p.SS
    snow = up * st.get("eave", 0.4)
    air = lambda q: tuple(int(c) for c in rgb(q) + (rgb(st["haze"]) - rgb(q)) * dull)
    lit, dark = [air(q) for q in st["wall"]]
    top, edge = [air(q) for q in st["roof"]]
    # The walls furthest up the page first, so the near ones cover them.
    for i in sorted(range(len(a)), key=lambda i: Y[i] + Y[(i + 1) % len(a)]):
        j = (i + 1) % len(a)
        x0, x1, y0, y1 = X[i], X[j], Y[i], Y[j]
        shaded = abs(y1 - y0) > abs(x1 - x0) * 0.2 and (y1 - y0) * (x1 - x0) < 0
        d.polygon([(x0, y0), (x1, y1), (x1, y1 - up), (x0, y0 - up)], fill=dark if shaded else lit)
        if "lamp" in st:
            wide = math.hypot(x1 - x0, y1 - y0)
            for k in range(n := int(wide / (up * 0.9))):
                a0, a1 = (k + 0.3) / n, (k + 0.7) / n
                if (i * 3 + k + int(mid[0])) % 4:  # not every room is in use
                    pane = [(a0, 0.25), (a1, 0.25), (a1, 0.7), (a0, 0.7)]
                    d.polygon(
                        [(x0 + (x1 - x0) * q, y0 + (y1 - y0) * q - up * r) for q, r in pane], fill=air(st["lamp"])
                    )
        d.polygon([(x0, y0 - up), (x1, y1 - up), (x1, y1 - up - snow), (x0, y0 - up - snow)], fill=edge)
    d.polygon([(q, r - up - snow) for q, r in zip(X, Y)], fill=top)


def paint(g, style):
    p, v, summer = g.p, g.p.v, g.p.h.summer
    st = (SUMMER if summer else STYLES)[style]
    w, hh, SS = p.w, p.hh, p.SS
    rng = np.random.default_rng(7)
    color = lambda key: rgb(st[key])
    lit = g.lit
    if st["brush"]:
        grain = Image.fromarray(rng.random((hh // 14, w // 3)).astype(np.float32)).resize((w, hh), Image.BICUBIC)
        lit = lit + (np.asarray(grain) - 0.5) * st["brush"] * 2 + (fbm((hh, w), 90, rng) - 0.5) * 0.35
        lit = lit.clip(0, 1)
    else:
        lit = np.round(lit * 4) / 4
    img = mix(color("deep"), color("shade"), (lit * 3).clip(0, 1))
    img = mix(img, color("snow"), (lit * 2.6 - 0.75).clip(0, 1))
    img = mix(img, color("lit"), (lit * 3 - 2).clip(0, 1))
    if summer:
        img = mix(img, mix(color("grass") * 0.7, color("grass"), lit), (g.open * 0.75).clip(0, 1))
        # Grass gives way to rock in patches rather than along one height, and the highest ground keeps its snow.
        patch = (fbm((hh, w), 46, rng) - 0.5) * 420
        img = mix(img, mix(color("rock") * 0.72, color("rocklit"), lit), ((g.high + patch) / 260).clip(0, 0.9))
        img = mix(img, mix(color("cap") * 0.8, color("cap"), lit), ((g.high - 520 + patch * 1.3) / 160).clip(0, 0.92))
    img = mix(img, mix(color("floor") * 0.72, color("floor"), lit), (g.wood * 1.7 - 0.75).clip(0, 0.62))
    img = mix(img, color("road"), (g.road * 0.9).clip(0, 1))
    if "lamp" in st:
        img = mix(img, color("lamp") * (0.72 + 0.28 * lit[..., None]), (g.lamp * 0.8).clip(0, 0.8))

    X, Y, size, lid, far = g.trees
    glow = lit[np.clip(Y.astype(int), 0, hh - 1), np.clip(X.astype(int), 0, w - 1)]
    glow = np.clip((glow + rng.uniform(-0.12, 0.12, glow.size)) * 5, 0, 4).astype(int)
    shade = Image.new("L", (w, hh))
    d = ImageDraw.Draw(shade)
    for x, y, t, l in zip(X, Y, size, lid):
        if y < l + 3:
            d.polygon([(x - t * 0.12, y - 1), (x + t * 0.95, y + t * 0.28 - 1), (x + t * 0.16, y + t * 0.07)], fill=255)
    shade = blur(np.asarray(shade, np.float32) / 255, 1.2 * SS)
    img = mix(img, color("deep") * 0.55 + color("shade") * 0.45, shade * st["treeshade"])

    # Air: everything further off goes to the colour of the horizon.
    away = np.clip(g.s - v.L * 1.05, 0, None)
    distant = mix(color("far"), color("farlit"), (lit * 1.5 - 0.25).clip(0, 1))
    img = mix(img, distant, np.clip(away / (v.L * 3), 0, 1) * 0.85)
    img = mix(img, color("haze"), ((1 - np.exp(-away / (v.D * 2.6))) * 0.72).clip(0, 0.8))

    t = np.linspace(0, 1, hh)[:, None]
    horizon = max(0.15, (g.sky.mean(1) > 0.02).nonzero()[0].max() / hh)
    t = np.clip(t / horizon, 0, 1)
    high, middle, low = [rgb(q) for q in st["sky"]]
    sky = np.where(
        t[..., None] < 0.6,
        high + (middle - high) * (t / 0.6)[..., None],
        middle + (low - middle) * ((t - 0.6) / 0.4)[..., None],
    ).astype(np.float32) * np.ones((1, w, 1), np.float32)
    if st["clouds"]:
        cloud = st.get("cloud", ("#b9d3ea", "#ffffff"))
        c = np.asarray(Image.fromarray(fbm((hh // 2, w // 5), 70, rng, 6)).resize((w, hh), Image.BICUBIC))
        under = np.roll(c, -10 * SS, 0)
        body = np.clip((c - 0.54) * 7, 0, 1) * st["clouds"] * (1 - 0.35 * t) * np.clip(t * 5 - 0.3, 0, 1)
        sky = mix(sky, mix(rgb(cloud[0]), rgb(cloud[1]), np.clip((c - under) * 9 + 0.75, 0, 1)), body)
    if "stars" in st:
        n = int(w * hh / SS**2 / 2600)
        x, y, bright = rng.integers(0, w - 1, n), rng.integers(0, hh - 1, n), rng.random(n) ** 3
        shine = (0.25 + 0.75 * bright) * st["stars"] * (1 - t[y, 0]).clip(0, 1) ** 0.5
        for k in range(SS):
            for j in range(SS):
                sky[np.minimum(y + k, hh - 1), np.minimum(x + j, w - 1)] += (rgb("#dfe9ff") * shine[:, None]).astype(
                    np.float32
                )
    img = np.where(g.sky[..., None], sky, img)
    im = Image.fromarray(img.clip(0, 255).astype(np.uint8))
    del img, sky, shade, distant, away

    # Trees and buildings from the back to the front.
    houses = []
    d = ImageDraw.Draw(im)
    for outline, tall in g.buildings:
        mid = np.array([[*outline.mean(0), 0]])
        mid[0, 2] = p.h.height(mid[:, 0], mid[:, 1])[0]
        x, y, s, ok = [q[0] for q in p.place(mid)]
        if ok and 0 < x < p.W and 0 < y < p.H and s < v.L * 1.6:
            houses.append((s, outline, tall, float(np.clip(s / (v.L * 1.6), 0, 1)) * 0.45))
    houses.sort(key=lambda q: q[0])
    sprites = {}
    for j, (x, y, tall, l, s, k) in enumerate(zip(X, Y, size, lid, far, glow, strict=True)):
        while houses and houses[-1][0] >= s:
            building(d, st, p, *houses.pop()[1:])
        dull = min(5, int((1 - math.exp(-max(0, s - v.L * 1.05) / (v.D * 2.6))) * 8))
        key = (j % 11, int(round(tall / 3) * 3), dull, int(k))
        tree = sprites.get(key)
        if tree is None:
            snowy = st["snowy"] if key[0] % 3 else 0
            colors = st["trees"][key[0] % len(st["trees"])]
            tree = conifer(key[1], colors, np.random.default_rng(key[0]), snowy, st.get("frost", FROST))
            a = np.asarray(tree, np.float32).copy()
            if st["brush"]:
                q = k / 4
                a[..., :3] = (
                    a[..., :3] * (0.80 + 0.38 * q)
                    + rgb("#040e22") * (1 - q)
                    + np.array(st.get("glint", (20, 16, -6))) * q * q
                )
            a[..., :3] += (color("haze") - a[..., :3]) * dull / 8
            tree = sprites[key] = Image.fromarray(a.clip(0, 255).astype(np.uint8))
        x0, y0 = int(x - tree.width / 2), int(y - tree.height * 0.95)
        if y0 + tree.height > l + 3:
            if l - y0 < 2:
                continue
            tree = tree.crop((0, 0, tree.width, int(l - y0) + 1))
        im.paste(tree, (x0, y0), tree)
    while houses:
        building(d, st, p, *houses.pop()[1:])

    if "lamp" in st:  # over the trees too, which stand in the light's edge
        near = (1 - np.clip(g.s / (v.L * 2), 0, 1)) * ~g.sky
        im = np.asarray(im, np.float32) + (g.spill * near * 0.32)[..., None].astype(np.float32) * color("lamp")
        im = Image.fromarray(im.clip(0, 255).astype(np.uint8))
    im = np.asarray(im.resize((p.W, p.H), Image.LANCZOS), np.float32)
    t = np.linspace(0, 1, p.H)[:, None]
    foot = np.clip((t - 0.93) / 0.07, 0, 1) ** 1.5 * np.ones((1, p.W))
    head = np.clip((0.03 - t) / 0.03, 0, 1) * np.ones((1, p.W))
    im = mix(mix(im, color("foot"), foot), high, head)
    return Image.fromarray(im.clip(0, 255).astype(np.uint8))
