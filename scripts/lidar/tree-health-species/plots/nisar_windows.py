"""Read small windows of NISAR L-band HH/HV round the Prince George plots, several 2026 passes, without downloading the files."""

import workdir  # noqa: F401  moves to TREE_WORK
import json
import glob
import time
import urllib.request
import requests
import io
import numpy as np
import h5py
from concurrent.futures import ThreadPoolExecutor
from pyproj import Transformer
from shapely.geometry import Polygon, Point


class RF(io.RawIOBase):

    def __init__(s, u):
        s.s = requests.Session()
        r = s.s.get(u, headers={"Range": "bytes=0-0"}, timeout=60)
        r.raise_for_status()
        s.src = u
        s.u = r.url
        s.n = int(r.headers["Content-Range"].split("/")[1])
        s.p = 0
        s.c = {}
        s.B = 1 << 20

    def readable(s):
        return True

    def seekable(s):
        return True

    def tell(s):
        return s.p

    def seek(s, o, w=0):
        s.p = o if w == 0 else s.p + o if w == 1 else s.n + o
        return s.p

    def blk(s, i):
        if i not in s.c:
            for k in range(4):
                try:
                    r = s.s.get(
                        s.u if k == 0 else s.src,
                        headers={"Range": f"bytes={i * s.B}-{min(s.n, (i + 1) * s.B) - 1}"},
                        timeout=60,
                    )
                    r.raise_for_status()
                    s.c[i] = r.content
                    break
                except Exception as e:
                    time.sleep(1 + k)
                    if k == 3:
                        raise
        return s.c[i]

    def readinto(s, b):
        n = min(len(b), s.n - s.p)
        o = 0
        while o < n:
            i, j = divmod(s.p, s.B)
            d = s.blk(i)[j : j + n - o]
            b[o : o + len(d)] = d
            o += len(d)
            s.p += len(d)
        return n


P = [json.load(open(f)) for f in sorted(glob.glob("field/*.json"))]
P = [p for p in P if "Prince George" in p["tsa"]]


def one(a):
    t, u, poly = a
    t0 = time.time()
    S = [p for p in P if poly.contains(Point(p["lon"], p["lat"]))]
    if not S:
        return []
    f = RF(u)
    h = h5py.File(f, "r")
    g = h["science/LSAR/GCOV/grids/frequencyA"]
    x, y = (g["xCoordinates"][:], g["yCoordinates"][:])
    e = int(np.asarray(g["projection"][()]))
    tr = Transformer.from_crs(4326, e, always_xy=True)
    O = []
    dx = abs(x[1] - x[0])
    k = max(1, int(round(20 / dx)))
    for p in S:
        X, Y = tr.transform(p["lon"], p["lat"])
        c, r = (np.abs(x - X).argmin(), np.abs(y - Y).argmin())
        if min(c, r) < k or c > len(x) - k - 1 or r > len(y) - k - 1:
            continue
        q = {b: g[b][r - k : r + k + 1, c - k : c + k + 1] for b in ("HHHH", "HVHV")}
        if all((np.isfinite(v).mean() > 0.8 for v in q.values())):
            O.append((p["site"], t, float(dx), float(np.nanmean(q["HHHH"])), float(np.nanmean(q["HVHV"]))))
    print(t[16:60], "posting", dx, "plots", len(O), "MB read", len(f.c), round(time.time() - t0), "s", flush=True)
    return O


if __name__ == "__main__":
    G = []
    for sn, t in (("NISAR_L2_GCOV_PROVISIONAL_V1", "2026-07-01T00:00:00Z,2026-08-31T00:00:00Z"),):
        for pt in ("-122.8,53.9", "-124.5,54.5", "-121.5,53.3", "-123,55.2"):
            E = json.load(
                urllib.request.urlopen(
                    f"https://cmr.earthdata.nasa.gov/search/granules.json?provider=ASF&short_name={sn}&point={pt}&temporal={t}&page_size=100",
                    timeout=60,
                )
            )["feed"]["entry"]
            for e in E:
                q = [float(v) for v in e["polygons"][0][0].split()]
                G.append(
                    (
                        e["title"],
                        [l["href"] for l in e["links"] if l["href"].startswith("https") and l["href"].endswith(".h5")][
                            0
                        ],
                        Polygon(list(zip(q[1::2], q[::2]))),
                    )
                )
    G = list({g[0]: g for g in G}.values())
    G = [(g, sum((g[2].contains(Point(p["lon"], p["lat"])) for p in P))) for g in G]
    G = [g for g, n in sorted(G, key=lambda a: -a[1]) if n >= 4]
    tk = {}
    for g in G:
        tk.setdefault(g[0].split("_")[5:8].__str__() + g[0].split("_")[8], []).append(g)
    G = [g for v in tk.values() for g in v[:3]]
    print(len(P), "plots", len(G), "scenes to read", {k: len(v) for k, v in tk.items()}, flush=True)
    with ThreadPoolExecutor(1) as _:
        pass
    import multiprocessing as mp

    with mp.Pool(8) as pool:
        R = [r for q in pool.imap_unordered(one, G) for r in q]
    json.dump(R, open("nisar.json", "w"))
