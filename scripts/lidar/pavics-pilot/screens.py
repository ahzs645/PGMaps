"""Time serial and overlapped execution on identical in-memory inputs. Test before saving."""

from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
import numpy as np
from scipy import ndimage as ndi
import rasterio as rio
from rasterio.io import MemoryFile
import gzip
import subprocess
import time
import tempfile
from pathlib import Path
from terrain import lab, load, read, save, sites, output, scratch, product, raster
from extra import extras

now = time.perf_counter


def packed(a, gt, nodata):
    # Round trip the compressed raster, counting the entire GeoTIFF with metadata.
    with MemoryFile() as f:
        with f.open(
            driver="GTiff",
            width=a.shape[1],
            height=a.shape[0],
            count=1,
            crs="EPSG:3153",
            transform=gt,
            nodata=nodata,
            dtype=a.dtype,
            tiled=True,
            compress="deflate",
            predictor=3 if a.dtype == np.float32 else 1,
            zlevel=4,
        ) as ds:
            ds.write(a, 1)
        with f.open() as ds:
            assert np.array_equal(ds.read(1), a)
        return len(f)


def forest(b, c, tmp):
    t = now()
    with (tmp / "trees").open("wb") as f:
        b.tofile(f)
        c.tofile(f)
    core = float(
        subprocess.check_output(
            [lab / "forest", str(b.shape[1]), tmp / "trees", tmp / "layers"]
        )
    )
    masks = np.fromfile(tmp / "layers", "u1", count=2 * b.size).reshape((2, *b.shape))
    tri = np.fromfile(tmp / "layers", "<f4", offset=2 * b.size).reshape(b.shape)
    return masks, tri, core, now() - t


def bands(fwa, tmp):
    t = now()
    fwa.tofile(tmp / "fwa")
    core = float(
        subprocess.check_output(
            [lab / "bands", str(fwa.shape[1]), tmp / "fwa", tmp / "rings"]
        )
    )
    rings = np.fromfile(tmp / "rings", "u1").reshape(fwa.shape)
    return rings, core, now() - t


def measure(i):
    path = output / f"screen-{i}.json"
    if path.exists():
        return
    b, c, gt, _ = load(i)
    ok = np.isfinite(b)
    fwa = raster(i, gt, ok)
    meta = read(product(i) / "summary.json")
    t = now()
    expected = extras(b, c)
    row = dict(area=i, python=now() - t)
    t = now()
    dist = ndi.distance_transform_edt(~fwa) if fwa.any() else np.full(b.shape, np.inf)
    ref = np.select([dist <= 10, dist <= 30, dist <= 60], [1, 2, 3], default=0)
    row["distance"] = now() - t
    with tempfile.TemporaryDirectory(dir=scratch) as folder:
        tmp = Path(folder)
        for parallel in [bool(i % 2), not bool(i % 2)]:
            t = now()
            if parallel:
                with ThreadPoolExecutor(2) as pool:
                    fa = pool.submit(forest, b, c, tmp)
                    fb = pool.submit(bands, fwa, tmp)
                    a, d = fa.result(), fb.result()
            else:
                a = forest(b, c, tmp)
                d = bands(fwa, tmp)
            row["parallel" if parallel else "serial"] = now() - t
            masks, tri, ft, full = a
            rings, rt, elapsed = d
            if not parallel:
                row.update(forest=full, forest_core=ft, bands=elapsed, bands_core=rt)
            assert np.array_equal(ref, rings)
            with rio.open(product(i) / "forest-terrain.tif") as ds:
                for j, m in enumerate(masks):
                    assert np.array_equal(
                        ds.read(j + 1), np.where(m == 2, -9999, m.astype("i"))
                    )
                assert np.array_equal(ds.read(3).view("u4"), tri.view("u4"))
    for k in ["gap_m2", "gap_count", "peak_count", "tri_valid"]:
        assert expected[k] == meta[k]
    gap, peak = masks
    rows = []
    for code in [1, 2, 3]:
        inside = (rings == code) & ok
        m = inside & np.isfinite(c)
        rows.append(
            dict(
                band=code,
                area=inside.sum(),
                valid=m.sum(),
                cover=(c[m] >= 10).sum(),
                tall=(c[m] >= 20).sum(),
                gap=(gap[m] == 1).sum(),
                peaks=(peak[m] == 1).sum(),
                supported=(peak[m] != 2).sum(),
            )
        )
    row["zones"] = rows
    with rio.open(product(i) / "drainage.tif") as f:
        hand, stream = f.read()
    with rio.open(product(i) / "road-review.tif") as f:
        roads = f.read()
        rg = f.transform

    def size(fn):
        return len(
            gzip.compress((product(i) / fn).read_bytes(), compresslevel=6, mtime=0)
        )

    row["storage"] = dict(
        gap=packed(gap, gt, 2),
        peak=packed(peak, gt, 2),
        tri=packed(tri, gt, -9999),
        bands=packed(np.where(ok, rings, 255).astype("u1"), gt, 255),
        height=packed(hand, gt, 0),
        stream_mask=packed(stream, gt, 0),
        roads=(product(i) / "road-review.tif").stat().st_size,
        classification=size("screen-flat.geojson"),
        crossings=size("crossings.geojson"),
        streams=sum(v["bytes"] for v in meta["layers"]),
        one=(product(i) / "streams-1ha.geojson.gz").stat().st_size,
    )
    row["alternate"] = dict(
        forest_geo=(product(i) / "forest-terrain.tif").stat().st_size,
        drainage_geo=(product(i) / "drainage.tif").stat().st_size,
        road_rank=packed(roads[2], rg, 0),
    )
    save(path, row)
    print(i, round(row["serial"], 3), round(row["parallel"], 3), flush=True)


if __name__ == "__main__":
    t = now()
    with ProcessPoolExecutor(2) as pool:
        list(pool.map(measure, sites()))
    print("wall", now() - t)
