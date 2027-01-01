"""Generate the reference pair, four thresholds, crossing points and original masks."""

import json
import concurrent.futures as cf
from pathlib import Path as P
from areas import lab, read, area, bounds, inputs, study, out
from extra_maps import export_layers
from extra import extras
from time import perf_counter as clock
import tempfile
import subprocess
import struct
import gzip
import sys
import numpy as np
import shapely as sh
import rasterio as rio
from shapely.ops import transform
from shapely.geometry import shape, mapping, box
from pyproj import Transformer
from rasterio.features import rasterize
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from collections import Counter

products = lab / "products"
features = lab / "features"
for p in [products, features]:
    p.mkdir(exist_ok=True)
toXY = Transformer.from_crs(4326, 3153, always_xy=True).transform
toLL = Transformer.from_crs(3153, 4326, always_xy=True).transform


def write(p, data):
    p.write_text(json.dumps(data, default=lambda x: x.item(), allow_nan=False))


def merge(q):
    i = q["i"]
    x0, y0, x1, y1 = bounds(q)
    h, w = y1 - y0, x1 - x0
    gt = rio.transform.from_origin(x0, y1, 1, 1)
    bem = np.full((h, w), np.nan, "f")
    chm = bem.copy()
    best = np.full((h, w), np.inf, "d")
    for t in inputs(q):
        x, y, a, b = t["grid"]
        u, v = t["centre"]
        with rio.open(area(i) / "tiles" / (t["sheet"] + "_bem_chm.tif")) as f:
            assert (
                f.descriptions[:2] == ("BEM", "CHM")
                and f.crs.to_epsg() == 3153
                and f.transform == rio.transform.from_origin(x, y, 1, 1)
            )
            arr = f.read([1, 2], masked=True).filled(np.nan)
        sl = np.s_[y1 - y : y1 - y + b, x - x0 : x - x0 + a]
        dist = (x + np.arange(a) + 0.5 - u) ** 2 + (
            y - np.arange(b)[:, None] - 0.5 - v
        ) ** 2
        use = np.isfinite(arr[0]) & (dist < best[sl])
        bem[sl][use] = arr[0][use]
        best[sl][use] = dist[use]
        np.fmax(chm[sl], arr[1], out=chm[sl])
    return bem, chm, gt


def refs(q, gt, ok):
    ext = box(*bounds(q))
    i = q["i"]
    r = {}
    layers = {}
    for kind in ["streams", "dra", "ften"]:
        data = read(out / f"{i}-{kind}.json")
        lines = []
        props = []
        for f in data["features"]:
            p = f["properties"]
            if not f.get("geometry") or (
                kind == "streams" and str(p.get("edge_type")) != "1000"
            ):
                continue
            g = transform(toXY, sh.force_2d(shape(f["geometry"]))).intersection(ext)
            if g.is_empty or g.length < 1:
                continue
            lines.append(g)
            props.append(p)
        a = (
            rasterize(
                ((g, n + 1) for n, g in enumerate(lines)),
                out_shape=ok.shape,
                transform=gt,
                dtype="int32",
            )
            if lines
            else np.zeros(ok.shape, "i")
        )
        idx = np.unique(a[ok & (a > 0)]) - 1
        layers[kind] = ok & (a > 0)
        if kind == "streams":
            mapped = [props[j] for j in idx]
            geom = [mapping(transform(toLL, lines[j])) for j in idx]
        for key in {
            "streams": ["stream_order"],
            "dra": ["ROAD_CLASS", "ROAD_SURFACE"],
            "ften": ["LIFE_CYCLE_STATUS_CODE"],
        }[kind]:
            r[key] = Counter(str(props[j].get(key)) for j in idx)
    return r, layers, mapped, geom


def tif(file, gt, bands):
    h, w = bands[0][1].shape
    with rio.open(
        file,
        "w",
        driver="GTiff",
        width=w,
        height=h,
        count=len(bands),
        crs="EPSG:3153",
        transform=gt,
        dtype="uint8",
        nodata=0,
        tiled=True,
        compress="deflate",
    ) as dest:
        for k, (name, a) in enumerate(bands, 1):
            dest.write(a.astype("u1"), k)
            dest.set_band_description(k, name)


def hyd(d, tmp, wk, bem, chm, gt, roads, fwa):
    t = clock()
    h, w = bem.shape
    n = h * w
    file = tmp / "flow"
    dr = np.fromfile(file, "i1", count=n)
    lim = np.fromfile(file, "u1", offset=n, count=n).reshape(bem.shape)
    a = np.fromfile(file, "<u4", offset=2 * n, count=n).reshape(bem.shape)
    ok = a > 0
    channel = a >= 10000
    nxt = np.arange(n + 1, dtype="i")
    move = (~channel.ravel()) & (dr >= 0)
    nxt[:n][(dr < 0) & ~channel.ravel()] = n
    nxt[:n][move] += np.array([1, w + 1, w, w - 1, -1, -w - 1, -w, -w + 1], "i")[
        dr[move]
    ]
    for _ in range(25):
        z = nxt[nxt]
        if np.array_equal(z, nxt):
            break
        nxt = z
    else:
        raise ValueError("routing did not terminate")
    dest = nxt[:n].reshape(bem.shape)
    good = dest < n
    diff = np.where(good, bem - np.append(bem, np.float32(np.nan))[dest], np.nan)
    cls = np.select(
        [diff < 0, diff <= 2, diff <= 5, good], [1, 2, 3, 4], default=0
    ).astype("u1")
    d.update(
        hand_valid=good.sum(),
        below=(diff < 0).sum(),
        hand_low=(cls == 2).sum(),
        hand_s=clock() - t,
    )
    t = clock()
    ref = np.argwhere(fwa)
    tree = cKDTree(ref)
    stats = {}
    for ha in [0.5, 1, 2, 5]:
        mask = a >= int(ha * 10000)
        p = np.argwhere(mask)
        dist = tree.query(p)[0]
        back = cKDTree(p).query(ref)[0]
        stats[str(ha)] = [
            len(p),
            int((dist <= 20).sum()),
            len(ref),
            int((back <= 20).sum()),
            int(lim[mask].sum()),
        ]
    d["overlap"] = stats
    t = clock()
    near = channel & ndi.maximum_filter(roads, size=5)
    hot = ndi.maximum_filter(near, size=7)
    labels, num = ndi.label(hot, np.ones((3, 3)))
    cross = []
    if num:
        for row, col in ndi.maximum_position(a * near, labels, list(range(1, num + 1))):
            x, y = gt * (col + 0.5, row + 0.5)
            lon, lat = toLL(x, y)
            cross.append(
                dict(
                    type="Feature",
                    geometry=dict(type="Point", coordinates=[lon, lat]),
                    properties=dict(
                        ha=a[row, col] / 10000,
                        limited=bool(lim[row, col]),
                        fwa20=bool(tree.query([row, col])[0] <= 20),
                    ),
                )
            )
    write(wk / "crossings.geojson", dict(type="FeatureCollection", features=cross))
    d.update(
        cross=num,
        cross_ref=sum(f["properties"]["fwa20"] for f in cross),
        cross_s=clock() - t,
    )
    t = clock()
    tif(
        wk / "drainage.tif",
        gt,
        [
            ("HAND 1 negative 2 zero to 2m 3 to 5m 4 higher", cls),
            (
                "D8 1 background 2 stream 3 edge-influenced stream",
                np.where(ok, 1 + channel.astype("u1") * (1 + lim), 0),
            ),
        ],
    )
    d.update(save_s=clock() - t)


def run(q):
    i = q["i"]
    wk = products / str(i)
    wk.mkdir(exist_ok=True)
    if (wk / "summary.json").exists():
        return
    start = t = clock()
    bem, chm, gt = merge(q)
    ok = np.isfinite(bem)
    h, w = bem.shape
    d = dict(
        name=q["name"],
        sheets=q["sheets"],
        bounds=bounds(q),
        valid=ok.sum(),
        read_s=clock() - t,
    )
    t = clock()
    r, layers, mapped, geom = refs(q, gt, ok)
    roads = layers["dra"] | layers["ften"]
    d.update(r, refs_s=clock() - t, road_px=roads.sum())
    with tempfile.TemporaryDirectory(dir=lab) as name:
        tmp = P(name)
        (tmp / "grid").write_bytes(
            struct.pack("<IIdd", w, h, gt.c + 0.5, gt.f - 0.5)
            + bem.astype("<f4").tobytes()
        )
        write(tmp / "mapped.json", mapped)
        p = subprocess.run(
            ["node", "--v8-pool-size=1", "compare.cjs", name, str(i)],
            cwd=lab,
            capture_output=True,
            timeout=200,
        )
        if p.returncode:
            raise ValueError(p.stderr.decode()[-1100:])
        d.update(json.loads(p.stdout))
        network = json.loads(
            gzip.decompress((tmp / "streams-1ha.geojson.gz").read_bytes())
        )
        records = read(tmp / "reaches.json")
        assert len(records) == len(network["features"])
        for f, a in zip(network["features"], records):
            assert a["id"] == f["properties"]["id"]
            f["properties"].update(a)
        d.update(edge=sum(a["limited"] for a in records))
        (wk / "streams-1ha.geojson.gz").write_bytes(
            gzip.compress(
                json.dumps(network, separators=(",", ":")).encode(),
                compresslevel=4,
                mtime=0,
            )
        )
        screens = read(tmp / "classes.json")
        write(
            wk / "mapped-screen.geojson",
            dict(
                type="FeatureCollection",
                features=[
                    dict(type="Feature", geometry=g, properties=p)
                    for g, p in zip(geom, screens)
                ],
            ),
        )
        hyd(d, tmp, wk, bem, chm, gt, roads, layers["streams"])
        t = clock()
        subprocess.run(
            [lab / "hclass", tmp / "grid", tmp / "flow", tmp / "check"],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        with rio.open(wk / "drainage.tif") as f:
            assert np.array_equal(
                np.fromfile(tmp / "check", "u1").reshape(h, w), f.read(1)
            )
        d["height_rust_s"] = clock() - t
        flat = read(wk / "mapped-screen.geojson")
        for feature in flat["features"]:
            props = feature["properties"]
            props.update(props.pop("possible", None) or {})
            props["nearEdgesM"] = ",".join(map(str, props.pop("near", [])))
        write(wk / "screen-flat.geojson", flat)
    export_layers(bem, chm, gt, wk / "forest-terrain.tif")
    d.update(extras(bem, chm))
    d["all_s"] = clock() - start
    write(wk / "summary.json", d)
    print(
        i,
        "OK",
        d["valid"],
        len(mapped),
        d["road_px"],
        round(d["all_s"], 2),
        flush=True,
    )


if __name__ == "__main__":
    t = clock()
    with cf.ProcessPoolExecutor(int(sys.argv[1])) as pool:
        list(pool.map(run, study[: int(sys.argv[2])]))
    print("Elapsed", clock() - t)
