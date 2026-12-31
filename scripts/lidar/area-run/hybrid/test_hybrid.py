"""Small synthetic fixtures. These tests do not need CUDA or study data."""

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import laspy
import numpy as np

import rasterio

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(1, str(Path(__file__).resolve().parents[1]))
from prepare import select
from compare import pair, stats
from rust_points import buffers, make_reader


class Selection(unittest.TestCase):
    def test_survey_year_and_neighbour_strip(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            boxes = {"a": [0, 0, 100, 100], "b": [100, 0, 200, 100],
                     "c": [200, 0, 300, 100], "d": [300, 0, 400, 100]}
            csv = folder / "tiles.csv"
            csv.write_text("maptile,year,filename,points,point_format\n"
                           "a,2024,a.laz,100,6\nb,2025,b.laz,99,6\n"
                           "c,2025,c.laz,12,6\nd,2025,d.laz,10,6\n")
            for tile in ("b", "d"):
                np.savez(folder / f"{tile}.npz", laz=f"{tile}.laz", lend_to=["c"])
            chosen = select(csv, boxes, "2025", 1, folder)
            self.assertEqual(list(chosen), ["c"])
            self.assertEqual(chosen["c"]["near"], ["b", "d"])
            np.savez(folder / "d.npz", laz="older.laz", lend_to=["c"])
            with self.assertRaisesRegex(ValueError, "Stale"):
                select(csv, boxes, "2025", 1, folder)


class Packing(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        lib = self.root / "libpack.so"
        subprocess.run(["rustc", "--edition=2021", "--crate-type=cdylib", "-O",
                        Path(__file__).with_name("pack.rs"), "-o", lib], check=True)
        self.read = make_reader(lib)

    def test_compressed(self):
        for fmt in range(6, 11):
            with self.subTest(fmt=fmt):
                h = laspy.LasHeader(point_format=fmt, version="1.4")
                h.scales = np.array([0.001, 0.001, 0.01])
                h.offsets = np.array([540123.4, 5989022.7, 700.2])
                data = laspy.LasData(h)
                data.X = np.array([-1345, 566, 934, -3232, 104, 7123, 1103])
                data.Y = 3 * data.X
                data.Z = -2 * data.X
                data.classification = np.array([2, 7, 18, 2, 1, 2, 3])
                data.withheld = np.array([0, 0, 0, 1, 0, 0, 0])
                data.overlap = np.array([0, 0, 0, 0, 1, 1, 0])
                path = self.root / "mock.laz"
                data.write(path)
                ref = laspy.read(path)
                _, box, x, y, z, ground, total = self.read(path)
                shared = self.root / "shared"
                saved = self.read(path, shared)
                restored = buffers(total, shared, "r")
                for original, written, view in zip((x, y, z, ground), saved[2:6], restored):
                    np.testing.assert_array_equal(original, written)
                    np.testing.assert_array_equal(original, view[:len(original)])
                self.assertEqual(total, 7)
                keep = [0, 4, 5, 6]
                for actual, field, origin in [(x, ref.x, box[0]), (y, ref.y, box[3]), (z, ref.z, 0)]:
                    expected = (np.asarray(field)[keep] - origin).astype("f4")
                    np.testing.assert_array_equal(actual, expected)
                np.testing.assert_array_equal(ground, [True, False, True, False])

    def test_old_formats_rejected(self):
        path = self.root / "legacy.las"
        laspy.LasData(laspy.LasHeader(point_format=3)).write(path)
        with self.assertRaisesRegex(ValueError, "point formats"):
            self.read(path)


class Differences(unittest.TestCase):
    def test_grid_and_file_equality(self):
        with tempfile.TemporaryDirectory() as root:
            a, b = Path(root) / "a.tif", Path(root) / "b.tif"
            raster = np.array([[1.0, 2.5], [np.nan, 6.5]], dtype="f4")
            box = [50, 60, 52, 62]

            def write(path, x=50, epsg=3157):
                with rasterio.open(path, "w", driver="GTiff", height=2, width=2, count=1, dtype="float32",
                                   crs=f"EPSG:{epsg}", nodata=np.nan,
                                   transform=rasterio.transform.from_origin(x, 62, 1, 1)) as dst:
                    dst.write(raster, 1)

            write(a)
            self.assertEqual(pair(a, a, box)["byte_equal"], 1)
            raster[0, 0] = 1.25
            write(b)
            self.assertEqual(pair(a, b, box)["changed"], 1)
            self.assertEqual(pair(a, b, box)["pixel_equal"], 0)
            write(b, x=51)
            with self.assertRaisesRegex(ValueError, "grid"):
                pair(a, b, box)
            write(b, epsg=3153)
            with self.assertRaisesRegex(ValueError, "coordinate"):
                pair(a, b, box)

    def test_rounding_masks_and_cutoffs(self):
        a = np.array([720, 720, 720, 720, np.nan, np.nan, 720], "f4")
        b = np.array([720.01, 719.9, 720.50, 719.49, np.nan, 733, 720], "f4")
        z = stats(a, b)
        self.assertEqual(z, dict(cells=7, common=5, mask_changed=1, changed=4, over_1=3,
                                 over_10=2, over_50=1, max_hundredths=51, sum_hundredths=112))


if __name__ == "__main__":
    unittest.main()
