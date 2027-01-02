import gzip
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))

import inventory_points  # noqa: E402
import inventory_returns as returns  # noqa: E402

CORE = dict(source_sha256="a" * 64, run_id="run", chunk="1-2", points=[[]] * 4)
FIELDS = dict(
    intensity=np.array([0, 65535, 3, 3], dtype="u2"),
    returns=np.array([0x11, 0xFF, 0x21, 0x22], dtype="u1"),
    classification=np.array([255, 0, 2, 12], dtype="u1"),
    scan_angle=np.array([-32768, 32767, 0, -1], dtype="i2"),
    point_source=np.array([10005, 20006, 10005, 0], dtype="u2"),
    gps_time=np.array([404928282.123456789, 404930415.5, 0.0, -1e-9], dtype="f8"),
)


class ReturnFieldTests(unittest.TestCase):
    def test_round_trip_keeps_every_bit(self):
        blob = returns.encode(CORE, FIELDS)
        header, fields = returns.decode(blob)
        self.assertEqual(header, dict(source_sha256="a" * 64, run_id="run", chunk="1-2", n=4))
        for name, values in FIELDS.items():
            self.assertEqual(fields[name].tobytes(), values.tobytes(), name)
        self.assertEqual(blob, returns.encode(CORE, FIELDS))

    def test_refuses_what_it_cannot_keep(self):
        with self.assertRaisesRegex(ValueError, "change"):
            returns.encode(CORE, {**FIELDS, "intensity": np.array([0, 1, 2, 70000])})
        with self.assertRaisesRegex(ValueError, "cover"):
            returns.encode(CORE, {**FIELDS, "returns": FIELDS["returns"][:3]})
        raw = gzip.decompress(returns.encode(CORE, FIELDS))
        with self.assertRaises(ValueError):
            returns.decode(gzip.compress(raw + b"0"))

    def test_shipped_files_belong_to_their_cores(self):
        cores = sorted((Path(__file__).parents[2] / returns.POINTS).glob("*.grid"))
        self.assertEqual(len(cores), 7)
        for path in cores:
            core = inventory_points.decode(path.read_bytes())
            header, fields = returns.decode(path.with_suffix(".returns").read_bytes())
            self.assertEqual(header, {k: core[k] for k in ("source_sha256", "run_id", "chunk")} | {"n": len(core["points"])})
            number, count = fields["returns"] & 15, fields["returns"] >> 4
            self.assertTrue(((number >= 1) & (number <= count)).all())


if __name__ == "__main__":
    unittest.main()
