"""Keep the middle 300 m of each photo and point cloud for some tiles (each full tile is 150-500 MB, deleted once cropped).

python get_forest_windows.py TILE... [--photos 2020 2023] [--lidar 2018 2023]
"""

import argparse
from multiprocessing import Pool

import laspy
import numpy as np
import rasterio
from rasterio.windows import from_bounds

from common import FOREST, MARGIN, WINDOW, city_file, window


def one(job):
    kind, year, tile = job
    out = FOREST / f"{tile}_{kind}{year}{'.tif' if kind == 'photo' else '.laz'}"
    if out.exists():
        return *job, "have"
    part = out.with_name("part_" + out.name)
    x0, y1 = window(tile)
    try:
        with city_file(kind, year, tile) as path:
            if kind == "photo":
                b = (x0 - MARGIN, y1 - WINDOW - MARGIN, x0 + WINDOW + MARGIN, y1 + MARGIN)
                with rasterio.open(path) as s:
                    w = from_bounds(*b, s.transform).round_offsets().round_lengths()
                    a = s.read(window=w)
                    meta = dict(
                        driver="GTiff",
                        width=a.shape[2],
                        height=a.shape[1],
                        count=4,
                        dtype="uint8",
                        crs="EPSG:26910",
                        transform=s.window_transform(w),
                        compress="deflate",
                    )
                with rasterio.open(part, "w", **meta) as g:
                    g.write(a)
                size = a.shape
            else:
                size = 0
                with laspy.open(path) as f:
                    header = laspy.LasHeader(point_format=f.header.point_format, version=f.header.version)
                    header.offsets, header.scales = f.header.offsets, f.header.scales
                    with laspy.open(part, "w", header=header) as g:
                        for c in f.chunk_iterator(4_000_000):
                            x, y = np.asarray(c.x), np.asarray(c.y)
                            k = (x > x0 - 5) & (x < x0 + WINDOW + 5) & (y > y1 - WINDOW - 5) & (y < y1 + 5)
                            if k.any():
                                g.write_points(c[k])
                                size += int(k.sum())
        part.rename(out)
        return *job, size
    except Exception as e:
        part.unlink(missing_ok=True)
        return *job, "FAILED", repr(e)[:200]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("tiles", nargs="+")
    p.add_argument("--photos", nargs="*", type=int, default=[2020, 2023])
    p.add_argument("--lidar", nargs="*", type=int, default=[2018, 2023])
    a = p.parse_args()
    jobs = [("photo", y, t) for t in a.tiles for y in a.photos] + [("lidar", y, t) for t in a.tiles for y in a.lidar]
    with Pool(3) as pool:
        results = []
        for r in pool.imap_unordered(one, jobs):
            print(*r, flush=True)
            results.append(r)
    raise SystemExit(any("FAILED" in map(str, r) for r in results))
