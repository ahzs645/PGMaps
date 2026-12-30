"""Ground, woods and lines of one hill, in metres round its middle (east, north)."""

import json
import math
import struct
import urllib.error
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
GAME = ROOT / "vendor/hart-ski-hill"
DATA = ROOT / "src/pages/dev-ski-hills/data"
CACHE = ROOT / "tmp/ski-hills/trail-map-tiles"
MERC = 40_075_016.7
TREELINE_M = 1750


def mx(l):
    return (np.asarray(l) + 180) / 360


def my(a):
    return (1 - np.arcsinh(np.tan(np.radians(a))) / math.pi) / 2


class Raster:
    """A north-up grid in the hill's metres. `at` is bilinear, clamped to the edge."""

    def __init__(s, a, west, north, step):
        s.a = a.astype(np.float32)
        s.w = west
        s.n = north
        s.d = step

    def rc(s, e, n):
        return (e - s.w) / s.d - 0.5, (s.n - n) / s.d - 0.5

    def at(s, e, n):
        c, r = s.rc(e, n)
        h, w = s.a.shape[:2]
        c = np.clip(c, 0, w - 1.001)
        r = np.clip(r, 0, h - 1.001)
        i = c.astype(np.int32)
        j = r.astype(np.int32)
        fc = (c - i).astype(np.float32)
        fr = (r - j).astype(np.float32)
        f = s.a.reshape(-1)
        k = j * w + i
        return (f[k] * (1 - fc) + f[k + 1] * fc) * (1 - fr) + (f[k + w] * (1 - fc) + f[k + w + 1] * fc) * fr

    def inside(s, e, n, fade):
        """1 well inside, 0 at the edge."""
        c, r = s.rc(e, n)
        h, w = s.a.shape[:2]
        return np.clip(np.minimum(np.minimum(c, w - c), np.minimum(r, h - r)) * s.d / fade, 0, 1)


def blur(a, r):
    """Three box passes: near enough to a Gaussian."""
    r = int(round(r))
    if r < 1:
        return a
    for ax in (0, 1):
        for _ in range(3):
            p = (
                np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in range(2)], mode="edge")
                .astype(np.float64)
                .cumsum(ax)
            )
            a = (
                (np.take(p, range(2 * r + 1, p.shape[ax]), ax) - np.take(p, range(0, p.shape[ax] - 2 * r - 1), ax))
                / (2 * r + 1)
            ).astype(np.float32)
    return a


def tile(z, x, y):
    CACHE.mkdir(parents=True, exist_ok=True)
    p = CACHE / f"{z}-{x}-{y}.webp"
    if not p.exists():
        q = urllib.request.Request(
            f"https://tiles.mapterhorn.com/{z}/{x}/{y}.webp", headers={"User-Agent": "ski-trail-map"}
        )
        p.write_bytes(urllib.request.urlopen(q, timeout=30).read())
    a = np.asarray(Image.open(p).convert("RGB"), np.float32)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def in_summer(d):
    """The hill with its summer trails for runs. The ski runs stay as `meadows`: clear of trees whatever the season."""
    summer = json.loads((DATA / f"{d['id']}-summer.json").read_text())
    d = {k: v for k, v in d.items() if k != "floodlights"}
    return {**d, "osmDate": summer["osmDate"], "runs": summer["trails"], "areas": [], "meadows": d["runs"]}


class Hill:
    def __init__(h, name, only=None, summer=False):
        d = json.loads((DATA / f"{name}.json").read_text())
        h.whole = d = in_summer(d) if summer else d
        h.id = name
        h.summer = summer
        if summer and not only:  # the whole hill's page shows the slopes as well as the trails
            d = {**d, "runs": d["meadows"] + d["runs"]}
        if only:  # these runs alone choose the view
            d = {**d, "runs": [r for r in d["runs"] if r["id"] in only], "lifts": []}
        h.d = d
        pts = [p for r in d["runs"] for q in r["parts"] for p in q["line"]] + [p for l in d["lifts"] for p in l["line"]]
        a = np.array(pts)
        h.lng = (a[:, 0].min() + a[:, 0].max()) / 2
        h.lat = (a[:, 1].min() + a[:, 1].max()) / 2
        h.m = MERC * math.cos(math.radians(h.lat))
        h.ox = float(mx(h.lng))
        h.oy = float(my(h.lat))
        h.pts = h.local(a)
        h.extent = float(max(np.ptp(h.pts[:, 0]), np.ptp(h.pts[:, 1])))
        h.z0 = float(a[:, 2].min())
        h.z1 = float(a[:, 2].max())
        h.near = h._near()
        h.land = h._land()
        h.cover = h._cover()

    def local(h, ll):
        a = np.asarray(ll, float)
        return np.column_stack(
            [(mx(a[:, 0]) - h.ox) * h.m, (h.oy - my(a[:, 1])) * h.m, a[:, 2] if a.shape[1] > 2 else np.zeros(len(a))]
        )

    def _near(h):
        half = max(h.extent * 1.15, 1500) / h.m if h.d["lifts"] else h.extent * 1.4 / h.m
        want = h.extent / 1500
        z = min(16, max(12, round(math.log2(h.m / 512 / want))))
        while True:
            n = 2**z
            x0, x1 = int((h.ox - half) * n), int((h.ox + half) * n)
            y0, y1 = int((h.oy - half) * n), int((h.oy + half) * n)
            try:
                with ThreadPoolExecutor(12) as ex:
                    t = list(
                        ex.map(lambda q: tile(z, *q), [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)])
                    )
                break
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise
                z -= 1
        w = x1 - x0 + 1
        a = np.vstack([np.hstack(t[i * w : (i + 1) * w]) for i in range(y1 - y0 + 1)])
        h.zoom = z
        return Raster(a, (x0 / n - h.ox) * h.m, (h.oy - y0 / n) * h.m, h.m / n / 512)

    def _land(h):
        raw = (DATA / f"{h.id}-land.bin").read_bytes()
        _, z, l, t, c, r = struct.unpack("<6i", raw[:24])
        p = np.frombuffer(zlib.decompress(raw[24:]), np.uint8)
        half = r * c * 65536
        g = p[:half].astype(np.int32) | (p[half:].astype(np.int32) << 8)
        g = ((g >> 1) ^ -(g & 1)).reshape(r * 256, c * 256)
        a = np.cumsum(np.cumsum(g, 0), 1)
        n = 2**z
        return Raster(a, (l / n - h.ox) * h.m, (h.oy - t / n) * h.m, h.m / n / 256)

    def _cover(h):
        w, s, e, n = struct.unpack("<4d", (DATA / f"{h.id}-trees.bin").read_bytes()[32:64])
        im = Image.open(DATA / f"{h.id}-cover.webp").convert("L")
        W = (mx(e) - mx(w)) * h.m
        d = W / im.width
        H = (my(s) - my(n)) * h.m
        im = im.resize((im.width, int(round(H / d))), Image.BILINEAR)
        c = Raster(np.asarray(im, np.float32) / 255, (float(mx(w)) - h.ox) * h.m, (h.oy - float(my(n))) * h.m, d)
        # What the woods do outside the picture: this hill's own mean cover at each height.
        r, q = np.mgrid[0 : c.a.shape[0] : 3, 0 : c.a.shape[1] : 3]
        z = h.height(c.w + (q + 0.5) * d, c.n - (r + 0.5) * d)
        v = c.a[::3, ::3]
        edge = np.linspace(z.min(), z.max(), 26)
        b = np.clip(np.digitize(z, edge) - 1, 0, 24)
        cnt = np.bincount(b.ravel(), minlength=25)
        s_ = np.bincount(b.ravel(), v.ravel(), minlength=25)
        ok = cnt > 200
        mid = (edge[1:] + edge[:-1]) / 2
        h.byheight = (mid[ok], (s_ / np.maximum(cnt, 1))[ok])
        # Where the woods give out on this hill's own cover, going up; else about where they do in the central Interior.
        thick = h.byheight[1] > 0.25
        h.treeline = float(h.byheight[0][thick][-1]) if thick.any() and not thick[-1] else TREELINE_M
        return c

    def height(h, e, n):
        f = h.near.inside(e, n, h.extent * 0.12)
        return h.near.at(e, n) * f + h.land.at(e, n) * (1 - f)

    def woods(h, e, n, z):
        f = h.cover.inside(e, n, h.extent * 0.1)
        o = np.interp(z, h.byheight[0], h.byheight[1])
        # Above the picture's heights the woods thin out to nothing over 250 m.
        top = h.byheight[0][-1]
        o = o * np.clip(1 - (z - top) / 250, 0, 1)
        return h.cover.at(e, n) * f + o * (1 - f)
