"""Build crown features on PAVICS from the 184-sheet city grid and archived scene list."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
from time import perf_counter

import numpy as np
import pyarrow.parquet as pq
import rasterio as rio
from pyproj import Transformer
from rasterio.windows import Window

DATES = ("0419", "0621", "0708", "0901", "1029")
N = 4_872_648
GRID = (27954, 21781)


def canopy(c, indices, area):
    """Keep the original 18 predictors, adding height-normalized crown profiles."""
    y, x = np.unravel_index(indices, c.shape)
    h = c[y, x]
    out = [h, 2 * np.sqrt(area / np.pi)]
    extra = []
    for radius in (1, 2, 4, 6):
        dy, dx = np.mgrid[-radius : radius + 1, -radius : radius + 1]
        distance = dy**2 + dx**2
        disk = distance <= radius**2
        a = c[y[:, None] + dy[disk], x[:, None] + dx[disk]]
        mean = np.nanmean(a, axis=1)
        sd = np.nanstd(a, axis=1)
        out.extend(
            [
                mean,
                sd,
                np.mean(a > 0.75 * h[:, None], axis=1),
                np.mean(np.isfinite(a), axis=1),
            ]
        )
        extra.extend(
            [
                mean / h,
                sd / h,
                np.mean(a > 0.90 * h[:, None], axis=1),
                np.mean(a > h[:, None], axis=1),
            ]
        )
    return np.column_stack(out + extra).astype("f4")


def spectral(date, scene, x, y):
    """Sample a single native scene per date. Mask clouds, shadow, snow and water."""
    for retry in range(3):
        try:
            values = {}
            with rio.Env(
                GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                GDAL_HTTP_TIMEOUT="40",
                GDAL_HTTP_MAX_RETRY="2",
                GDAL_HTTP_RETRY_DELAY="1",
            ):
                for band in ("scl", "red", "nir"):
                    asset = scene["assets"][band]
                    url = asset["href"]
                    if not url.startswith(
                        "https://sentinel-cogs.s3.us-west-2.amazonaws.com/"
                    ):
                        raise ValueError("Review unexpected scene host")
                    with rio.open(url) as ds:
                        assert (
                            ds.crs.to_epsg() == 32610
                            and ds.transform.b == ds.transform.d == 0
                        )
                        r = np.floor((y - ds.transform.f) / ds.transform.e).astype("i4")
                        c = np.floor((x - ds.transform.c) / ds.transform.a).astype("i4")
                        inside = (r >= 0) & (c >= 0) & (r < ds.height) & (c < ds.width)
                        u, w = c[inside], r[inside]
                        left, top = int(u.min()), int(w.min())
                        win = Window(left, top, int(np.ptp(u)) + 1, int(np.ptp(w)) + 1)
                        a = np.zeros(len(r), "f4")
                        a[inside] = ds.read(1, window=win)[w - top, u - left]
                        if band != "scl":
                            meta = asset["raster:bands"][0]
                            offset = (
                                0
                                if scene["properties"]["earthsearch:boa_offset_applied"]
                                else meta.get("offset", 0)
                            )
                            a = np.where(a > 0, a * meta["scale"] + offset, np.nan)
                        values[band] = a
            red, nir = values["red"], values["nir"]
            good = np.isin(values["scl"], [4, 5]) & (red > 0) & (nir > 0)
            return np.divide(
                nir - red, nir + red, out=np.full_like(red, np.nan), where=good
            )
        except (rio.errors.RasterioError, OSError) as exc:
            print(date, retry, type(exc).__name__, flush=True)
            if retry == 2:
                raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("city", type=Path)
    parser.add_argument("selected", type=Path)
    parser.add_argument("scenes", type=Path)
    args = parser.parse_args()
    start = perf_counter()
    crown = pq.read_table(args.selected / "crowns.parquet", use_threads=False)
    x, y, h, area, ids = [
        crown[name].to_numpy()
        for name in ("x_m", "y_m", "height_m", "area_m2", "crown_id")
    ]
    with rio.open(args.city / "city/chm.tif") as ds:
        assert ds.crs.to_epsg() == 3153 and ds.shape == GRID and len(ids) == N
        assert ds.transform == rio.Affine(1, 0, 1201093, 0, -1, 1010142)
        rows = (ds.transform.f - y).astype("i4")
        cols = (x - ds.transform.c).astype("i4")
        assert np.all(y == ds.transform.f - rows - 0.5) and np.all(
            x == ds.transform.c + cols + 0.5
        )
        assert (
            rows.min() >= 6
            and cols.min() >= 6
            and rows.max() + 6 < ds.height
            and cols.max() + 6 < ds.width
        )
        flat = rows * ds.width + cols
        assert np.all(flat[1:] > flat[:-1]) and np.all(ids[1:] > ids[:-1])
        grid = ds.read(1, masked=True).filled(np.nan)
    assert np.isfinite(h).all() and np.max(abs(grid[rows, cols] - h)) < 0.0051
    print("grid", len(flat), round(perf_counter() - start, 2), flush=True)
    digest = sha256(
        flat.astype("<u4").tobytes() + ids.astype("<u4").tobytes()
    ).hexdigest()
    np.savez("peaks.npz", flat=flat, ids=ids)
    shape = np.empty((len(h), 34), "f4")

    def compute(i):
        sl = slice(i, i + 16000)
        shape[sl] = canopy(grid, flat[sl], area[sl])

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(compute, range(0, len(h), 16000)))
    assert np.isfinite(shape).all()
    np.save("shape.npy", shape)
    print("shape", shape.shape, digest, round(perf_counter() - start, 2), flush=True)
    grid = None
    ready = perf_counter()
    scenes = {f["id"].split("_")[2][4:]: f for f in json.loads(args.scenes.read_text())}
    xy = Transformer.from_crs(3153, 32610, always_xy=True).transform(x, y)

    def read_date(date):
        scene = scenes[date]
        assert "2024" + date in scene["id"]
        v = spectral(date, scene, *xy)
        print(scene["id"], int(np.isfinite(v).sum()), flush=True)
        return v

    with ThreadPoolExecutor(3) as pool:
        bands = np.column_stack(list(pool.map(read_date, DATES)))
    summer = np.nanmedian(bands[:, 1:4], axis=1)
    shoulder = np.nanmedian(bands[:, [0, 4]], axis=1)
    contrast = summer - shoulder
    np.save("season.npy", contrast)
    report = {
        "n": N,
        "grid": GRID,
        "sha256": digest,
        "shape_seconds": ready - start,
        "scene_seconds": perf_counter() - ready,
        "valid_contrast": int(np.isfinite(contrast).sum()),
        "scenes": [scenes[d]["id"] for d in DATES],
    }
    Path("inputs.json").write_text(json.dumps(report, indent=2))
    print(report, flush=True)


if __name__ == "__main__":
    main()
