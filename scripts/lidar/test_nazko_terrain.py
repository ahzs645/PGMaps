"""Run with NAZKO_HAR=/path/to/3dtrees.earth.har for full GDAL verification."""

import hashlib
import os
import tempfile
import unittest
from pathlib import Path

import numpy as np

import prepare_nazko_terrain as terrain


class NazkoTerrainTests(unittest.TestCase):
    def test_only_explicit_repeated_trailer_is_restored(self):
        prefix = b"BLOCK_TRAILER=LAST_4_BYTES_REPEATED\ncompressed"
        complete = prefix + prefix[-4:]
        digest = hashlib.sha256(complete).hexdigest()
        self.assertEqual(
            terrain.reconstruct_cog({20: prefix[20:], 0: prefix[:22]}, len(complete), digest),
            complete,
        )
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            terrain.reconstruct_cog({0: prefix[:-1]}, len(complete), digest)
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            terrain.reconstruct_cog({0: b"random"}, 10, digest)

    def test_missing_conflicting_and_corrupted_bytes_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "Gap"):
            terrain.reconstruct_cog({0: b"xx", 3: b"x"}, 4, "ignored")
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            terrain.reconstruct_cog({0: b"xx", 1: b"yy"}, 3, "ignored")
        with self.assertRaisesRegex(ValueError, "checksum"):
            terrain.reconstruct_cog({0: b"xx"}, 2, "incorrect")

    def test_row_major_zero_negative_and_no_data(self):
        cells = np.array([[0.0, -0.102, -999999], [np.nan, np.inf, 0.60745]])
        self.assertEqual(
            terrain.numeric_cells(cells, -999999),
            [0, -0.102, None, None, None, 0.60745],
        )

    @unittest.skipUnless(os.getenv("NAZKO_HAR"), "Optional original-capture verification")
    def test_complete_grid_and_native_registration(self):
        result = terrain.build_terrain(Path(os.environ["NAZKO_HAR"]))
        self.assertEqual((result["west"], result["north"]), (1163610, 886189))
        self.assertEqual((result["width"], result["height"], result["resolution"]), (101, 101, 1))
        values = result["values"]
        self.assertEqual(len(values), 10_201)
        self.assertEqual(values.count(None), 0)
        self.assertEqual(values.count(0), 9_203)
        self.assertEqual(values[2933], 0.60745)
        self.assertEqual(values[-1], -0.0392)
        with tempfile.TemporaryDirectory() as folder:
            digest = terrain.write_preview(result, Path(folder) / "terrain.json.gz")
        self.assertEqual(digest, "ab8965628d7de250ab4500fd1a8d405f69364fb5ef7ab00fad637c7b3b53971a")


if __name__ == "__main__":
    unittest.main()
