"""Where a hill falls on the page: the view, and every run, lift, area, road and building placed on it."""

import json
import math

import numpy as np

from ground import GAME, ROOT, Hill, blur
from view import choose, crest, every, seen, silhouette, slices

ROADS = {"primary", "secondary", "tertiary", "unclassified", "residential", "service"}
STEP_PX = 8  # between the points kept of a line
ISLAND_PX = 16  # a shorter piece of a line, seen or hidden, is not worth a break
GRAZE_PX = 24  # less than the smallest tree painted near the hill


def crowded_more(vals, k, at, page0, down):
    """The painter's licence: more page where the runs are crowded, less where there are only woods.

    Done across and up the page each on its own, so what hides what does not change.
    """
    lo, hi = vals.min(), vals.max()
    span = hi - lo
    g = np.linspace(lo - 6 * span, hi + 30 * span, 72001)
    dx = g[1] - g[0]
    count = np.histogram(vals, np.r_[g - dx / 2, g[-1] + dx / 2])[0].astype(np.float32)
    count = blur(np.repeat(count[None], 3, 0), span * 0.055 / dx)[1]
    inside = (g >= lo) & (g <= hi)
    r = np.clip((count / count[inside].mean() + 0.25) ** 0.42, 0.62, 1.7)
    r = blur(np.repeat(r[None], 3, 0), span * 0.03 / dx)[1]
    r[g < lo - 0.12 * span] = r[np.searchsorted(g, lo - 0.12 * span)]
    r[g > hi + 0.12 * span] = r[np.searchsorted(g, hi + 0.12 * span)]
    r /= r[inside].mean()
    page = np.concatenate([[0], np.cumsum((r[1:] + r[:-1]) / 2 * dx)]) * k
    page -= np.interp(at, g, page)
    return g, (page0 - page if down else page0 + page)


def grazing(ok, under):
    """Keeps a line in view where it only grazes a crest, never GRAZE_PX under it: a boundary along a ridge stays whole."""
    ok = ok.copy()
    edge = np.flatnonzero(np.diff(np.r_[True, ok, True]))
    for a, b in zip(edge[::2], edge[1::2]):
        if under[a:b].max() < GRAZE_PX:
            ok[a:b] = True
    return ok


def tidy(ok, x, y):
    """Leaves no scrap of a line, seen or hidden, shorter than ISLAND_PX."""
    ok = ok.copy()
    step = np.r_[0, np.hypot(np.diff(x), np.diff(y))]
    for want in (False, True):  # close the short gaps first, then drop what is still a scrap
        edge = np.flatnonzero(np.diff(ok)) + 1
        for a, b in zip(np.r_[0, edge], np.r_[edge, len(ok)]):
            if ok[a] == want and (b - a) < len(ok) and step[a:b].sum() < ISLAND_PX:
                ok[a:b] = not want
    return ok


class Page:
    """One picture's layout. `only` chooses the view by those runs alone, for a closer second picture."""

    def __init__(p, name, only=None, width=2400, most=1130, summer=False):
        h = p.h = Hill(name, only, summer)
        v = p.v = choose(h)
        p.closer = only is not None
        p.W = width
        step = h.extent / 500
        runs = [every(h.local(q["line"]), step) for r in h.d["runs"] for q in r["parts"]]
        lifts = [every(h.local(l["line"]), step) for l in h.d["lifts"]]
        flat = [v.project(*a.T) for a in runs + lifts]
        x = np.concatenate([q[0] for q in flat])
        y = np.concatenate([q[1] for q in flat])
        # Pixels to a metre: the hill fills the width, or the height when it is narrow.
        p.k = min(width * 0.86 / np.ptp(x), most / np.ptp(y))
        p.H = int(np.clip(np.ptp(y) * p.k * 1.42, most * 1.1, most * 1.43))

        cols = np.linspace(x.min(), x.max(), 500)
        deep = slices(v, 500, 2, v.L)[:-2]
        ridge = silhouette(v, cols, deep)[1]
        p.slack = h.extent * 0.004
        vis = [(q[0], q[1], seen(v, *q, cols, deep, ridge, p.slack)) for q in flat[: len(runs)]]
        vx, vy = [np.concatenate([q[c][q[2]] for q in vis]) for c in (0, 1)]
        p.gx, p.Gx = crowded_more(vx, p.k, (x.min() + x.max()) / 2, width / 2, False)
        p.Gx += width / 2 - (p.px(vx.min()) + p.px(vx.max())) / 2
        p.gy, p.Gy = crowded_more(vy, p.k, y.min(), p.H * 0.90, True)

        # The ground at twice the page's pixels: for every column, the height of each slice further off.
        p.SS = 2
        p.w, p.hh = width * p.SS, p.H * p.SS
        p.xs = np.interp((np.arange(p.w) + 0.5) / p.SS, p.Gx, p.gx)
        p.ss = slices(v, 2600, 1300)
        p.y, p.top = silhouette(v, p.xs, p.ss)

    def px(p, x):
        return np.interp(x, p.gx, p.Gx)

    def py(p, y):
        return np.interp(y, p.gy, p.Gy)

    def place(p, a):
        """Page x and y of places in the hill's metres, how far under the crest in front of them, and if they can be seen."""
        x, y, s = p.v.project(*a.T)
        top = crest(x, s, p.xs, p.ss, p.top)
        return p.px(x), p.py(y), p.py(y) - p.py(top), y >= top - p.slack

    def laid(p, lnglat, step):
        """A line at even steps on the painted ground. Its own heights are true only at its corners: between them it would
        sink under a rise in finer ground and count as hidden."""
        a = every(p.h.local(lnglat), step)
        a[:, 2] = p.h.height(a[:, 0], a[:, 1])
        return a

    def line(p, lnglat, straight=False):
        """A line's points at even steps along the ground, in tenths of a pixel, and the stretches that are hidden."""
        step = p.h.extent / 1500
        a = every(p.h.local(lnglat), step) if straight else p.laid(lnglat, step)
        x, y, under, ok = p.place(a)
        ok = grazing(ok, under)
        if straight:
            x, y = np.linspace(x[0], x[-1], len(x)), np.linspace(y[0], y[-1], len(y))
        n = max(2, int(np.hypot(np.diff(x), np.diff(y)).sum() / STEP_PX) + 1)
        t = np.linspace(0, len(x) - 1, n)
        whole = np.arange(len(x))
        x, y = np.interp(t, whole, x), np.interp(t, whole, y)
        ok = ok[np.round(t).astype(int)]
        frame = (x > 0) & (x < p.W) & (y > 0) & (y < p.H)
        ok = tidy(ok & frame, x, y)
        edge = np.flatnonzero(np.diff(np.r_[True, ok, True]))
        out = dict(xy=np.round(np.column_stack([x, y]) * 10).astype(int).ravel().tolist())
        if len(edge):
            out["off"] = edge.tolist()
        return out, ok, a

    def lines(p):
        """Everything the page draws over the picture, by its id in the hill's file."""
        hill = p.h.whole
        runs, seen_of = {}, {}
        for r in hill["runs"]:
            parts = [p.line(q["line"]) for q in r["parts"]]
            shown = np.concatenate([q[1] for q in parts])
            seen_of[r["id"]] = float(shown.mean())
            if p.closer and shown.mean() < 0.25:
                continue
            runs[r["id"]] = dict(parts=[q[0] for q in parts])
            if r["profile"]:
                runs[r["id"]]["profile"] = p.line(r["profile"])[0]
        lifts = {}
        for l in hill["lifts"]:
            out, ok, _ = p.line(l["line"], straight=True)
            if not p.closer or ok.mean() > 0.25:
                lifts[l["id"]] = out
        areas = {}
        for a in hill["areas"]:
            rings = [p.line(q[0] + q[0][:1]) for q in a["polygons"]]
            if np.concatenate([q[1] for q in rings]).mean() > 0.5:
                areas[a["id"]] = [q[0]["xy"] for q in rings]
        out = dict(runs=runs, lifts=lifts, areas=areas)
        if not hill.get("approximateExtent"):
            out["boundary"] = p.line(hill["boundary"])[0]
        return out, seen_of

    def spot(p, at, aside=60, above=40, below=30):
        """Where a place on the ground falls on the page, in tenths of a pixel, or None out of sight or by its edges."""
        a = p.h.local([at])
        a[:, 2] = p.h.height(a[:, 0], a[:, 1])
        x, y, under, ok = [q[0] for q in p.place(a)]
        if (ok or under < GRAZE_PX) and aside < x < p.W - aside and above < y < p.H - below:
            return [round(float(x) * 10), round(float(y) * 10)]
        return None

    def places(p):
        """Where the named peaks and places in sight stand on the page."""
        found = {place["id"]: p.spot(place["at"]) for place in p.h.whole.get("places", [])}
        return {key: at for key, at in found.items() if at}

    def floodlights(p):
        """Where each lamp post stands on the page, in the order of the hill's file: None for one out of sight."""
        return [p.spot(post["at"], 0, 0, 0) for post in p.h.whole.get("floodlights", {}).get("posts", [])]

    def unclear(p):
        """Runs this page does not show: those mostly hidden, and those that cannot be told apart where four or more meet."""
        if not p.h.whole["runs"]:
            return []
        ids, world, page, ok = [], [], [], []
        for r in p.h.whole["runs"]:
            for q in r["parts"]:
                a = p.laid(q["line"], p.h.extent / 170)
                x, y, _, s = p.place(a)
                ids += [r["id"]] * len(a)
                world.append(a[:, :2])
                page.append(np.column_stack([x, y]))
                ok.append(s)
        ids, world, page, ok = np.array(ids), np.vstack(world), np.vstack(page), np.concatenate(ok)
        room = np.array([np.hypot(*(page[ids != i] - q).T).min() for q, i in zip(page, ids)])
        clear = np.minimum(room, 20) / 20 * ok
        bad = [i for i in dict.fromkeys(ids.tolist()) if np.median(clear[ids == i]) < 0.5]
        mid = {i: world[ids == i].mean(0) for i in bad}
        near = [[j for j in bad if math.hypot(*(mid[i] - mid[j])) < p.h.extent * 0.15] for i in bad]
        group = max(near, key=len, default=[])
        hidden = {i for i in mid if ok[ids == i].mean() < 1 / 3}
        together = hidden | set(group if len(group) >= 4 else [])
        return [i for i in dict.fromkeys(ids.tolist()) if i in together]

    def scenery(p):
        """Roads as lines and buildings as outlines, in the hill's metres. From the ride package, so OpenStreetMap's."""
        packages = json.loads((ROOT / "scripts/ski-hills/hills.json").read_text())
        if p.h.id not in packages:  # Nordic trail maps have no downhill ride package.
            return [], []
        folder = GAME / "public/hills" / packages[p.h.id]["package"]
        read = lambda name: json.loads((folder / f"{name}.geojson").read_text())["features"]
        parts = lambda g: g["coordinates"] if g["type"].startswith("Multi") else [g["coordinates"]]
        roads = [
            p.h.local(line)
            for f in read("roads")
            if f["properties"]["highway"] in ROADS
            for line in parts(f["geometry"])
        ]
        buildings = [
            (p.h.local(rings[0])[:, :2], f["properties"].get("heightM") or 5)
            for f in read("buildings")
            for rings in parts(f["geometry"])
        ]
        return roads, buildings
