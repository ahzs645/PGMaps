"""Regression checks for alternative crown labels and the source point index."""

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
import numpy as np
import rasterio
from rasterio.transform import from_origin
from shapely.geometry import box, mapping

from assess_inventory import AssignmentIndex, assigned
from refine_crowns import refine, inventory, check_grid, write_sheet, PRESETS
from refinement_blocks import block_points
from faib_sources import SOUTH, SOURCES


class RefinementTests(unittest.TestCase):
    def setUp(self):
        self.tr = from_origin(0, 15, 1, 1)
        self.labels = np.zeros((15, 22), dtype="i4")
        self.labels[2:13, 2:17] = 1
        self.labels[2:13, 17:20] = 2
        self.labels[:1, :] = -1
        r, c = np.indices(self.labels.shape)
        self.z = np.maximum(
            25 - np.hypot(r - 7, c - 5), 23 - np.hypot(r - 7, c - 13)
        ).astype("f4")
        self.z[self.labels <= 0] = 0
        self.table = np.array([[1, 5.5, 7.5, 25, 165, 1], [2, 23.5, 7.5, 19, 33, 0]])

    def test_round_trip_preserves_parent_ownership_and_seam(self):
        for preset in PRESETS:
            grid, children = refine(self.labels, self.z, self.table, self.tr, preset)
            self.assertEqual(len(children), 1)
            rows = inventory(grid, self.table, children, self.tr)
            self.assertEqual(rows[2, 6], 1)
            self.assertEqual(rows[2, 0], 3)
            self.assertEqual(grid[7, 5], 1)
            self.assertEqual(grid[7, 13], 3)
            np.testing.assert_array_equal(np.where(grid == 3, 1, grid), self.labels)
            with TemporaryDirectory() as folder:
                write_sheet(Path(folder), preset, grid, rows, self.tr)
                with rasterio.open(Path(folder) / ("pg-" + preset + ".tif")) as f:
                    self.assertEqual(f.crs.to_epsg(), 3153)
                    check_grid(f.read(1), rows, f.transform)

    def test_rejects_unsupported_spike_and_off_sheet_top(self):
        r, c = np.indices(self.z.shape)
        one = 25 - np.hypot(r - 7, c - 5)
        one[7, 13] = 33
        for table, z in [(self.table, one), (self.table * [1, 1, 1, 1, 1, 0], self.z)]:
            for preset in PRESETS:
                grid, added = refine(self.labels, z, table, self.tr, preset)
                self.assertEqual(len(added), 0)
                np.testing.assert_array_equal(grid, self.labels)

    def test_bad_inputs(self):
        with self.assertRaises(ValueError):
            check_grid(self.labels, self.table + np.array([0, 0, 0, 0, 1, 0]), self.tr)
        with self.assertRaises(ValueError):
            check_grid(self.labels, self.table + np.array([0, 12, 0, 0, 0, 0]), self.tr)

    def test_source_order_edges_and_zero_labels(self):
        p = np.zeros((7, 11))
        p[:, 0] = [0, 1, 1, 2, -1, 1, 0]
        p[:, 1] = [1, 0, 0.25, 0, 0.4, 0.5, 0]
        p[:, 3] = [2, 2, 1.9, 2, 5, 7, 4]
        p[:, 5] = [0, -1, 0, 4, 0, -1, -1]
        index = AssignmentIndex(p)
        crown = dict(
            geometry=mapping(box(0, 0, 1, 1)), properties=dict(method="pg-conservative")
        )
        tree = dict(properties=dict(method="sat", label=0, point_count=3))
        for obj, indices in ((tree, [0, 2, 4]), (crown, [0, 1, 5, 6])):
            np.testing.assert_array_equal(assigned(obj, p, index), indices)
            np.testing.assert_array_equal(assigned(obj, p, index), assigned(obj, p))

    def test_blocks_cross_panels_and_exclude_top_right_edges(self):
        with TemporaryDirectory() as d:
            cache = Path(d)
            for i in [0, 1]:
                for j in [0, 1]:
                    np.save(
                        cache / f"{i}_{j}.npy",
                        np.array(
                            [
                                [17500 if i == 0 else 0, 17500 if j == 0 else 0, 200],
                                [2500, 2500, 300],
                            ],
                            dtype="u2",
                        ),
                    )
            xyz = block_points(cache, 175, 175)
            np.testing.assert_array_equal(
                xyz, [[0, 0, 2], [0, 25, 2], [25, 0, 2], [25, 25, 2]]
            )
            manifest = cache / "complete.json"
            manifest.write_text(json.dumps(dict(sources=SOURCES, panels={"0_0": 8})))
            with self.assertRaisesRegex(ValueError, "Wrong regional"):
                block_points(cache, 0, 0, sheet=SOUTH)
            with self.assertRaisesRegex(ValueError, "Invalid point panel"):
                block_points(cache, 0, 0, sheet="093G086442")


if __name__ == "__main__":
    unittest.main()
