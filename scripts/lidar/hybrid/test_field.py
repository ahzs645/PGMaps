"""Small synthetic checks. Run from this folder with python -m unittest test_field."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import pandas as pd
from crown_species import crown_features, groups
from inventory import expanded_calibration
from validation import anchors, spec, template


class FieldChecks(unittest.TestCase):
    def test_split_crown_and_neighbours_remain_together(self):
        chips = {
            "a": (0, 0, 10, 10),
            "b": (14, 0, 24, 10),
            "c": (90, 0, 100, 10),
            "d": (140, 0, 150, 10),
        }
        ids = pd.DataFrame({"indvdID": ["oak", "oak", "fir"], "rsFile": ["a", "c", "b"]})
        labels = groups(chips, ids)
        self.assertEqual(labels["a"], labels["c"])
        self.assertEqual(labels["a"], labels["b"])
        self.assertNotEqual(labels["a"], labels["d"])

    def test_colour_resolution(self):
        h = np.ones((1, 1))
        rgb = np.zeros((3, 10, 10))
        rgb[0, :5, :] = 100
        bands = np.ones((2, 1, 1))
        mask = np.ones((10, 10), bool)
        f = crown_features(rgb, h, bands, mask)
        self.assertEqual(f["m_0_sd"], 0)
        self.assertEqual(f["fine_0_sd"], 50)
        self.assertEqual(f["ch_area"], 1)
        with self.assertRaises(ValueError):
            crown_features(rgb[:, :, :9], h, bands, mask)
        rgb[1, 4, 4] = np.nan
        self.assertEqual(crown_features(rgb, h, bands, mask), {})

    def test_survey_distinguishes_wrong_neighbour_from_missed_tree(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            template(p)

            def write(kind, rows):
                pd.DataFrame(rows, columns=spec[kind].split()).to_csv(
                    p / (kind + ".csv"), index=False
                )

            write(
                "controls",
                [
                    ["p", f"s{i}", f"c{i}", "fit" if i < 3 else "test", 10 * i, 0, 25, 0.04]
                    for i in range(6)
                ],
            )
            write(
                "crowns",
                [["p", f"c{i}", 10 * i - 3 + (0 if i < 4 else 4), 0, 25] for i in range(6)]
                + [["p", "extra", 37, 0, 25]],
            )
            result = anchors(p).query("method=='fit'")
            self.assertEqual(result.picked.tolist(), ["c3", "extra", ""])
            self.assertEqual(result.correct.tolist(), [1, 0, 0])
            self.assertEqual(result.dx.tolist(), [3.0, 3.0, 3.0])

    def test_bad_calibration_links_rejected(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            (p / "map").mkdir()
            (p / "out").mkdir()
            (p / "map/donors.csv").write_text("site,ha\n1,1\n2,1\n3,1\n4,1\n")
            (p / "map/list.csv").write_text("site\n1\n")
            (p / "out/candidate_folds.csv").write_text("plot\n8\n")
            with self.assertRaisesRegex(ValueError, "known donor"):
                expanded_calibration(p)

    def test_census_scores_real_omissions_and_extras(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            template(p)
            rows = [
                [
                    "p",
                    str(i),
                    f"c{i}" if i < 4 else "",
                    "fit" if i < 3 else "test",
                    4 * i,
                    0,
                    22,
                    0.03,
                    "linked" if i < 4 else "missed",
                    "yes" if i >= 4 else "no",
                    "PL",
                ]
                for i in range(6)
            ]
            ref = pd.DataFrame(rows, columns=spec["census"].split())
            ref.to_csv(p / "census.csv", index=False)
            crowns = pd.DataFrame(
                [["p", f"c{i}", 4 * i, 0, 22] for i in range(5)], columns=spec["crowns"].split()
            )
            crowns.to_csv(p / "crowns.csv", index=False)
            anchors(p, full=True)
            m = pd.read_csv(p / "checked_plots.csv").iloc[1]
            self.assertEqual(
                (m.correct, m.wrong, m.unmatched, m.omitted, m.extras), (1, 1, 1, 2, 1)
            )
            self.assertAlmostEqual(m.detection_f1, 0.4)
            self.assertEqual((m.suppressed_stems, m.suppressed_correct), (2, 0))
            ref.loc[5, "status"] = "unknown"
            ref.to_csv(p / "census.csv", index=False)
            with self.assertRaisesRegex(ValueError, "omission"):
                anchors(p, full=True)

    def test_local_rgb_fold_and_missing_label(self):
        import rasterio
        from affine import Affine
        from survey_species import extract
        from crown_species import evaluate

        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            template(p)
            census = []
            crowns = []
            imagery = []
            for i in range(5):
                chip = f"chip{i}"
                root = p / "imagery" / chip
                root.mkdir(parents=True)
                imagery.append([i, "SBS", chip])
                x = 500000 + 100 * i
                y = 5800000
                for j in range(1, 5):
                    census.append(
                        [
                            i,
                            j,
                            j,
                            "fit" if j < 4 else "test",
                            x + j - 0.5,
                            y - 2,
                            17,
                            0.04,
                            "linked",
                            "no",
                            "PL" if j % 2 else "SX",
                        ]
                    )
                    crowns.append([i, j, x + j - 0.5, y - 2, 17])
                for name, data, res in [
                    ("rgb", np.ones((3, 8, 8)), 0.5),
                    ("chm", np.full((1, 4, 4), 17), 1),
                    ("labels", np.tile(np.arange(1, 5).repeat(2), (1, 8, 1)), 0.5),
                ]:
                    with rasterio.open(
                        root / (name + ".tif"),
                        "w",
                        driver="GTiff",
                        count=len(data),
                        height=data.shape[1],
                        width=data.shape[2],
                        transform=Affine(res, 0, x, 0, -res, y),
                        crs="EPSG:3157",
                        dtype="uint16",
                    ) as dst:
                        dst.write(data.astype("uint16"))
            for kind, rows in [("census", census), ("crowns", crowns), ("imagery", imagery)]:
                pd.DataFrame(rows, columns=spec[kind].split()).to_csv(
                    p / (kind + ".csv"), index=False
                )
            table, name = extract(p, p)
            self.assertEqual((name, len(table), table.group.nunique()), ("rgb_50cm", 20, 5))
            self.assertTrue(table.ch_area.eq(4).all())
            evaluate(table, p, name)
            self.assertEqual(
                set(pd.read_csv(p / "species_scores.csv").model),
                {"prior", "structure", "rgb_1m", "rgb_50cm"},
            )
            with rasterio.open(root / "labels.tif", "r+") as dst:
                dst.write(np.ones((1, 8, 8), dtype="uint16"))
            with self.assertRaisesRegex(ValueError, "absent labelled crown"):
                extract(p, p)
