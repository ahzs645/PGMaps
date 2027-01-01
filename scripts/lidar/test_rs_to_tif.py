"""Round trip rs_tile float grids through the FAIB and PGMaps exports."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin


class RustGridExportTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.src = Path(folder.name)
        grid = {"x0": 512012, "y1": 5971123, "width": 3, "height": 2, "res": 0.5}
        (self.src / "rs_tile.json").write_text(json.dumps({"grid": grid}))
        self.bem = np.array([[750, 751.25, np.nan], [0, -1, 752]], dtype="<f4")
        self.chm = np.array([[0, np.nan, 5], [2.5, 7, 0]], dtype="<f4")
        self.bem.tofile(self.src / "bem.f32")
        self.chm.tofile(self.src / "chm.f32")
        self.script = Path(__file__).parent / "speed" / "rs_to_tif.py"

    def convert(self, *args, check=True):
        return subprocess.run(
            [sys.executable, self.script, self.src, *args],
            capture_output=True,
            text=True,
            check=check,
        )

    def test_single_bands_match_the_existing_two_band_format(self):
        pair = self.src / "faib.tif"
        self.convert("EPSG:3157", pair)
        with rasterio.open(pair) as src:
            self.assertEqual(src.descriptions, ("BEM", "CHM"))
            np.testing.assert_equal(src.read(), np.stack((self.bem, self.chm)))
        dest = self.src / "viewer"
        self.convert(pair, "--split", dest)
        for file, band, expected in (
            ("bare-earth.tif", "BEM", self.bem),
            ("canopy-height.tif", "CHM", self.chm),
        ):
            with self.subTest(band=band), rasterio.open(dest / file) as src:
                self.assertEqual(src.descriptions, (band,))
                self.assertEqual(src.dtypes, ("float32",))
                self.assertEqual(src.crs.to_epsg(), 3157)
                self.assertEqual(src.transform, from_origin(512012, 5971123, 0.5, 0.5))
                self.assertTrue(np.isnan(src.nodata))
                np.testing.assert_equal(src.read(1), expected)
                np.testing.assert_equal(src.read_masks(1) > 0, np.isfinite(expected))

    def test_malformed_second_grid_leaves_no_first_output(self):
        dest = self.src / "viewer"
        (self.src / "chm.f32").write_bytes(self.chm.tobytes()[:-1])
        run = self.convert("3157", "--split", dest, check=False)
        self.assertNotEqual(run.returncode, 0)
        self.assertIn("chm.f32 does not match", run.stderr)
        self.assertFalse((dest / "bare-earth.tif").exists())
