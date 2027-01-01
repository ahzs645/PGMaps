"""Set NAZKO_DETAIL_DIR to verify all 25 generated members, one at a time."""

import gzip
import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path

import numpy as np

import prepare_nazko_detail as detail


def row(x, y, index):
    return [
        x, y, -0.1, index, 8, 64, 255, 2, 2, 2, 3, 12, 0, 1, 0, 2, 255, 0.75, 0, -1,
        412198258.1234568, 64001, 77, -5998, 2, 3, 8,
    ]


def fixture():
    return [row((i % 5) * 20, (i // 5) * 20, i) for i in range(25)]


def read_members(directory):
    index = json.loads((directory / "detail-index.json").read_bytes())
    with (directory / "Nazko-detail.pgmaps").open("rb") as file:
        for entry in index:
            if entry["offset"] != file.tell():
                raise ValueError("Invalid offset")
            compressed = file.read(entry["bytes"])
            if hashlib.sha256(compressed).hexdigest() != entry["sha256"]:
                raise ValueError("Invalid member digest")
            yield entry, json.loads(gzip.decompress(compressed))
        if file.read(1):
            raise ValueError("Unexpected trailing bytes")


class DetailTests(unittest.TestCase):
    def test_partial_hierarchies_cannot_produce_a_smaller_sample(self):
        with self.assertRaisesRegex(ValueError, "Truncated hierarchy"):
            detail.detail_nodes(detail.NODE.pack(0, 0b01010101, 44_128, 10, 1))
        with self.assertRaisesRegex(ValueError, "Incomplete level"):
            detail.detail_nodes(detail.NODE.pack(0, 0b01000001, 44_128, 10, 1))
        with self.assertRaisesRegex(ValueError, "Unexpected level size"):
            detail.detail_nodes(detail.NODE.pack(0, 0b01010101, 42, 10, 1))

    def test_boundaries_split_at_twenty_metres_and_keep_plot_coordinates(self):
        rows = fixture()
        extras = [row(19.9999, 1, 88), row(80, 99.99995, 89)]
        members = detail.tile_members([rows, extras])
        self.assertEqual(len(members), 25)
        self.assertEqual(sum(count for _, count in members), 27)
        self.assertEqual(json.loads(gzip.decompress(members[0][0]))["points"], [rows[0], extras[0]])
        self.assertEqual(json.loads(gzip.decompress(members[1][0]))["points"], [rows[1]])
        self.assertEqual(json.loads(gzip.decompress(members[24][0]))["points"], [rows[24], extras[1]])

    def test_member_offsets_are_bytes_and_digest_is_compressed(self):
        members = detail.tile_members([fixture()])
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            detail.write_members(members, directory)
            saved = list(read_members(directory))
            self.assertEqual(len(saved), 25)
            for i, (entry, obj) in enumerate(saved, start=1):
                self.assertEqual((entry["tile"], obj["tile"], entry["count"]), (i, i, 1))
                self.assertEqual(obj["schema"], "nazko-tile-v2")
                self.assertEqual(obj["sourceCount"], 20_327_256)
                self.assertEqual(obj["origin"], list(detail.ORIGIN))
                self.assertEqual(obj["points"], [fixture()[i - 1]])
            pack = directory / "Nazko-detail.pgmaps"
            with pack.open("r+b") as file:
                file.write(b"x")
            with self.assertRaisesRegex(ValueError, "digest"):
                list(read_members(directory))

    def test_missing_tiles_and_out_of_plot_coordinates_fail(self):
        with self.assertRaisesRegex(ValueError, "Missing tile"):
            detail.tile_members([fixture()[:-1]])
        with self.assertRaisesRegex(ValueError, "column count"):
            detail.tile_members([fixture(), [row(1, 2, 29)[:20]]])
        for x, y in [(-0.0001, 0), (0, 100)]:
            with self.assertRaisesRegex(ValueError, "outside plot"):
                detail.tile_members([fixture(), [row(x, y, 90)]])

    @unittest.skipUnless(os.getenv("NAZKO_DETAIL_DIR"), "Optional detail package readback")
    def test_all_members_and_source_rows(self):
        directory = Path(os.environ["NAZKO_DETAIL_DIR"])
        seen = np.zeros(detail.SOURCE_COUNT, dtype=bool)
        counts = []
        for entry, obj in read_members(directory):
            tile = len(counts) + 1
            self.assertEqual(entry["tile"], tile)
            self.assertEqual(obj["tile"], tile)
            self.assertEqual(obj["schema"], "nazko-tile-v2")
            self.assertEqual(obj["sourceCount"], detail.SOURCE_COUNT)
            self.assertEqual(obj["origin"], list(detail.ORIGIN))
            rows = np.asarray(obj["points"])
            counts.append(len(rows))
            self.assertEqual(rows.shape, (entry["count"], 27))
            self.assertTrue(np.all(np.isfinite(rows)))
            self.assertTrue(np.all(rows[:, 20] > 0))
            self.assertTrue(np.all(rows[:, [21, 22, 24]] == 0))
            self.assertTrue(np.all(rows[:, 21:] == np.trunc(rows[:, 21:])))
            self.assertTrue(np.all((rows[:, 23] >= -5998) & (rows[:, 23] <= 5833)))
            self.assertTrue(np.all((rows[:, 25:] >= 0) & (rows[:, 25:] <= 10)))
            self.assertTrue(np.all((rows[:, :2] >= 0) & (rows[:, :2] < 100)))
            self.assertTrue(np.all(1 + rows[:, 0] // 20 + 5 * (rows[:, 1] // 20) == tile))
            ids = rows[:, 3].astype(int)
            self.assertTrue(np.all((ids == rows[:, 3]) & (ids >= 0) & (ids < detail.SOURCE_COUNT)))
            self.assertEqual(np.unique(ids).size, len(ids))
            self.assertFalse(seen[ids].any())
            seen[ids] = True
        self.assertEqual(len(counts), 25)
        self.assertEqual(seen.sum(), 3_242_039)


if __name__ == "__main__":
    unittest.main()
