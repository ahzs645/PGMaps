"""Offline tests for the inventory evaluation, terrain sampling and cover backends."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
import rasterio
from shapely.geometry import box
from crown_grid import inventory
from faib_products import crop
from rasterio.transform import from_origin

from build_tree_inventory import label_groups, sample_ground
from review_isolation import agreement, isolation, pool, raster_method, surveyed
from regional_cover import resolve_device, cover_layers


class ReviewTests(unittest.TestCase):
    def test_sheet_owns_only_seeds_inside_its_boundary(self):
        chm = np.full((10, 10), 7, dtype="f4")
        chm[0, 0] = np.nan
        r, c = np.array([4, 4]), np.array([3, 6])
        with TemporaryDirectory() as folder:
            count = inventory(
                "faib-watershed", chm, r, c, 0, 10, box(0, 0, 6, 10), Path(folder), crop
            )
            self.assertEqual(count, 1)
            table = np.loadtxt(
                Path(folder) / "faib-watershed.csv", skiprows=1, delimiter=","
            )
            np.testing.assert_equal(table[:, 5], [1, 0])
            with rasterio.open(Path(folder) / "faib-watershed.tif") as ds:
                self.assertEqual(ds.read(1)[0, 0], -1)
                self.assertEqual(ds.crs.to_epsg(), 3153)
                self.assertEqual(table[:, 4].sum(), 59)

    def test_stable_groups_and_masked_edges(self):
        groups = list(label_groups(np.array([3, -1, 2, 0, 3, 2])))
        self.assertEqual(
            [(int(k), i.tolist()) for k, i in groups],
            [(0, [3]), (2, [2, 5]), (3, [0, 4])],
        )
        self.assertEqual(list(label_groups(np.array([-1, -1]))), [])
        dem = np.ma.array(
            [[0.0, 1.0], [2.0, 3.0]], mask=[[False, True], [False, False]]
        )
        xy = np.array([[0, 2], [0, 1], [1, 1], [1, 2], [-0.1, 1], [2, 1], [0, 0]])
        np.testing.assert_equal(
            sample_ground(from_origin(0, 2, 1, 1), dem, xy),
            [0, 2, 3, np.nan, np.nan, np.nan, np.nan],
        )

    def test_cannot_use_one_crown_twice(self):
        marks = np.repeat([0, 1], 4)
        perfect = isolation(marks, marks)
        self.assertEqual(pool([perfect])["iou"], 1)
        merged = isolation(marks, np.ones(8))
        self.assertEqual(merged["merges"], 1)
        self.assertEqual(pool([merged])["iou"], 0.25)
        self.assertEqual(isolation(marks, np.arange(8) // 2)["splits"], 2)
        missed = isolation(marks, np.full(8, -1))
        self.assertEqual((missed["missed"], missed["iou_sum"]), (2, 0))
        self.assertIsNone(pool([isolation(np.full(8, -1), marks)])["iou"])

    def test_matching_prioritizes_number_inside_radius(self):
        a = np.array([[0, 0, 10], [1.8, 0, 12.0]])
        b = np.array([[0.1, 0, 11], [-1.7, 0, 13.0]])
        self.assertEqual(agreement(a, b, 2)["matches"], 2)
        self.assertEqual(agreement(a, b[:1], 2)["matches"], 1)
        self.assertEqual(agreement(a, b[:0], 2)["matches"], 0)

    def test_survey_requires_unique_ids_and_matching_core(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "trees.csv"
            header = "tree_id,chunk,easting,northing,height_m\n"
            row = "tree01,7-25,5,5,12.5\n"
            cores = {"7-25": (0, 0, None)}
            path.write_text(header + row)
            self.assertEqual(surveyed(path, cores)["7-25"][0, 2], 12.5)
            for invalid in [
                header,
                header + row * 2,
                header + row.replace("5,5", "50,5"),
            ]:
                path.write_text(invalid)
                with self.assertRaises(ValueError):
                    surveyed(path, cores)

    def test_plateaus_and_empty_cells(self):
        z = np.zeros((20, 20), np.float32)
        z[3:6, 3:6] = 10
        z[10:13, 10:13] = 12
        z[0] = np.nan
        for mode in ["raw", "mean", "wide"]:
            r, c, out = raster_method(z, mode)
            self.assertEqual(len(r), 2)
            np.testing.assert_equal(out[r, c], [1, 2])
            self.assertTrue((out[0] == 0).all())
            self.assertEqual(raster_method(np.full_like(z, np.nan), mode)[2].max(), 0)

    def test_auto_fallback_and_exact_thresholds(self):
        with patch.dict("sys.modules", torch=None):
            self.assertEqual(resolve_device("auto"), "cpu")
            with self.assertRaises(RuntimeError):
                resolve_device("cuda")
        z = np.full((21, 21), 5, dtype=np.float32)
        actual = cover_layers(z, "cpu")
        np.testing.assert_equal(actual[:, 10, 10], [100, 0])
        self.assertTrue(np.isnan(actual[:, 0, 0]).all())
        with self.assertRaises(ValueError):
            cover_layers(z.astype("f8"), "cpu")


if __name__ == "__main__":
    unittest.main()
