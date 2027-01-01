"""Re-evaluate identical anchor cells as adjacent survey sheets are added."""

import gzip
import json
import time
import sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.spatial import cKDTree
from terrain import (
    output,
    product,
    read,
    save,
    sites,
    load,
    route,
    project,
    raster,
)


def check(i):
    path = output / f"water-{i}.json"
    if path.exists():
        return
    start = time.perf_counter()
    p = product(i)
    meta = read(p / "summary.json")
    b, c, g, added = load(i, 1000)
    h, w = c.shape
    base, _, _, _ = load(i)
    valid = np.isfinite(base)
    assert valid.sum() == meta["valid"]
    assert np.array_equal(base[valid], b[1000 : 1000 + h, 1000 : 1000 + w][valid])
    lines = json.loads(gzip.decompress((p / "streams-1ha.geojson.gz").read_bytes()))[
        "features"
    ]
    anchors = []
    old = []
    areas = []

    def ij(xy):
        x, y = project(*xy)
        return int(g.f - y), int(x - g.c)

    for f in lines:
        a = f["properties"]
        xy = f["geometry"]["coordinates"]
        k = -2 if a["areaHa"] != a["ownHa"] else -1
        anchors.append(ij(xy[k]))
        old.append(bool(a["limited"]))
        areas.append(round(10000 * a["ownHa"]))
    old = np.array(old, dtype=bool)
    assert old.sum() == meta["edge"]
    pts = read(p / "crossings.geojson")["features"]
    coords = [ij(f["geometry"]["coordinates"]) for f in pts]
    ref = np.argwhere(raster(i, g, valid))
    d = {
        "area": i,
        "extra": added,
        "read": time.perf_counter() - start,
        "anchors": len(old),
        "limited": int(old.sum()),
        "crossings": len(pts),
        "stages": [],
    }

    def values(a, pairs):
        return a[tuple(np.array(pairs, dtype=int).reshape(-1, 2).T)]

    previous = None
    for r in [0, 500, 1000]:
        margin = 1000 - r
        z = (
            base
            if r == 0
            else b[margin : margin + h + 2 * r, margin : margin + w + 2 * r]
        )
        t = time.perf_counter()
        a, lim = route(z)
        seconds = time.perf_counter() - t
        a = a[r : r + h, r : r + w].copy()
        lim = lim[r : r + h, r : r + w].astype(bool)
        own = values(a, anchors)
        edge = values(lim, anchors)
        ca = values(a, coords)
        cl = values(lim, coords)
        if r == 0:
            assert np.array_equal(own, areas) and np.array_equal(edge, old)
            orig = ca
            first = a
            assert np.array_equal(ca, [round(1e4 * f["properties"]["ha"]) for f in pts])
        active = own >= 10000
        mask = (a >= 10000) & valid
        hits = (cKDTree(np.argwhere(mask)).query(ref)[0] <= 20).sum()
        d["stages"].append(
            dict(
                radius=r,
                seconds=seconds,
                terrain=np.isfinite(z).sum(),
                edge=edge.sum(),
                resolved=(old & ~edge & active).sum(),
                new=(~old & edge & active).sum(),
                lost=(~active).sum(),
                still=(active & edge).sum(),
                changed10=(
                    np.abs(own.astype(float) - areas) > 0.1 * np.array(areas)
                ).sum(),
                same=(own == areas).sum(),
                n=mask.sum(),
                mapped=len(ref),
                matched=hits,
                cross_edge=cl.sum(),
                cross_lost=(ca < 10000).sum(),
                cross_changed=(np.abs(ca.astype(float) - orig) > 0.1 * orig).sum(),
                flip=((mask != (first >= 10000)) & valid).sum(),
                stable=0 if previous is None else (previous == own).sum(),
            )
        )
        previous = own
    for f, x, e in zip(pts, ca, cl):
        f["properties"].update(
            context_ha=x / 10000,
            context_edge=bool(e),
            context_retained=bool(x >= 10000),
            area_id=i,
        )
    save(output / f"contacts-{i}.geojson", dict(type="FeatureCollection", features=pts))
    save(path, d)
    print(
        i,
        added,
        len(old),
        int(old.sum()),
        int(edge.sum()),
        round(time.perf_counter() - start, 1),
        flush=True,
    )


if __name__ == "__main__":
    start = time.perf_counter()
    with ProcessPoolExecutor(2) as pool:
        tasks = [pool.submit(check, i) for i in sites()[: int(sys.argv[1])]]
        for f in tasks:
            f.result()
    print("wall", time.perf_counter() - start)
