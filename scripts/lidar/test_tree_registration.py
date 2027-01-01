import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
from pyproj import Transformer

from tree_height_calibration import calibrate_windows, sample_windows
from tree_image_alignment import image_offset
from tree_registration import associate, calibrate, register_groups, write_registration


class RegistrationTests(unittest.TestCase):
    def setUp(self):
        self.stems = np.array(
            [
                [500000 + 10 * (i % 6), 5900000 + 10 * (i // 6), 8 + i % 5]
                for i in range(30)
            ],
            float,
        )
        self.shift = np.array([1, -0.75, 0.9])
        self.detected = self.stems + self.shift

    def test_sign_and_unordered_controls(self):
        r = calibrate(self.detected[::-1], self.stems[:15], self.stems[15:25])
        self.assertEqual(r["status"], "accepted")
        np.testing.assert_allclose(r["offset_m"], self.shift)
        np.testing.assert_allclose(self.detected - r["offset_m"], self.stems)

    def test_no_evidence_keeps_original(self):
        for controls, check in [
            ([], []),
            (self.stems[:2], self.stems[15:]),
            (self.stems[:15], self.detected[15:]),
        ]:
            r = calibrate(self.detected, controls, check)
            self.assertEqual(r["offset_m"], [0, 0, 0])

    def test_large_bias_and_reused_check(self):
        self.assertEqual(
            calibrate(self.stems + [0, 0, 2.8], self.stems[:16], self.stems[16:])[
                "status"
            ],
            "out_of_range",
        )
        with self.assertRaises(ValueError):
            calibrate(self.detected, self.stems[:15], self.stems[14:])

    def test_global_assignment_not_greedy(self):
        r = associate([[0, 0, 7], [1.8, 0, 7]], [[0.1, 0, 7], [-1.5, 0, 7]])
        self.assertEqual({(x["stem"], x["candidate"]) for x in r}, {(0, 1), (1, 0)})
        self.assertFalse(any(x["distinct"] for x in r))

    def test_tie_and_height_gate(self):
        r = associate([[0, 0, 7]], [[0.2, 0, 7], [-0.2, 0, 7]])
        self.assertFalse(r[0]["distinct"])
        self.assertEqual(associate([[0, 0, 7]], [[0, 0, 14]]), [])
        self.assertEqual(associate([], self.detected), [])

    def test_provenance(self):
        for epsg, controls in [
            (4326, None),
            (3157, {"source_sha256": "b", "epsg": 3157}),
            (3157, {"source_sha256": "a", "epsg": 6514}),
        ]:
            with self.assertRaises(ValueError):
                register_groups({}, "a", epsg, controls)

    def test_separate_methods_and_audit(self):
        tr = Transformer.from_crs(3157, 4326, always_xy=True)
        f = [
            {
                "geometry": {"type": "Point", "coordinates": tr.transform(e, n)},
                "properties": {"method": method, "id": i, "height_m": h},
            }
            for method in ("f", "g")
            for i, (e, n, h) in enumerate(self.detected)
        ]
        records = [
            {"id": i, "e": e, "n": n, "height_m": h}
            for i, (e, n, h) in enumerate(self.stems)
        ]
        controls = {
            "epsg": 3157,
            "source_sha256": "a",
            "fit": records[:15],
            "check": records[15:25],
            "stems": records[25:],
        }
        with tempfile.TemporaryDirectory() as d:
            ctrl = Path(d) / "private.json"
            out = Path(d) / "audit.json"
            ctrl.write_text(json.dumps(controls))
            write_registration(f, "a", 3157, out, ctrl)
            audit = json.loads(out.read_text())
            self.assertEqual(len(audit["methods"]), 2)
            for result in audit["methods"].values():
                self.assertEqual(len(result["links"]), 5)
                self.assertEqual(len(result["aligned"]), 30)
                self.assertEqual(result["status"], "accepted")
            self.assertNotIn(
                "aligned", write_registration(f, "a", 3157, out)["methods"]["f"]
            )

    def test_windows(self):
        params = np.array([[0, 0, 0.35], [1, -0.75, 0.35]])
        a = np.vstack((self.detected, self.stems - [0, 0, 2.5]))
        h = sample_windows(a, self.stems[:, :2], params)
        r = calibrate_windows(params, h, self.stems[:, 2], range(15), range(15, 25), 0)
        self.assertEqual(r["index"], 1)
        self.assertAlmostEqual(r["subtract_m"], 0.9)
        h[:15, 1] = np.nan
        r = calibrate_windows(params, h, self.stems[:, 2], range(15), range(15, 25), 0)
        self.assertEqual(r["index"], 0)
        with self.assertRaises(ValueError):
            calibrate_windows(params, h, self.stems[:, 2], range(15), range(14, 25), 0)

    def test_image_offset_is_a_sampling_direction(self):
        h = np.random.default_rng(37).uniform(5, 18, (150, 150))
        self.assertEqual(
            image_offset(h, np.roll(h, (1, 2), (0, 1)))["image_sample_en_m"],
            [2.0, -1.0],
        )
        self.assertEqual(image_offset(h, h)["image_sample_en_m"], [0.0, 0.0])
        self.assertEqual(
            image_offset(h, np.ones_like(h))["image_sample_en_m"], [0.0, 0.0]
        )


class DenseCrownTests(unittest.TestCase):
    def test_known_cores_and_background(self):
        from dense_tree_crowns import detect_cores, detect_tile

        self.assertFalse(detect_tile(np.array([[1.0, 1.0, 1.5]])).any())
        with self.assertRaises(ValueError):
            detect_tile(np.array([[-1.0, 1.0, 2.0]]))
        rng = np.random.default_rng(12)
        # Two tiny, tall clusters next to a reporting boundary, plus low ground.
        cloud = np.vstack(
            [
                np.c_[
                    rng.normal(x, 0.07, 150),
                    rng.normal(9, 0.07, 150),
                    rng.uniform(3, 15, 150),
                ]
                for x in [19.0, 21.0]
            ]
        )
        cloud = np.vstack((cloud, [0, 0, 0]))
        peaks = list(detect_cores(cloud))
        self.assertEqual(len(peaks), 2)
        np.testing.assert_allclose(sorted(r[1] for r in peaks), [19.0, 21.0], atol=0.2)

    def test_cli_preserves_input_and_outputs_valid_geography(self):
        from unittest.mock import patch

        import laspy
        from pyproj import CRS

        import dense_tree_crowns

        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            source = work / "normalized.las"
            cloud = laspy.create(point_format=3, file_version="1.2")
            cloud.header.add_crs(CRS.from_epsg(3157))
            rng = np.random.default_rng(223)
            cloud.x = rng.normal(510005, 0.08, 200)
            cloud.y = rng.normal(5900005, 0.08, 200)
            cloud.z = rng.uniform(3, 20, 200)
            cloud.write(source)
            data = source.read_bytes()
            with patch(
                "sys.argv",
                [
                    "dense_tree_crowns.py",
                    "--normalized",
                    "--source",
                    str(source),
                    "--output",
                    str(work / "crowns.json"),
                    "--registration-out",
                    str(work / "audit.json"),
                ],
            ):
                dense_tree_crowns.main()
            self.assertEqual(source.read_bytes(), data)
            f = json.loads((work / "crowns.json").read_bytes())["features"]
            self.assertEqual(len(f), 1)
            self.assertTrue(-127 < f[0]["geometry"]["coordinates"][0] < -120)
            a = json.loads((work / "audit.json").read_bytes())
            self.assertEqual(a["methods"]["drone-compact"]["status"], "no_controls")
