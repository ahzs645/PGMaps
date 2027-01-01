"""Run with NAZKO_HAR=/path/to/3dtrees.earth.har for the optional offline readback."""

import gzip
import hashlib
import json
import os
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np

import prepare_nazko_preview as preview


def grid():
    features = []
    for i in range(25):
        x = preview.ORIGIN[0] + (i % 5) * 20
        y = preview.ORIGIN[1] + (i // 5) * 20
        ring = [[x, y], [x + 20, y], [x + 20, y + 20], [x, y + 20], [x, y]]
        props = dict.fromkeys(preview.METRICS, 0)
        props.update(tile_id=i + 1, tile_xmin=x, tile_ymin=y, edge_tile=False, n_tiles_plot=25)
        props.update(file="omit", sensor="omit", country="omit", other="omit")
        features.append({"properties": props, "geometry": {"type": "Polygon", "coordinates": [ring]}})
    return {"crs": {"properties": {"name": "urn:ogc:def:crs:EPSG::3005"}}, "features": features}


class NazkoPreviewTests(unittest.TestCase):
    def test_only_reviewed_capture_is_accepted(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "different.har"
            source.write_bytes(b"not a capture")
            with self.assertRaisesRegex(ValueError, "checksum"):
                preview.selected_responses(source)

    def test_response_ranges_are_inclusive_and_cannot_be_truncated_or_repeated(self):
        header = {"name": "Content-Range", "value": "bytes 10-12/20"}
        response = {
            "headers": [header],
            "status": 206,
            "content": {"encoding": "base64", "text": "YWJj"},
        }
        self.assertEqual(preview.load_ranges([response], [0]), {10: b"abc"})
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            preview.load_ranges([response], [0, 0])
        header["value"] = "bytes 10-13/20"
        with self.assertRaisesRegex(ValueError, "Truncated"):
            preview.load_ranges([response], [0])

    def test_morton_position_high_low_halves_and_rgb_channel_order(self):
        # Two rows stored by column. High halves precede low halves.
        raw = struct.pack("<6Q2f", 1, 2, 4, 7, 1 << 24, 1 << 47, 0.25, -1)
        attrs = [
            {"name": "position", "size": 12},
            {"name": "rgb", "size": 6, "min": [0] * 3, "max": [65535] * 3},
            {"name": "score", "size": 4, "type": "float", "min": [-1], "max": [1]},
        ]
        decoded = preview.decode_columns(raw, 2, attrs)
        np.testing.assert_array_equal(decoded["position"], [[65536, 1, 0], [1, 1, 65537]])
        np.testing.assert_array_equal(decoded["rgb"], [[256, 0, 0], [0, 0, 32768]])
        np.testing.assert_array_equal(decoded["score"], [0.25, -1])
        with self.assertRaisesRegex(ValueError, "size"):
            preview.decode_columns(raw[:-1], 2, attrs)
        attrs[1]["max"][2] = 32767
        with self.assertRaisesRegex(ValueError, "outside"):
            preview.decode_columns(raw, 2, attrs)

    def test_display_fields_are_independent_and_keep_negatives_and_missing_values(self):
        origin = [*preview.ORIGIN, -0.2]
        box = {"min": origin, "max": (np.array(origin) + 100).tolist()}
        meta = {"offset": origin, "scale": [0.0001] * 3, "attributes": [box], "boundingBox": box}
        fields = {
            "position": [[100, 56789, 900]],
            "rgb": [[256, 768, 65280]],
            "OriginalPointIndex": [32],
            "intensity": [54],
            "classification": [1],
            "return number": [2],
            "number of returns": [3],
            "PredInstance_SAT": [88],
            "PredInstance_FM": [0],
            "PredSemantic_SAT": [1],
            "PredSemantic_FM": [2],
            "species_id_SAT": [5],
            "species_id_FM": [255],
            "species_prob_SAT": [0.654321],
            "species_prob_FM": [0],
            "PredScore_FM": [-1],
            "gps-time": [412198258.1234568],
            "point source id": [64001],
            "user data": [77],
            "scan angle": [-5998],
            "classification flags": [2],
            "coloring_id_sat": [3],
            "coloring_id_fm": [8],
        }
        columns = {k: np.array(v) for k, v in fields.items()}
        self.assertEqual(
            preview.display_rows(columns, meta, 0),
            [(
                0.01, 5.6789, -0.11, 32, 1, 3, 255, 54, 1, 2, 3, 88, 0, 1, 2, 5, 255, 0.654321, 0, -1,
                412198258.1234568, 64001, 77, -5998, 2, 3, 8,
            )],
        )
        with self.assertRaisesRegex(ValueError, "octant"):
            preview.display_rows(columns, meta, 4)
        with self.assertRaises(ValueError):
            preview.display_rows({**columns, "user data": np.array([])}, meta, 0)
        columns["return number"][0] = 4
        with self.assertRaisesRegex(ValueError, "return"):
            preview.display_rows(columns, meta, 0)

    def test_extended_channel_widths_and_signed_scan_angle(self):
        gps = 412198258.1234568
        data = struct.pack("<dHBhBHH", gps, 64001, 255, -5998, 3, 8, 1)
        definitions = [
            ("gps-time", "double", 8, 0, 500000000),
            ("point source id", "uint16", 2, 0, 65535),
            ("user data", "uint8", 1, 0, 255),
            ("scan angle", "int16", 2, -32768, 32767),
            ("classification flags", "uint8", 1, 0, 255),
            ("coloring_id_fm", "uint16", 2, 0, 65535),
            ("coloring_id_sat", "uint16", 2, 0, 65535),
        ]
        attrs = [
            {"name": name, "type": dtype, "size": size, "min": [lo], "max": [hi]}
            for name, dtype, size, lo, hi in definitions
        ]
        columns = preview.decode_columns(data, 1, attrs)
        # Source FM and SAT are reversed relative to the two display columns.
        self.assertEqual(
            [columns[name][0].item() for name in preview.EXTRA_FIELDS],
            [gps, 64001, 255, -5998, 3, 1, 8],
        )

    def test_grid_has_only_numeric_metrics_and_flags_and_rejects_spatial_mismatch(self):
        data = grid()
        rows = preview.read_tiles(data)
        self.assertEqual(len(rows), 25)
        self.assertEqual(len(rows[0]), 32)
        self.assertTrue(all(isinstance(v, (float, int)) for row in rows for v in row.values()))
        data["features"][3]["geometry"] = data["features"][2]["geometry"]
        with self.assertRaisesRegex(ValueError, "geometry"):
            preview.read_tiles(data)
        data = grid()
        data["features"][0]["properties"]["tree_height_mean"] = float("nan")
        with self.assertRaisesRegex(ValueError, "metric"):
            preview.read_tiles(data)
        data = grid()
        data["features"].pop()
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            preview.read_tiles(data)

    def test_gzip_bytes_ignore_file_name_and_timestamp(self):
        data = {"points": [[0, 1, 2]]}
        with tempfile.TemporaryDirectory() as folder:
            first, second = [Path(folder) / name for name in ("a.json.gz", "b.json.gz")]
            preview.write_preview(data, first)
            preview.write_preview(data, second)
            self.assertEqual(first.read_bytes(), second.read_bytes())
            self.assertEqual(json.loads(gzip.decompress(first.read_bytes())), data)

    @unittest.skipUnless(os.getenv("NAZKO_HAR"), "Optional original-capture verification")
    def test_reviewed_capture_readback(self):
        result = preview.build_preview(Path(os.environ["NAZKO_HAR"]))
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "sample.json.gz"
            preview.write_preview(result, output)
            raw = gzip.decompress(output.read_bytes())
        self.assertEqual(
            hashlib.sha256(raw).hexdigest(),
            "5332007672230d8c8078796f1e103736cf5022fc43735c6a406ae923b2be176e",
        )
        saved = json.loads(raw)
        self.assertEqual(saved["schema"], "nazko-preview-v2")
        self.assertEqual(len(saved["points"]), 199_717)
        self.assertTrue(all(len(p) == 27 for p in saved["points"]))
        self.assertEqual(sum(p[2] < 0 for p in saved["points"]), 22)
        self.assertEqual([saved["tiles"][m][0]["n_trees"] for m in ("fm", "sat")], [32, 26])
        # Appending the channels must leave all positions, IDs, predictions and tiles unchanged.
        saved["schema"] = "nazko-preview-v1"
        saved["points"] = [p[:20] for p in saved["points"]]
        previous = json.dumps(saved, separators=(",", ":"), allow_nan=False).encode()
        self.assertEqual(
            hashlib.sha256(previous).hexdigest(),
            "9f8b724cd2e9bdc173d2afdc1304710822843b5cd6ef551be92798c2581bb3c2",
        )


if __name__ == "__main__":
    unittest.main()
