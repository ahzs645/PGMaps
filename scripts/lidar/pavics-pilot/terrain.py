"""Read native 1 m PAVICS pairs and the pilot's reference vectors without changing them."""

import json
import os
import subprocess
import tempfile
import struct
from pathlib import Path
import numpy as np
import rasterio as rio
from rasterio.features import rasterize
from pyproj import Transformer
from shapely import force_2d
from shapely.geometry import shape, box
from shapely.ops import transform

lab = Path.cwd()
archive = Path(
    os.environ.get("BCTS_ROOT", lab.parent.parent / "bcts-bc-chm-2026-12-15")
)
output = lab / "phase2"
output.mkdir(exist_ok=True)
source = Path(__file__).resolve().parent
scratch = Path(os.environ.get("trial", tempfile.gettempdir()))
project = Transformer.from_crs(4326, 3153, always_xy=True).transform


def read(p):
    return json.loads(p.read_bytes())


def save(p, v):
    tmp = p.with_suffix(".part")
    tmp.write_text(json.dumps(v, default=lambda x: x.item(), allow_nan=False, indent=1))
    tmp.replace(p)


def sites():
    return sorted(int(p.parent.name) for p in (lab / "products").glob("*/summary.json"))


def product(i):
    return lab / "products" / str(i)


def load(i, halo=0):
    info = read(product(i) / "summary.json")
    tiles = read(archive / "plans" / f"{i}.json")["tiles"]
    core = [t for t in tiles if t["sheet"] in info["sheets"]]
    assert len(core) == 2
    x0, y0, x1, y1 = info["bounds"]
    w, h = x1 - x0 + 2 * halo, y1 - y0 + 2 * halo
    assert w * h <= 32000000
    west, north = x0 - halo, y1 + halo
    z = np.full((h, w), np.nan, "f")
    c = np.full((h - 2 * halo, w - 2 * halo), np.nan, "f")
    cost = np.full((h, w), np.inf)
    count = 0
    for t in core + (
        [
            t
            for t in tiles
            if t not in core
            and t["year"] == core[0]["year"]
            and t["dates"] == core[0]["dates"]
        ]
        if halo
        else []
    ):
        x, y, a, b = t["grid"]
        left, top = max(west, x), min(north, y)
        cols = min(west + w, x + a) - left
        rows = top - max(north - h, y - b)
        if min(cols, rows) <= 0:
            continue
        is_core = t in core
        with rio.open(
            archive
            / "products"
            / f"OA-{i:04d}"
            / "tiles"
            / (t["sheet"] + "_bem_chm.tif")
        ) as f:
            assert (
                f.descriptions[:2] == ("BEM", "CHM")
                and f.crs.to_epsg() == 3153
                and f.transform == rio.transform.from_origin(x, y, 1, 1)
            )
            window = rio.windows.Window(left - x, y - top, cols, rows)
            arr = f.read([1, 2] if is_core else [1], window=window, masked=True).filled(
                np.nan
            )
        sl = np.s_[north - top : north - top + rows, left - west : left - west + cols]
        u, v = t["centre"]
        distance = (left + np.arange(cols) + 0.5 - u) ** 2 + (
            top - np.arange(rows)[:, None] - 0.5 - v
        ) ** 2
        # Lock original observations to isolate the effect of adding support.
        if not is_core:
            distance += 1e12
        use = np.isfinite(arr[0]) & (distance < cost[sl])
        z[sl][use] = arr[0][use]
        cost[sl][use] = distance[use]
        if is_core:
            a = c[y1 - y : y1 - y + b, x - x0 : x - x0 + a]
            np.fmax(a, arr[1], out=a)
        elif use.any():
            count += 1
    return z, c, rio.transform.from_origin(x0, y1, 1, 1), count


def route(b):
    h, w = b.shape
    with tempfile.TemporaryDirectory(dir=scratch) as tmp:
        data = Path(tmp) / "grid"
        flow = Path(tmp) / "flow"
        with data.open("wb") as f:
            f.write(struct.pack("<IIdd", w, h, 0, 0))
            np.asarray(b, dtype="<f4").tofile(f)
        subprocess.run(
            [lab / "flowcore", data, flow], stdout=subprocess.DEVNULL, check=True
        )
        lim = np.fromfile(flow, "u1", offset=w * h, count=w * h).reshape(h, w)
        acc = np.fromfile(flow, "<u4", offset=2 * w * h).reshape(h, w)
    return acc, lim


def raster(i, gt, ok, kind="streams", status=None):
    records = read(lab / "ref" / f"{i}-{kind}.json")["features"]
    extent = box(*read(product(i) / "summary.json")["bounds"])
    lines = []
    for f in records:
        p = f["properties"]
        if not f.get("geometry") or (
            kind == "streams" and str(p.get("edge_type")) != "1000"
        ):
            continue
        if status is not None and p.get("LIFE_CYCLE_STATUS_CODE") != status:
            continue
        g = transform(project, force_2d(shape(f["geometry"]))).intersection(extent)
        if not g.is_empty and g.length >= 1:
            lines.append(g)
    return (
        ok & (rasterize(lines, out_shape=ok.shape, transform=gt, dtype="uint8") > 0)
        if lines
        else np.zeros_like(ok)
    )
