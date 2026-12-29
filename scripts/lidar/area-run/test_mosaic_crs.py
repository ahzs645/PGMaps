"""Exercise tile receipts without starting a Colab session. Requires pyproj."""

import json
import sys
import tempfile
import unittest
from importlib.util import find_spec
from pathlib import Path

from pyproj import CRS
from pyproj.exceptions import CRSError

sys.path.insert(0, str(Path(__file__).resolve().parent))
from run_mosaic_on_colab import tiles_crs  # noqa: E402


class MosaicCrs(unittest.TestCase):
    def read(self, value, fallback="EPSG:3153"):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            run = root / "run"
            run.mkdir()
            (run / "failed.json").write_text("{}")
            (run / "tile.json").write_text(json.dumps({"crs": value}))
            return tiles_crs(root, fallback)

    def test_authority_string_from_tile_writer(self):
        self.assertEqual(self.read(CRS.from_epsg(3157).to_string()).to_epsg(), 3157)

    def test_projected_wkt(self):
        self.assertEqual(self.read(CRS.from_epsg(3157).to_wkt()).to_epsg(), 3157)

    def test_compound_wkt_uses_horizontal_component(self):
        compound = CRS.from_user_input("EPSG:3157+6647")
        self.assertEqual(self.read(compound.to_wkt()), compound.sub_crs_list[0])

    def test_missing_crs_uses_supplied_fallback(self):
        self.assertEqual(self.read(None).to_epsg(), 3153)

    def test_bad_crs_is_not_silently_replaced(self):
        with self.assertRaises(CRSError):
            self.read("EPSG:invalid")


@unittest.skipUnless(find_spec("osgeo"), "requires the mosaic VM's GDAL bindings")
class MosaicLabels(unittest.TestCase):
    def label(self, crs):
        from mosaic import crs_label, osr

        srs = osr.SpatialReference()
        self.assertEqual(srs.SetFromUserInput(crs), 0)
        return crs_label(srs)

    def test_other_projection_does_not_inherit_a_vertical_datum(self):
        self.assertEqual(self.label("EPSG:3153"), "EPSG:3153")

    def test_compound_label_includes_vertical_crs(self):
        self.assertIn("EPSG:3157 + CGVD2013", self.label("EPSG:3157+6647"))
