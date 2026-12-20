"""Remote smoke tests for the four standalone Rust programs and the PGMaps comparison."""

import json
import struct
import subprocess
from pathlib import Path
import tempfile

import numpy as np
import rasterio as rio
from scipy import ndimage as ndi

from extra_maps import export_layers
from terrain import lab, scratch
from screens import forest, bands


def check(z, c, seeds):
    h, w = z.shape
    with tempfile.TemporaryDirectory(dir=scratch) as d:
        tmp = Path(d)
        masks, tri, _, _ = forest(z, c, tmp)
        gt = rio.transform.from_origin(1000000, 1000000, 1, 1)
        export_layers(z, c, gt, tmp / "reference.tif")
        with rio.open(tmp / "reference.tif") as ds:
            for j, m in enumerate(masks):
                assert np.array_equal(
                    ds.read(j + 1), np.where(m == 2, -9999, m.astype("i"))
                )
            assert np.array_equal(ds.read(3).view("u4"), tri.view("u4"))
        ring, _, _ = bands(seeds, tmp)
        dist = (
            ndi.distance_transform_edt(~seeds)
            if seeds.any()
            else np.full(z.shape, np.inf)
        )
        expected = np.select([dist <= 10, dist <= 30, dist <= 60], [1, 2, 3], default=0)
        assert np.array_equal(ring, expected)
        (tmp / "mapped.json").write_text("[]")
        (tmp / "grid").write_bytes(
            struct.pack("<IIdd", w, h, gt.c + 0.5, gt.f - 0.5)
            + z.astype("<f4").tobytes()
        )
        report = json.loads(
            subprocess.check_output(
                ["node", "--v8-pool-size=1", lab / "compare.cjs", tmp, "1"]
            )
        )
        assert report["parity"] and len(report["hashes"]) == 4
        subprocess.run(
            [lab / "hclass", tmp / "grid", tmp / "flow", tmp / "class"],
            stdout=subprocess.DEVNULL,
            check=True,
        )
        actual = np.fromfile(tmp / "class", "u1")
        di = np.fromfile(tmp / "flow", "i1", count=h * w)
        acc = np.fromfile(tmp / "flow", "<u4", offset=h * w * 2)
        expected = np.zeros_like(actual)
        offset = [1, w + 1, w, w - 1, -1, -w - 1, -w, -w + 1]
        for k in range(len(acc)):
            j = k
            while acc[j] < 10000 and di[j] >= 0:
                j += offset[di[j]]
            if acc[j] >= 10000:
                dh = z.flat[k] - z.flat[j]
                expected[k] = 1 if dh < 0 else 2 if dh <= 2 else 3 if dh <= 5 else 4
        assert np.array_equal(actual, expected)


if __name__ == "__main__":
    rng = np.random.default_rng(21)
    for h, w in [(5, 5), (38, 79), (128, 159)]:
        blank = np.zeros((h, w), bool)
        z = np.zeros((h, w), "f")
        c = np.full((h, w), 12, "f")
        check(z, c, blank)
        seeds = blank.copy()
        seeds[0, 0] = True
        seeds[h // 2, w // 2] = True
        z[:] = rng.normal(size=z.shape)
        z[h // 2, w // 2] = np.nan
        c[1:-1, 1:-1] = 4
        c[0, 0] = np.nan
        check(z, c, seeds)
    y, x = np.mgrid[:160, :160]
    z = (y + abs(x - 80) * 2).astype("f")
    c = np.full_like(z, 16)
    c[10:15, 10:15] = 0
    c[50:150, 50:150] = 0
    check(z, c, x == 1)
    print("Seven grid comparisons passed")
