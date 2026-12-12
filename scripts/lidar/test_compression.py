"""Keep ranking logic independent of optional codecs and cloud files."""

import base64
import gzip
from importlib.util import find_spec
import json
from pathlib import Path
import tempfile
import unittest

from score_compression import WEIGHTS, score


class Grading(unittest.TestCase):
    def test_weights_and_relative_costs(self):
        self.assertTrue(all(sum(w) == 100 for w in WEIGHTS.values()))
        obs = {"bytes": 2, "write_ms": 4, "read_ms": 9}
        raw = {"bytes": 4, "write_ms": 1, "read_ms": 1}
        rows = score("points", [{"stats": {"LAZ parallel": obs, "LAS": raw}}] * 2)
        self.assertEqual(rows[0]["bytes"], 4)
        self.assertEqual(rows[0]["factors"], [1, 1 / 3, 1 / 2, 0, 1])
        self.assertAlmostEqual(rows[0]["score"], 8.5)
        self.assertAlmostEqual(rows[1]["saved"], 0)

    def test_incomplete_or_changed_product_cannot_set_the_best_cost(self):
        good = dict(bytes=100, read_ms=4, write_ms=5, window_ms=1, exact=True)
        cases = [
            {
                "stats": {
                    "Current DEFLATE": good,
                    "lossy": dict(good, bytes=1, exact=False),
                    "absent": {"error": "codec missing"},
                }
            }
        ]
        rows = score("metrics", cases)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["score"], 10)
        with self.assertRaises(ValueError):
            score("metrics", cases + [{"stats": {"Current DEFLATE": good}}])

    def test_transfer_rate_changes_scratch_choice(self):
        stats = {
            "Uncompressed": dict(bytes=1000000, read_ms=0.001, write_ms=0.001),
            "Shuffled LZ4": dict(bytes=500000, read_ms=2, write_ms=2),
        }
        self.assertEqual(
            score("stage", [dict(stats=stats)], 50)[0]["method"], "Shuffled LZ4"
        )
        self.assertEqual(
            score("stage", [dict(stats=stats)], 2000)[0]["method"], "Uncompressed"
        )


@unittest.skipUnless(
    all(find_spec(p) for p in ("pyarrow", "lz4", "brotli", "zstandard", "laspy")),
    "optional benchmark dependencies",
)
class Lossless(unittest.TestCase):
    def test_unsigned_row_wrap_and_unassigned_labels(self):
        from benchmark_compression_cache import cached

        pts = [
            [0, 0, 0, 0, n, label, 0, -1, 0, 0, 0]
            for n, label in [(2**32 - 1, -1), (0, 0), (12, 2**31 - 1), (3, -1)]
        ]
        blob = json.dumps(
            dict(source_sha256="abc", run_id="run", chunk="0-1", points=pts)
        ).encode()
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "points.json"
            path.write_text(
                json.dumps(
                    dict(
                        encoding="gzip-base64",
                        data=base64.b64encode(gzip.compress(blob)).decode(),
                    )
                )
            )
            result = cached(path, 1)
            self.assertIn("Delta NPZ Zstd 1", result["stats"])

    def test_partial_record(self):
        from benchmark_compression_cache import stage

        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "bad.bin"
            path.write_bytes(bytes(15))
            with self.assertRaises(ValueError):
                stage(path, 1)


if __name__ == "__main__":
    unittest.main()
