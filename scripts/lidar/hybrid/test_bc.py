"""Deterministic small checks for the BC field and imagery tools."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import pandas as pd
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from rasterio.windows import Window

from borfit import describe, link, sample_pixels
from compare_bc import blocks, gain, subsets
from fetch_borfit import ranges
from normalize_bc import nested_validation, ranks, select_settings
from satellite import run, sample


class BCChecks(unittest.TestCase):
    def test_inner_tuning_does_not_see_outer_site(self):
        a = pd.DataFrame(
            {
                "fold": list("ABC") * 2,
                "stem": list("abc") * 2,
                "radius": [1] * 3 + [2] * 3,
            }
        )
        a["group"] = a.fold
        predictions = a.assign(species="X", seen=True, RGB="X", MS="Y")

        # The only inner fold data for test A must come from B and C, and so on.
        def choose(train, models):
            self.assertEqual(train.fold.nunique(), 2)
            self.assertEqual(len(train), 4)
            return {
                k: SimpleNamespace(model=k, radius=r, correct=1, n=2)
                for k, r in [("RGB", 1), ("MS", 2)]
            }

        with patch("normalize_bc.select_settings", side_effect=choose) as select:
            scores, records = nested_validation(a, {}, predictions)
        for site, call in zip("ABC", select.call_args_list, strict=True):
            self.assertNotIn(site, call.args[0].fold.tolist())
        self.assertEqual(
            records.groupby("family").stem.nunique().to_dict(), {"MS": 3, "RGB": 3}
        )
        self.assertEqual(scores[scores.fold == "All"].correct.tolist(), [3, 0])
        with self.assertRaises(ValueError):
            nested_validation(a[a.fold != "C"], {}, predictions)

    def test_tuning_selects_within_family_and_breaks_ties(self):
        def score(d, *_):
            rows = [
                ("All", "prior", 9),
                ("All", "ratio_MS", 4 if d.radius.iloc[0] == 2 else 1),
                ("All", "MS", 3),
                ("All", "RGB", 2),
                ("All", "rank_RGB", 2),
                ("A", "RGB", 1),
            ]
            return pd.DataFrame(rows, columns=["fold", "model", "correct"]), None

        with patch("normalize_bc.classify", side_effect=score):
            picked = select_settings(pd.DataFrame({"radius": [2, 1]}), {})
        self.assertEqual((picked["MS"].model, picked["MS"].radius), ("ratio_MS", 2))
        self.assertEqual((picked["RGB"].model, picked["RGB"].radius), ("RGB", 1))

    def test_tied_pixel_values_receive_mid_ranks(self):
        vals = np.array([10, 10, 30, 40], dtype=np.uint16)
        self.assertTrue(
            np.allclose(ranks(vals, [5, 10, 30, 40, 90]), [0, 0.25, 0.625, 0.875, 1])
        )
        self.assertTrue(np.allclose(ranks(vals * 2, [20, 60]), [0.25, 0.625]))
        with self.assertRaises(ValueError):
            ranks(np.array([], dtype=np.uint16), [5])

    def test_changed_plots_cannot_reuse_satellite_cache(self):
        with TemporaryDirectory() as tmp:
            parent = Path(tmp)
            csv = parent / "places.csv"
            out = parent / "samples"
            csv.write_text("plot,lon,lat,flightYear\n1,-123,53,2024\n")
            with patch(
                "satellite.point",
                side_effect=lambda q, p: (p / "1.csv").write_text(
                    "plot,blue\n1,0.08\n"
                ),
            ):
                run(csv, out, 1)
            self.assertEqual(pd.read_csv(out / "imagery.csv").blue.iloc[0], 0.08)
            csv.write_text("plot,lon,lat,flightYear\n1,-123,53,2025\n")
            with self.assertRaisesRegex(ValueError, "fresh folder"):
                run(csv, out, 1)

    def test_no_wraparound_and_no_data(self):
        d = np.zeros((7, 10, 10), dtype=np.uint16)
        d[6, 0, :5] = 65535
        d[2] = 2000
        d[3] = 3000
        d[4] = 6000
        d[6, -1, :] = 65535
        pixels, coverage = sample_pixels(
            d, np.r_[np.zeros(6, dtype=int), -1, 12], np.arange(8)
        )
        self.assertEqual(coverage, 5 / 8)
        self.assertEqual(describe(pixels)["ndvi"], 0.5)
        self.assertAlmostEqual(describe(pixels)["ndre"], 1 / 3)
        self.assertEqual(describe(pixels[:, :4]), {})

    def test_range_order_and_gaps(self):
        page = SimpleNamespace(
            tilewidth=256,
            tilelength=256,
            planarconfig=1,
            imagewidth=512,
            dataoffsets=(90000, 8, 210, 89000),
            databytecounts=(30, 202, 80, 1000),
        )
        self.assertEqual(
            ranges(page, {"a": Window(0, 0, 512, 512)}), [[8, 289], [89000, 90029]]
        )
        self.assertEqual(ranges(page, {"b": Window(0, 0, 256, 256)}), [[90000, 90029]])

    def test_matching_does_not_use_species_or_confirm_a_pair(self):
        field = pd.DataFrame(
            {
                "stem": ["F9", "F10", "F11"],
                "height": [12, 13, 2],
                "species": ["Pine", "Spruce", "Pine"],
                "lon": [-123.0, -123.0, -123.0],
                "lat": [0.0, 0.0, 0.0],
            }
        )
        crowns = pd.DataFrame(
            {
                "crown": [9],
                "x": [500000.0],
                "y": [0.0],
                "apex_x": [500000.0],
                "apex_y": [0.0],
                "lidar_h": [12.0],
            }
        )
        scores, links = link(field, crowns, 32610, "EN22063_00")
        self.assertEqual(len(links), 8)
        self.assertTrue(all(x["field"] == 2 and x["paired"] == 1 for x in scores))
        self.assertTrue(all(x["stem"] == "F9" and not x["verified"] for x in links))
        self.assertEqual(
            links, link(field.assign(species="Other"), crowns, 32610, "EN22063_00")[1]
        )

    def test_scene_blocking_transitive(self):
        r = pd.DataFrame({"plot": range(10), "group": [0, 0, 1, 2, 3, 4, 5, 6, 7, 8]})
        s = pd.DataFrame({"plot": range(10), "scene": list("abbcdefghi")})
        a = blocks(r, s)
        self.assertEqual(a.group.nunique(), 8)
        self.assertEqual(a.group.iloc[:3].nunique(), 1)
        for i, j in subsets(a):
            self.assertTrue(set(r.group[i]).isdisjoint(r.group[j]))
            self.assertTrue(set(s.scene[i]).isdisjoint(s.scene[j]))
        a.loc[1, "fold"] = 99
        with self.assertRaises(ValueError):
            list(subsets(a))

    def test_paired_resampling_uses_groups(self):
        lo, hi = gain(np.full(30, 0.125), np.arange(30) // 2)
        self.assertEqual((lo, hi), (12.5, 12.5))
        self.assertTrue(np.isnan(gain(np.ones(3), np.arange(3))).all())

    def test_remote_tiled_window_crosses_four_blocks(self):
        grid = np.arange(128**2, dtype="uint16").reshape(128, 128)
        with MemoryFile() as mem:
            with mem.open(
                driver="GTiff",
                width=128,
                height=128,
                count=1,
                dtype="uint16",
                crs="EPSG:32610",
                transform=from_origin(400000, 6100000, 10, 10),
                tiled=True,
                blockxsize=32,
                blockysize=32,
                compress="deflate",
            ) as r:
                r.write(grid, 1)
            raw = mem.read()
        asset = {
            "href": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/test.tif"
        }
        with (
            patch("satellite.header", return_value=raw),
            patch("satellite.block", side_effect=lambda url, a, b: raw[a : b + 1]),
        ):
            self.assertTrue(
                np.array_equal(sample(asset, 400320, 6099680), grid[31:34, 31:34])
            )
            with self.assertRaises(ValueError):
                sample(asset, 400000, 6100000)
