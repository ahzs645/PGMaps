"""Check the original sheets, reroute with the matched halo and index field evidence."""

import csv
import gzip
import json
import os
import struct
import subprocess
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from time import perf_counter

import numpy as np
import shapely as sh
import terrain as t
from shapely.ops import transform

pilot = Path("..").resolve()
scratch = Path(os.environ["trial"])
t.lab = pilot
# Use terrain.load only. Its default output folder is not used.
with Path("pairs.csv").open() as f:
    manifest = {int(i): {a, b} for i, a, b in list(csv.reader(f))[1:]}
assert len(manifest) == 26


def points():
    with Path("pairs.csv").open() as f:
        ids = [int(r["area"]) for r in csv.DictReader(f)]
    found = {}
    for kind in ["fiss", "psc", "fish", "hab", "obstacles"]:
        for i in ids[::6]:
            for f in t.read(Path(f"survey/{kind}-{i}.json"))["features"]:
                p = f["properties"]
                if f.get("geometry"):
                    x, y = t.project(*f["geometry"]["coordinates"][:2])
                    found[kind, p["OBJECTID"]] = dict(kind=kind, x=x, y=y, **p)
    return list(found.values())


def lines(i):
    with gzip.open(t.product(i) / "streams-1ha.geojson.gz") as f:
        return json.load(f)["features"]


def geometries(fs):
    return np.array(
        [
            transform(t.project, sh.force_2d(sh.geometry.shape(f["geometry"])))
            for f in fs
        ]
    )


def process(i):
    start = perf_counter()
    info = t.read(t.product(i) / "summary.json")
    assert set(info["sheets"]) == manifest[i]
    pair = [
        v
        for v in t.read(t.archive / "plans" / f"{i}.json")["tiles"]
        if v["sheet"] in manifest[i]
    ]
    assert (
        len(pair) == 2
        and pair[0]["dates"] == pair[1]["dates"]
        and pair[0]["year"] == pair[1]["year"]
    )
    z, _c, g, added = t.load(i, 1000)
    base, _, original, _ = t.load(i)
    # terrain.load returns the CHM (core) origin, even with a BEM halo.
    assert g == original
    g = g * g.translation(-1000, -1000)
    assert g * (1000.5, 1000.5) == original * (0.5, 0.5)
    ok = np.isfinite(base)
    assert ok.sum() == info["valid"] and np.array_equal(
        base[ok], z[1000:-1000, 1000:-1000][ok]
    )
    h, w = z.shape
    s = scratch / str(i)
    s.mkdir()
    with (s / "grid").open("wb") as f:
        f.write(struct.pack("<IIdd", w, h, g.c, g.f))
        z.astype("<f4", copy=False).tofile(f)
    np.save(s / "valid.npy", ok)
    read_s = perf_counter() - start
    run = perf_counter()
    subprocess.run(
        ["./flowcore", s / "grid", s / "flow"], check=True, stdout=subprocess.DEVNULL
    )
    elapsed = perf_counter() - run
    assert (s / "flow").stat().st_size == w * h * 6
    fs = lines(i)
    seg = geometries(fs)
    coords = sh.get_coordinates(seg)
    cols = np.floor(coords[:, 0] - g.c).astype(int) - 1000
    rows = np.floor(g.f - coords[:, 1]).astype(int) - 1000
    assert cols.min() >= 0 and cols.max() < ok.shape[1]
    assert rows.min() >= 0 and rows.max() < ok.shape[0]
    assert ok[rows, cols].all()
    tree = sh.STRtree(seg)
    records = []
    for p in points():
        x, y = p["x"], p["y"]
        u, v = int(np.floor(x - g.c)), int(np.floor(g.f - y))
        if not (0 <= u < w and 0 <= v < h and np.isfinite(z[v, u])):
            continue
        core = (
            1000 <= v < h - 1000
            and 1000 <= u < w - 1000
            and bool(ok[v - 1000, u - 1000])
        )
        pt = sh.Point(x, y)
        k = int(tree.nearest(pt))
        records.append(
            dict(
                **p,
                in_pair=core,
                site=i,
                row=v,
                col=u,
                k=k,
                distance=round(seg[k].distance(pt), 3),
            )
        )
    result = {
        "site": i,
        "survey": pair[0]["dates"],
        "grid": [w, h, g.c, g.f],
        "added": added,
        "n": len(fs),
        "read_s": read_s,
        "route_s": elapsed,
        "seconds": perf_counter() - start,
        "observations": records,
    }
    t.save(Path(f"prep/{i}.json"), result)
    print(i, added, len(fs), len(records), round(result["seconds"], 2), flush=True)
    return result


if __name__ == "__main__":
    begin = perf_counter()
    Path("prep").mkdir(exist_ok=False)
    with ProcessPoolExecutor(3) as pool:
        outputs = list(pool.map(process, manifest))
    elapsed = perf_counter() - begin
    assert sum(r["n"] for r in outputs) == 6226
    summary = {
        "wall": elapsed,
        "read_summed": sum(r["read_s"] for r in outputs),
        "routing_summed": sum(r["route_s"] for r in outputs),
        "added": sum(r["added"] for r in outputs),
    }
    t.save(Path("preparation.json"), summary)
    print(summary)
