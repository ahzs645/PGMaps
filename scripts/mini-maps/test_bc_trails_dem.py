"""Offline regression tests for the optional Copernicus sampling pass."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import shapely

import bc_trails_dem as dem
from build_bc_trails import add_terrain


class TerrainTest(unittest.TestCase):
    def test_metric_intervals_even_after_a_bend(self):
        line = shapely.LineString([(0, 0), (0, 30), (0, 30), (60, 30)])
        np.testing.assert_allclose(dem.sample_points(line), [(0, 0), (0, 30), (30, 30), (60, 30)])
        with self.assertRaises(ValueError):
            dem.sample_points(shapely.LineString([(1, 2), (1, 2)]))

    def test_crossing_both_post_grids_at_fifty_degrees(self):
        x = np.array([-123.0001, -123.0, -124.9998, -129.00003])
        y = np.array([50.00012, 50, 49.9999, 60.0001])
        xs, ys, total = np.zeros_like(x), np.zeros_like(x), np.zeros_like(x)
        for south, west, row, col, weight in dem.neighbours(x, y):
            width = np.where(south < 50, 3600, np.where(south < 60, 2400, 1800))
            self.assertTrue(np.all((row >= 0) & (row < 3600) & (col >= 0) & (col < width)))
            xs += weight * (west + col / width)
            ys += weight * (south + 1 - row / 3600)
            total += weight
        np.testing.assert_allclose(xs, x, rtol=0, atol=1e-10)
        np.testing.assert_allclose(ys, y, rtol=0, atol=1e-10)
        np.testing.assert_allclose(total, 1)

    def test_missing_tile_never_fetches_without_explicit_flag(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(dem.subprocess, "run") as run:
            with self.assertRaises(FileNotFoundError):
                dem.fetch_tiles([(-123, 53)], Path(folder), False)
            run.assert_not_called()

    def test_separate_segments_do_not_count_a_gap_as_a_hill(self):
        stats = dem.statistics([np.array([10.0, 14.0]), np.array([999.0, 989.0])], 600)
        self.assertEqual(stats, dict(terrain="cop30-parts", climb=4, descent=10))

    def test_descent_and_ascent_use_all_posts_before_chart_reduction(self):
        raw = np.array([0.0, 10.0, 10.0, 0.0] * 100 + [0.0])
        stats = dem.statistics([raw], 12000)
        self.assertEqual(len(stats["profile"]), 101)
        self.assertEqual(stats["climb"], 502.5)
        self.assertEqual(stats["descent"], stats["climb"])
        self.assertEqual(stats["grade"], 0)

    def test_provider_statistics_and_non_trail_features(self):
        terrain = {7: dem.statistics([np.array([901.0, 900.0, 882.0])], 60)}
        props = dict(length_m=60, difficulty="Easy")
        row = dict(distance=75, climb=12, descent=6, grade=8, relative=True, profile=[0, 2, 1])
        add_terrain(7, "trailforks-overview", row, props, terrain)
        self.assertEqual(props["hike_m2"], 900)
        self.assertEqual(row["terrain"], "cop30-profile")
        self.assertNotIn("relative", row)
        self.assertEqual(row["profile"][0], 901)
        for layer, difficulty, route in [
            ("fsr", "", "Access road"),
            ("paths", "Chair lift", "Chair lift"),
        ]:
            props = dict(length_m=60, difficulty=difficulty)
            row = {}
            add_terrain(7, layer, row, props, terrain)
            self.assertEqual(row["route"], route)
            self.assertNotIn("hike_m2", props)
            self.assertEqual(row["climb"], 0)
            self.assertEqual(row["descent"], 19)
