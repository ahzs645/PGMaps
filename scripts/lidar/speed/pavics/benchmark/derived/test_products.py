"""Synthetic fixtures only. Run with GDAL Python bindings and NumPy."""

import copy
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from osgeo import osr
from compare_products import search
from derive import render
from products import HEIGHT, SLOPE, Products, classes, gdal, np
from stage_pair import PINS, LAYERS, validate
import hashlib

gdal.UseExceptions()


class ProductTest(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.base = Path(scratch.name)
        crs = osr.SpatialReference()
        crs.ImportFromEPSG(3153)
        for name in ("bem", "chm"):
            values = np.arange(121, dtype=np.float32).reshape((11, 11)) / 3
            values[5, 5] = np.nan
            if name == "chm":
                values[4, 4] = np.nan
            d = gdal.GetDriverByName("GTiff").Create(
                str(self.base / (name + ".tif")), 11, 11, 1, gdal.GDT_Float32
            )
            d.SetGeoTransform((100, 1, 0, 200, 0, -1))
            d.SetProjection(crs.ExportToWkt())
            d.GetRasterBand(1).SetNoDataValue(float("nan"))
            d.GetRasterBand(1).WriteArray(values)
            d = None

    def test_breaks_and_missing(self):
        for limits in (HEIGHT, SLOPE):
            values = np.array(limits, dtype=np.float32)
            a = np.r_[
                np.nan,
                np.inf,
                -np.inf,
                0,
                values,
                np.nextafter(values, np.float32(np.inf)),
            ]
            out = classes(a, limits)
            np.testing.assert_array_equal(out, search(a, limits))
            self.assertEqual(list(out[:4]), [0, 0, 0, 1])
            self.assertEqual(list(out[4:12]), list(range(1, 9)))

    def test_window_seam_and_gaps(self):
        ds = Products(self.base)
        all_bands = ds.window(0, 0, 11, 11, shared=False, classify=search)
        for x, y, w, h in ((0, 0, 5, 11), (5, 0, 6, 11), (4, 4, 3, 3), (6, 6, 1, 1)):
            with np.load(BytesIO(render(self.base, (x, y, w, h)))) as subset:
                self.assertEqual(int(subset["epsg"]), 3153)
                self.assertEqual(
                    list(subset["transform"]), [100 + x, 1, 0, 200 - y, 0, -1]
                )
                for k, v in all_bands.items():
                    np.testing.assert_equal(subset[k], v[y : y + h, x : x + w])
        self.assertEqual(all_bands["chm_class"][4, 4], 0)
        self.assertTrue(all_bands["slope_class"][4, 4])
        self.assertEqual(all_bands["hillshade"][5, 5], 0)
        self.assertTrue(np.isnan(all_bands["slope_pct"][5, 5]))
        for win in [(-1, 1, 1, 2), (0, 0, 0, 1), (10, 10, 2, 2)]:
            with self.assertRaises(ValueError):
                ds.window(*win)

    def test_release_and_gates(self):
        for name, h in PINS.items():
            self.assertEqual(
                hashlib.sha256(Path(__file__).with_name(name).read_bytes()).hexdigest(),
                h,
            )
        a = dict(
            tiles=128,
            areas=3,
            points=13_000_000_000,
            low=80_000_000,
            high=200_000_000,
            gdal="3.10.3",
            totals=dict.fromkeys(LAYERS, 1),
            errors={f"{i}_{k}": 0 for i in ("paired", "stored") for k in LAYERS},
            seconds={
                k + suffix: v
                for k, v in (("shared", 1), ("separate", 2), ("copy", 2), ("link", 1))
                for suffix in ("", "_cpu")
            },
        )
        b = copy.deepcopy(a)
        b["seconds"]["link"] = 0.99
        validate(a, b)
        for field, key, value in (
            ("seconds", "link", 2),
            ("seconds", "shared_cpu", 3),
            ("errors", "stored_slope_pct", 1),
            ("totals", "chm_class", 0),
        ):
            changed = copy.deepcopy(b)
            changed[field][key] = value
            with self.assertRaises(ValueError):
                validate(a, changed)
        with self.assertRaises(ValueError):
            validate(a, a)


if __name__ == "__main__":
    unittest.main()
