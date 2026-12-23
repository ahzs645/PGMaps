"""Synthetic sheets for archive, release, comparison and reporting. No cloud account needed."""

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import rasterio
from rasterio.transform import from_origin

sys.path.insert(0, str(Path(__file__).resolve().parent))
import area_job
import area_report
import compare_mosaics
import tile_release as release


def raster(filename, values, x=10, crs="EPSG:3157"):
    a = np.asarray(values, dtype="float32")
    with rasterio.open(filename, "w", driver="GTiff", count=1, height=len(a), width=a.shape[1],
                       crs=crs, transform=from_origin(x, 20, 1, 1), nodata=np.nan, dtype="float32") as f:
        f.write(a, 1)


class Workspace(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.live, self.new, self.archive = [self.root / d for d in ("live", "new", "archive")]
        self.live.mkdir()
        self.new.mkdir()


class Release(Workspace):
    def setUp(self):
        super().setUp()
        csv = self.root / "tiles.csv"
        csv.write_text("maptile,points,year\na,10,2024\nb,20,2025\n")
        self.rows = release.inventory(csv)
        for i, tile in enumerate(self.rows):
            x = 10 + 2*i
            j = {"tile": tile, "returns": (i+1)*10, "box": [x, 18, x+2, 20], "crs": "EPSG:3157",
                 "chm_cells_with_data": 3, "borders_used": 1, "neighbours_missing": [],
                 "neighbours": ["a" if i else "b"]}
            (self.new / (tile + ".json")).write_text(json.dumps(j))
            for suffix in release.SUFFIXES[:-1]:
                raster(self.new / (tile + suffix), [[1, np.nan], [2, 3]], x)
        for name in release.filenames(self.rows):
            (self.live / name).write_bytes(b"before")
        self.before = release.snapshot(self.rows, self.live, self.archive)

    def test_resume_and_noop(self):
        after = release.inspect(self.new, self.rows, 2)
        self.assertEqual(after["different_year_pairs"], [["a", "b"]])
        self.assertEqual(after["neighbours"], 2)
        args = (self.rows, self.new, self.live, self.before, after)
        self.assertEqual(release.publish(*args)["pending"], 8)
        self.assertEqual(release.verify(self.rows, self.live, self.before), 8)
        ids = {p.name: p.stat().st_ino for p in self.live.iterdir()}
        self.assertEqual(release.publish(*args, apply=True, limit=1)["updated"], 4)
        self.assertEqual(release.publish(*args, apply=True, workers=2)["updated"], 4)
        self.assertEqual(release.publish(*args, apply=True)["updated"], 0)
        self.assertEqual(ids, {p.name: p.stat().st_ino for p in self.live.iterdir()})
        self.assertEqual(release.verify(self.rows, self.live, after), 8)
        self.assertEqual(release.verify(self.rows, self.archive, self.before), 8)
        with self.assertRaisesRegex(ValueError, "Changed file"):
            release.snapshot(self.rows, self.live, self.archive)
        self.assertEqual(release.verify(self.rows, self.archive, self.before), 8)

    def test_interruption_keeps_old_receipt_and_rejects_foreign_edit(self):
        after = release.inspect(self.new, self.rows, 1)
        args = (self.rows, self.new, self.live, self.before, after)
        real = release.write_existing

        def interrupted(path, *params):
            if "chm" in path.name:
                raise OSError("interrupted")
            return real(path, *params)

        with patch.object(release, "write_existing", interrupted), self.assertRaises(OSError):
            release.publish(*args, apply=True)
        self.assertEqual((self.live / "a.json").read_bytes(), b"before")
        self.assertEqual(release.publish(*args)["pending"], 7)
        (self.live / "a.json").write_bytes(b"manual edit")
        with self.assertRaisesRegex(ValueError, "Changed file"):
            release.publish(*args, apply=True)
        self.assertEqual((self.live / "a_chm_1m.tif").read_bytes(), b"before")

    def test_reject_missing_neighbour_wrong_grid_and_invalid_chm(self):
        record = self.new / "a.json"
        original = json.loads(record.read_text())
        for change in ({"neighbours_missing": ["b"]}, {"neighbours": [], "borders_used": 0},
                       {"crs": "EPSG:3156"}, {"chm_cells_with_data": 2}, {"box": [10, 18, 13, 20]}):
            record.write_text(json.dumps(dict(original, **change)))
            with self.subTest(change=change), self.assertRaises(ValueError):
                release.inspect(self.new, self.rows, 1)
        record.write_text(json.dumps(original))
        raster(self.new / "a_chm_1m.tif", [[1, np.nan], [3, 81]])
        with self.assertRaisesRegex(ValueError, "Canopy"):
            release.inspect(self.new, self.rows, 1)

    def test_audit_checks_identity_sharing_and_archived_bytes(self):
        after = release.inspect(self.new, self.rows, 1)

        def inventory(doc, prefix):
            return {"files": {n: dict(f, id=prefix+n, shared=True) for n, f in doc["files"].items()}}

        before, backup, current = inventory(self.before, "id"), inventory(self.before, "copy"), inventory(after, "id")
        args = (self.rows, before, backup, after, current)
        self.assertEqual(release.audit(*args)["files"], 8)
        for doc, changes in ((current, {"shared": False}), (current, {"id": "another"}),
                             (backup, {"id": "ida.json"}), (backup, {"sha": "0"*64})):
            with patch.dict(doc["files"]["a.json"], changes), self.assertRaises(ValueError):
                release.audit(*args)

    def test_unsafe_or_duplicate_inventory(self):
        csv = self.root / "tiles.csv"
        for rows in ("../outside", "a\na", ""):
            csv.write_text("maptile\n" + rows + "\n")
            with self.assertRaises(ValueError):
                release.inventory(csv)

    def test_provider_rejects_missing_or_duplicate_names(self):
        listing = [dict(name=n, id=n, shared=True, size=str(f["size"]), sha256Checksum=f["sha"])
                   for n, f in self.before["files"].items()]
        result = release.provider_manifest(self.rows, listing + [{"name": "unrelated"}])
        self.assertEqual(len(result["files"]), 8)
        for bad in (listing[:-1], listing + listing[:1]):
            with self.assertRaises(ValueError):
                release.provider_manifest(self.rows, bad)

    def test_report_checks_receipts_and_excludes_private_manifest(self):
        manifest = self.root / "checked.json"
        checked = release.inspect(self.new, self.rows, 1)
        checked["files"]["a.json"]["id"] = "private-id"
        release.dump(manifest, checked)
        tiles = [json.loads((self.new / f"{t}.json").read_text()) for t in self.rows]
        notes = area_report.release_notes(manifest, self.new, tiles, None, 10)
        self.assertNotIn("private-id", json.dumps(notes))
        self.assertEqual(notes["review"], ["a", "b"])
        (self.new / "a.json").write_text("{}")
        with self.assertRaisesRegex(ValueError, "Receipt differs"):
            area_report.release_notes(manifest, self.new, tiles, None, 10)


class Comparison(Workspace):
    def test_mask_coverage_strict_thresholds_and_extreme_location(self):
        mask = self.root / "mask.tif"
        raster(mask, [[1, 1, 1], [1, 1, 0]])
        for k in ("dem", "chm"):
            name = f"x_{k}_1m.tif"
            raster(self.live / name, [[10, 10, 10], [np.nan, 10, 10]])
            raster(self.new / name, [[10.50, 9.49, 10.01], [10, np.nan, 20]])
        args = (self.live, self.new, "x", mask)
        result, points = compare_mosaics.compare(*args)
        inside = result["dem"]["inside"]
        self.assertEqual((inside["gained"], inside["lost"], inside["n"]), (1, 1, 3))
        self.assertEqual((inside["within_1cm"], inside["over_50cm"], inside["max_cm"]), (1, 1, 51))
        self.assertEqual(result["chm"]["all"]["max_cm"], 1000)
        self.assertEqual(points["dem"]["point"], [11.5, 19.5])
        json.dumps(points, allow_nan=False)
        raster(mask, [[1, 1, 1], [1, 1, 0]], crs="EPSG:3156")
        with self.assertRaisesRegex(ValueError, "mask CRS"):
            compare_mosaics.compare(*args)


class Pipeline(Workspace):
    def test_standalone_embeds_referenced_images_only(self):
        page = """<link href="https://fonts.googleapis.com/css">'art/a.jpg'"""
        (self.root / "a.jpg").write_bytes(b"\xff\xd8\xff\xd9")
        self.assertEqual(area_report.standalone(page, self.root), "'data:image/jpeg;base64,/9j/2Q=='")
        (self.root / "a.jpg").write_bytes(b"truncated")
        with self.assertRaises(ValueError):
            area_report.standalone(page, self.root)

    def test_resumed_run(self):
        log = ('VM {"gpu":"NVIDIA L4, 23 GB"}\nTILE a 1 10\nVM {"gpu":"Tesla T4, 16 GB"}\n'
               'TILE b 1 20\nTotal elapsed including restart, finished in 60 s, 0 failed\n')
        (self.root / "run.log").write_text(log)
        self.assertEqual(area_report.run_log(self.root), (60.0, [], 0))
        self.assertEqual([(v["gpu_short"], v["tiles"]) for v in area_report.resumed_machines(log, ["a", "b"])],
                         [("L4", 1), ("T4", 1)])
        with self.assertRaises(ValueError):
            area_report.resumed_machines(log.replace("TILE b", "TILE a"), ["a", "b"])

    def test_cached_and_truncated_download(self):
        laz = self.root / "a.laz"
        laz.write_bytes(b"short")
        attempts = iter((b"short", b"complete"))

        def fake(url, dest):
            dest.write_bytes(next(attempts))
            return 3

        with patch.object(area_job, "download", fake):
            row = {"s3Url": "test", "bytes": "8"}
            self.assertEqual(area_job.fetch_laz(row, laz), 6)
            self.assertEqual(area_job.fetch_laz(row, laz), 0)


if __name__ == "__main__":
    unittest.main()
