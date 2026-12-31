"""Ground class semantics, registration and export."""

import tempfile
import unittest
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_origin

from ground_confidence import CLASSES, ground_classes, publish_ground_confidence


class GroundConfidenceTest(unittest.TestCase):
    def test_observed_footprint_and_measured_zero(self):
        terrain = np.array([[0, 8, np.nan, 3, -9, 4]])
        distance = np.array([[0, 2, 30, np.nan, 0, -1]])
        np.testing.assert_array_equal(
            ground_classes(distance, terrain), [[1, 2, 3, 0, 1, 0]]
        )
        with self.assertRaises(ValueError):
            ground_classes(distance[:, 1:], terrain)

    def test_source_grid_and_discrete_preview(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)

            def write(name, data, x=10):
                with rasterio.open(
                    out / name,
                    "w",
                    driver="GTiff",
                    width=2,
                    height=2,
                    count=1,
                    nodata=-9999,
                    transform=from_origin(x, 52, 1, 1),
                    crs="EPSG:3857",
                    dtype="float32",
                ) as f:
                    f.write(np.array(data, dtype="float32"), 1)

            write("dtm-1m.tif", [[0, 12], [-9999, -9999]])
            write("ground-support-distance.tif", [[0, 4], [35.25, -9999]])
            summary = {
                "rasters": {},
                "downloads": [],
                "sample_grid": {
                    "width": 4,
                    "height": 4,
                    "bounds_mercator": [10, 50, 12, 52],
                },
            }
            distance, maximum = publish_ground_confidence(out, summary)
            np.testing.assert_equal(distance, [[0, 4], [35.25, np.nan]])
            self.assertEqual(maximum, 36)
            self.assertEqual(summary["observed_cells"], 3)
            for key in [
                "ground_observed_cells",
                "ground_interpolated_cells",
                "ground_missing_cells",
            ]:
                self.assertEqual(summary[key], 1)
            with rasterio.open(out / "ground-confidence.tif") as f:
                np.testing.assert_array_equal(f.read(1), [[1, 2], [3, 0]])
                self.assertEqual(f.nodata, 0)
                self.assertEqual(f.crs.to_epsg(), 3857)
                self.assertEqual(f.tags(1)["class_3"], "Missing")
                self.assertEqual(f.transform, from_origin(10, 52, 1, 1))
            colors = [(*bytes.fromhex(c[1:]), 255) for _, c in CLASSES]
            with Image.open(out / "confidence.png") as im:
                self.assertEqual(im.size, (4, 4))
                self.assertEqual(
                    set(map(tuple, np.asarray(im).reshape(-1, 4))),
                    {*colors, (0, 0, 0, 0)},
                )
            with self.assertRaisesRegex(ValueError, "disagree"):
                publish_ground_confidence(out, dict(summary, ground_observed_cells=2))
            write("ground-support-distance.tif", [[0, 4], [40, -9999]], 11)
            with self.assertRaisesRegex(ValueError, "same grid"):
                publish_ground_confidence(out, summary)


if __name__ == "__main__":
    unittest.main()
