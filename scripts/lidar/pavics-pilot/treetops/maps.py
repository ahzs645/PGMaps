"""Whole-mosaic trials. Use only a fresh working directory on the remote host."""

import json
import sys
from pathlib import Path
from time import perf_counter as clock

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import rasterio as rio
import shapely as sh
from pyproj import Transformer
from rasterio.features import geometry_mask
from shapely.geometry import shape

from native import delineate, detect

project = Transformer.from_crs(4326, 3153, always_xy=True)


def read(path):
    return json.loads(Path(path).read_bytes())


def load_features(path):
    rows = read(path)["features"]
    g = sh.force_2d([shape(f["geometry"]) for f in rows])
    arr = sh.transform(g, project.transform, interleaved=False)
    bad = ~sh.is_valid(arr)
    arr[bad] = sh.make_valid(arr[bad])
    return arr


def canopy(root):
    with rio.open(root / "city/chm.tif") as src:
        assert src.crs.to_epsg() == 3153 and src.count == 1
        a, b, _, d, e, _ = src.transform[:6]
        assert (a, b, d, e) == (1, 0, 0, -1) and np.isnan(src.nodata)
        return src.read(1), src.transform


def municipal(root, grid, size):
    return geometry_mask(
        load_features(root / "boundary.geojson"),
        transform=grid,
        out_shape=size,
        invert=True,
    )


def exclusions(root, grid, size):
    meta = read(root / "building-support/inventory.json")
    roof = np.concatenate(
        [load_features(root / "building-support" / str(off)) for off in meta["offsets"]]
    )
    assert len(roof) == meta["count"]
    hard = np.concatenate(
        [
            sh.buffer(load_features(name + ".geojson"), radius)
            for name, radius in (("lights", 1.5), ("signals", 2), ("bridges", 4))
        ]
    )

    def raster(geometries):
        return geometry_mask(
            geometries, transform=grid, out_shape=size, invert=True
        ).astype("u1")

    return raster(roof) | (raster(hard) << 1)


def write(name, data, grid, description, nodata=None):
    path = Path(name + ".tif")
    tmp = path.with_suffix(".part")
    with rio.open(
        tmp,
        "w",
        driver="GTiff",
        crs="EPSG:3153",
        transform=grid,
        height=data.shape[0],
        width=data.shape[1],
        count=1,
        dtype=data.dtype,
        nodata=nodata,
        tiled=True,
        blockxsize=512,
        blockysize=512,
        compress="zstd",
        zstd_level=5,
        num_threads="1",
    ) as ds:
        ds.set_band_description(1, description)
        # Keep each GDAL transfer well below 2 GiB even for UInt32 city grids.
        for i in range(0, len(data), 512):
            block = data[i : i + 512]
            ds.write(
                block, 1, window=rio.windows.Window(0, i, block.shape[1], len(block))
            )
    with rio.open(tmp) as ds:
        assert (
            ds.crs.to_epsg() == 3153 and ds.transform == grid and ds.shape == data.shape
        )
        for i in range(0, len(data), 512):
            a = data[i : i + 512]
            assert np.array_equal(
                a, ds.read(1, window=rio.windows.Window(0, i, a.shape[1], len(a)))
            )
    tmp.replace(path)
    return path.stat().st_size


def load_band(path, grid, size):
    with rio.open(path) as ds:
        assert ds.crs.to_epsg() == 3153 and ds.transform == grid and ds.shape == size
        return ds.read(1)


def crown_table(labels, seeds, c, city, grid):
    y, x = np.nonzero(seeds == 1)
    ids = labels[y, x]
    assert np.array_equal(ids, np.arange(1, len(y) + 1)) and labels.max() == len(y)
    counts = np.zeros(len(y) + 1, "i8")
    for i in range(0, len(labels), 2048):
        block = labels[i : i + 2048]
        counts += np.bincount(block.ravel(), minlength=len(counts))
    assert counts[1:].min() > 0
    keep = city[y, x]
    y, x, ids = y[keep], x[keep], ids[keep]
    area = counts[ids]
    width = 2 * np.sqrt(area / np.pi)
    table = pa.table(
        dict(
            crown_id=ids,
            x_m=grid.c + x + 0.5,
            y_m=grid.f - y - 0.5,
            height_m=c[y, x],
            area_m2=area.astype("u2"),
            diameter_m=width.astype("f"),
        )
    )
    pq.write_table(table, "crowns.parquet", compression="zstd", use_dictionary=False)
    assert pq.read_table("crowns.parquet", use_threads=False).equals(table)
    return dict(
        crowns=len(y),
        median_width_m=float(np.median(width)),
        width_p10_p90_m=np.quantile(width, [0.1, 0.9]).tolist(),
        under_four_cells=int((area < 4).sum()),
        above_ground_m2=int(area.sum()),
    )


def trial(root):
    start = clock()
    results = {}

    def record(key, t, **values):
        results[key] = dict(seconds=round(clock() - t, 4), **values)
        print(key, results[key], flush=True)
        Path("timings.json").write_text(json.dumps(results, indent=2))

    c, grid = canopy(root)
    city = municipal(root, grid, c.shape)
    record("input", start, cells=c.size, inside=int(city.sum()))
    t = clock()
    baseline = detect(c)
    record("fixed", t)
    assert np.array_equal(
        baseline, load_band(root / "city/treetops.tif", grid, c.shape)
    )
    t = clock()
    variable = detect(c, 5.0, True)
    record("variable", t)
    t = clock()
    blocked = exclusions(root, grid, c.shape)
    record("exclusion_grid", t)
    t = clock()
    seeds = variable.copy()
    seeds[(seeds == 1) & (blocked != 0)] = 0
    record("mask", t)
    for name, mask in [
        ("fixed", baseline),
        ("variable", variable),
        ("retained", seeds),
    ]:
        take = city & (mask == 1)
        print(name, int(take.sum()), np.bincount(blocked[take], minlength=4))
    t = clock()
    surface = c.copy()
    surface[blocked != 0] = np.nan
    labels = delineate(surface, seeds)
    record("grow_including_barriers", t)
    del surface
    t = clock()
    metrics = crown_table(labels, seeds, c, city, grid)
    record("diameters_and_table", t, **metrics)
    t = clock()
    sizes = {
        n: write(n, a, grid, desc, nd)
        for n, a, desc, nd in [
            ("adaptive", variable, "1 peak, 0 other, 2 unknown", 2),
            ("exclusions", blocked, "bit 0 building, bit 1 infrastructure", None),
            ("labels", labels, "Crown ID, zero unassigned", 0),
        ]
    }
    record("write_verify", t, bytes=sizes)
    record("total", start)


if __name__ == "__main__":
    trial(Path(sys.argv[1]))
