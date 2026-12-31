import hashlib
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import laspy
import numpy as np
from pyproj import CRS
from pyproj.crs import CompoundCRS

import process
from process import height_profile, interpolate_ground


class PointProcessingTests(unittest.TestCase):
    def test_half_open_bands_match_original_histogram_at_every_boundary(self):
        edges = np.array([0.5, 2, 5, 15, 30])
        heights = np.r_[
            -1, np.nextafter(edges, -np.inf), edges, np.nextafter(edges, np.inf), 80
        ]
        for points in (heights[::-1], heights[:0]):
            expected, _ = np.histogram(points, bins=np.r_[-np.inf, edges, np.inf])
            np.testing.assert_array_equal(height_profile(points), expected)

    def test_format_6_laz_preserves_ground_maxima_flags_and_return_weights(self):
        header = laspy.LasHeader(point_format=6, version="1.4")
        header.add_crs(CompoundCRS("test", [CRS(3157), CRS(6647)]))
        header.offsets = [511000, 5971000, 600]
        cloud = laspy.LasData(header)
        r, c = np.indices((30, 30))
        # One last return per cell plus repeated hits over the centre. The
        # tallest four must be rejected by class or withheld flag in both scans.
        cloud.x = 511000.5 + np.r_[c.ravel(), np.full(7, 15)]
        cloud.y = 5971029.5 - np.r_[r.ravel(), np.full(7, 15)]
        cloud.z = 600 + np.r_[np.zeros(900), 2, 9.37, 5, 20, 21, 22, 23]
        cloud.classification = np.r_[np.full(900, 2), 1, 1, 1, 7, 12, 18, 1]
        cloud.withheld = np.r_[np.zeros(906, dtype=int), 1]
        cloud.return_number = np.r_[np.full(900, 2), 1, 1, 2, 1, 1, 1, 1]
        cloud.number_of_returns = np.full(907, 2)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "test.laz"
            cloud.write(source)
            digest = hashlib.sha256(source.read_bytes()).hexdigest()
            argv = ["process.py", "--source", str(source), "--output", str(root)]
            with (
                patch.object(process, "SOURCE_SHA", digest),
                patch("sys.argv", argv),
                redirect_stdout(io.StringIO()),
            ):
                process.main()
            with np.load(root / "analysis-grids.npz") as grids:
                self.assertTrue(np.all(grids["dtm"] == 600))
                self.assertEqual(grids["dsm"][15, 15], np.float32(609.37))
                self.assertEqual(grids["cover"][15, 15], 50)
                self.assertEqual(np.isfinite(grids["cover"]).sum(), 1)
            summary = json.loads((root / "summary.json").read_text())
            self.assertEqual(
                summary["return_height_profile"]["counts"], [900, 0, 1, 2, 0, 0]
            )


class TerrainInterpolationTests(unittest.TestCase):
    def test_sloping_ground_under_a_roof_is_interpolated_not_flattened(self):
        row, col = np.indices((41, 41))
        plane = 600 + col * 0.2 + row * 0.1
        terrain = plane.copy()
        terrain[12:29, 12:29] = np.nan
        result, distance, filled = interpolate_ground(
            terrain, np.ones(terrain.shape, dtype=bool), 1
        )
        self.assertTrue(filled[20, 20])
        self.assertGreater(distance[20, 20], 5)
        np.testing.assert_allclose(result, plane, atol=1e-6)

    def test_a_wide_unsupported_hole_remains_no_data(self):
        terrain = np.full((61, 61), 600.0)
        terrain[5:56, 5:56] = np.nan
        observed = np.ones(terrain.shape, dtype=bool)
        result, _, _ = interpolate_ground(
            terrain, observed, 1, max_distance=5, max_edge=20
        )
        self.assertTrue(np.isnan(result[30, 30]))
        self.assertTrue(np.isfinite(result[4, 30]))

    def test_missing_cells_outside_the_observed_footprint_stay_missing(self):
        terrain = np.full((31, 31), 600.0)
        terrain[:4] = np.nan
        observed = np.ones(terrain.shape, dtype=bool)
        observed[:4] = False
        result, _, filled = interpolate_ground(terrain, observed, 1)
        self.assertTrue(np.isnan(result[:4]).all())
        self.assertFalse(filled[:4].any())


if __name__ == "__main__":
    unittest.main()
