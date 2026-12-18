import argparse
import json
import tempfile
import unittest
from pathlib import Path

import laspy
import numpy as np
from pyproj import CRS

from crown_review import (
    basins,
    crown_groups,
    fine_markers,
    from_las,
    tiles,
    validate_review,
    write_review,
)


class CrownReviewTests(unittest.TestCase):
    def test_shallow_bridge_and_low_saddle(self):
        rc = np.array([[2, 1], [2, 5]])
        for saddle, expected in ((18.8, [0, 0]), (14.0, [0, 1])):
            h = np.zeros((5, 7))
            h[2, 1:6] = [20, 19, saddle, 19, 19]
            t, _ = basins(h, rc, 1, sigma=0)
            np.testing.assert_allclose(t["drop"], [20, 19 - saddle], atol=1e-5)
            np.testing.assert_equal(
                crown_groups([[0, 0, 20], [1, 0, 19]], t["drop"]), expected
            )

    def test_short_neighbour_and_tall_pair(self):
        p = [[0, 0, 29], [2, 0, 27], [0, 1, 8], [10, 0, 29], [11, 0, 26]]
        np.testing.assert_equal(
            crown_groups(p, [2, 0.4, 0.1, 10, 1.4]), [0, 0, 2, 3, 4]
        )

    def test_no_chain_or_tie_cycle(self):
        np.testing.assert_equal(
            crown_groups([[0, 0, 30], [2, 0, 30], [4, 0, 30]], [0, 0, 0]), [0, 0, 2]
        )

    def test_one_peak_on_seam(self):
        a = np.zeros((100, 100), dtype="f")
        a[49:52, 49:52] = 10
        a[50, 50] = 16
        self.assertEqual(len(list(tiles(a, core=50))), 1)
        self.assertEqual(list(tiles(a, core=50)), list(tiles(a)))

    def test_empty_inputs_and_validation(self):
        empty = np.empty((0, 3))
        self.assertEqual(len(crown_groups(empty, [])), 0)
        self.assertEqual(len(fine_markers(np.zeros((7, 9)))), 0)
        with self.assertRaises(ValueError):
            crown_groups([[0, 0, np.nan]], [0.1])
        with self.assertRaises(ValueError):
            basins(np.zeros((3, 3)), np.array([[2, 2], [2, 2]]), 0.25)
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp) / "out.geojson"
            self.assertEqual(
                write_review(np.zeros((20, 20)), 259000, 330000, 6514, "fixture", d)[
                    "features"
                ],
                [],
            )
            with self.assertRaises(SystemExit):
                validate_review(
                    argparse.ArgumentParser(), argparse.Namespace(crown_review_out=d)
                )

    def test_normalized_and_absolute_coordinates_agree(self):
        with tempfile.TemporaryDirectory() as tmp:
            a = Path(tmp)
            for ground in [0, 100]:
                hdr = laspy.LasHeader(point_format=3, version="1.2")
                hdr.add_crs(CRS.from_epsg(6514))
                q = laspy.LasData(hdr)
                x, y = np.mgrid[:32, :32]
                q.x = 260000.05 + x.ravel() / 4
                q.y = 330000.05 + y.ravel() / 4
                q.z = ground + np.maximum(0, 24 - np.hypot(x - 14, y - 14) * 2).ravel()
                q.write(a / "fixture.las")
                kwargs = (
                    {}
                    if not ground
                    else {
                        "ground": np.full((8, 8), ground, dtype=float),
                        "valid": np.ones((8, 8), bool),
                        "origin": (260000, 330008),
                    }
                )
                from_las(
                    a / "fixture.las", 6514, "fixture", a / f"{ground}.json", **kwargs
                )
            j = json.loads((a / "0.json").read_text())
            self.assertEqual(j["candidate_count"], 1)
            self.assertEqual(j, json.loads((a / "100.json").read_text()))


if __name__ == "__main__":
    unittest.main()
