"""Storage invariants for the inventory viewer, regional rasters and tree caches."""

import gzip
import json
import shutil
import sys
import tempfile
import unittest
from importlib.util import find_spec
from pathlib import Path

import laspy
import numpy as np
import rasterio
from pyproj import CRS
from rasterio.transform import from_origin

import inventory_points
from pointgroup_cache import DELTA, LEGACY, read_tile, write_tile, payload_path
from prepare_full_tile import atomic_json


class PointFiles(unittest.TestCase):
    def test_single_row_and_decreasing_ids(self):
        for count in (1, 2):
            core = dict(
                source_sha256="sha",
                run_id="test",
                chunk="3-1",
                points=[
                    [-122.12345678, 53.87654321, 777.01, -0.01, 52, 1, -1, 0, 3, 7, 2],
                    [-122.12345679, 53.87654320, 777, 0, 0, 0, 0, 0, 1, -1, 0],
                ][:count],
            )
            blob = inventory_points.encode(core)
            self.assertEqual(inventory_points.decode(blob), core)
            self.assertEqual(blob, inventory_points.encode(core))
            with self.assertRaises(ValueError):
                inventory_points.decode(gzip.compress(gzip.decompress(blob)[:-1]))
            core["points"][0][2] += 0.001
            with self.assertRaisesRegex(ValueError, "precision"):
                inventory_points.encode(core)

    def test_cache_round_trip(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "tile-0-1.json"
            original = dict(
                source_rows=np.array([2**32 - 1, 0, 4], dtype="u4"),
                core=np.array([True, True, False]),
                semantic=np.array([1, 0, -1], dtype="i1"),
                instance=np.array([0, 172, -1], dtype="i4"),
                predictions_per_return=np.array([4, 2, 0], dtype="u2"),
            )
            for mode in ([LEGACY, DELTA] if find_spec("zstandard") else [LEGACY]):
                meta = dict(
                    tile="0-1",
                    buffered_returns=3,
                    core_returns=2,
                    **write_tile(path, mode, **original),
                )
                if mode == LEGACY:
                    del meta["point_encoding"]
                atomic_json(path, meta)
                values = read_tile(path)
                self.assertEqual(set(values), set(original))
                for k, v in original.items():
                    np.testing.assert_array_equal(values[k], v, strict=True)
                if mode == DELTA:
                    with self.assertRaisesRegex(ValueError, "size"):
                        read_tile(path, dict(meta, buffered_returns=50000))
                payload = payload_path(path, meta)
                payload.write_bytes(payload.read_bytes()[:-1])
                with self.assertRaisesRegex(ValueError, "checksum"):
                    read_tile(path)
            with self.assertRaisesRegex(ValueError, "encoding"):
                read_tile(path, dict(meta, point_encoding="unsupported"))

    def test_geotiff_layouts(self):
        from faib_products import write_grid
        from refine_crowns import write_sheet

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tr = from_origin(100, 500, 1, 1)
            z = np.array([[np.nan, 23.12, 0], [50, 4.99, 5.01]], dtype="f4")
            path = root / "surfaces.tif"
            write_grid(path, np.stack([z, z]), ["BEM", "CHM"], tr)
            with rasterio.open(path) as f:
                self.assertEqual(f.descriptions, ("BEM", "CHM"))
                self.assertEqual(f.block_shapes, [(256, 256)] * 2)
                self.assertEqual(f.profile["interleave"], "band")
                self.assertEqual(f.compression.name, "deflate")
                self.assertTrue(np.isnan(f.nodata))
                np.testing.assert_array_equal(f.read(2), z)
            write_grid(path, np.stack([z] * 60), [str(i) for i in range(60)], tr)
            with rasterio.open(path) as f:
                self.assertEqual(f.tags(ns="IMAGE_STRUCTURE")["PREDICTOR"], "3")
                np.testing.assert_array_equal(f.read(60), z)
            ids = np.array([[0, -1, 2**24 + 1]], dtype="i4")
            write_sheet(root, "balanced", ids, [], tr)
            with rasterio.open(root / "pg-balanced.tif") as f:
                self.assertEqual(f.block_shapes, [(256, 256)])
                self.assertEqual(f.nodata, -1)
                np.testing.assert_array_equal(ids, f.read(1), strict=True)

    @unittest.skipUnless(shutil.which("pdal"), "PDAL optional")
    def test_copc_full_and_cut(self):
        self.check_copc_writer("pdal")

    @unittest.skipUnless(shutil.which("copc_converter"), "Rust copc_converter optional")
    def test_rust_copc_full_and_cut(self):
        self.check_copc_writer("rust")

    def test_copc_window_between_las_grid_lines(self):
        from regional_copc import stage

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "centimetres.las"
            header = laspy.LasHeader(point_format=6, version="1.4")
            header.add_crs(CRS.from_epsg(3157))
            header.scales = np.array([0.01, 0.01, 0.01])
            header.offsets = np.array([512000.0, 5970000.01, 0.0])
            # X limits lie between centimetres. South lies exactly on a stored
            # coordinate even though 5970000.01 + 0.02 rounds down in float64.
            bounds = [512000.011, 5970000.03, 512000.031, 5970000.041]
            for sign in (1, -1):
                header.scales[:2] = sign * 0.01
                data = laspy.LasData(header)
                data.X = sign * np.array([1, 2, 3, 4, 2, 2, 2], dtype=np.int32)
                data.Y = sign * np.array([2, 2, 2, 2, 1, 3, 4], dtype=np.int32)
                data.write(source)
                total, parts = stage(source, root, bounds, None)
                self.assertEqual(total, 7)
                rows = laspy.read(parts[None]).original_row
                np.testing.assert_array_equal(rows, [1, 2, 5])

    def test_copc_block_names(self):
        from regional_copc import block_name

        for name in ("093G086444", "Survey 2", "Forêt"):
            self.assertEqual(block_name(name, -500, 1000), f"{name}--500-1000.copc.laz")
        for name in (
            "Survey #2", "50%", "east?", "a:b", "a\\b", "a/b", " west",
            "\ufeffwest", "a\tb", "a\x7fb", "é" * 125,
        ):
            with self.subTest(name=name):
                self.assertEqual(block_name(name, -500, 1000), "block--500-1000.copc.laz")

    def test_no_implicit_writer_fallback(self):
        import regional_copc

        with self.assertRaisesRegex(RuntimeError, "Rust"):
            regional_copc.require_writer("rust", sys.executable, "missing-converter-executable")
        with self.assertRaisesRegex(RuntimeError, "PDAL"):
            regional_copc.require_writer("pdal", "missing-pdal-executable", sys.executable)
        with self.assertRaisesRegex(ValueError, "Unknown"):
            regional_copc.require_writer("other", sys.executable, sys.executable)

    def check_copc_writer(self, writer):
        import regional_copc

        def build(*args, **opts):
            return regional_copc.build(*args, copc_writer=writer, **opts)

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / "points.laz"
            h = laspy.LasHeader(point_format=6, version="1.4")
            h.add_crs(CRS.from_epsg(3157))
            xyz = np.arange(10000, dtype=np.int32)
            data = laspy.LasData(h)
            data.X = xyz % 100
            data.Y = xyz // 100
            data.Z = xyz
            data.classification = np.where(xyz % 2 == 0, 2, 1).astype("u1")
            data.return_number = np.ones(len(xyz), dtype=np.uint8)
            data.number_of_returns = data.return_number
            data.gps_time = xyz.astype(float)
            data.write(source)
            for k, bounds in enumerate([None, [0.25, 0, 0.75, 1]]):
                dest = root / f"test{k}.copc.laz"
                report = build(source, dest, bounds=bounds)
                self.assertEqual(report["writer"], writer)
                self.assertEqual(report["horizontal_epsg"], 3157)
                self.assertEqual(report["classification_counts"],
                                 {"1": report["points"] // 2, "2": report["points"] // 2})
                self.assertEqual(regional_copc.sha(source), report["source_sha256"])
                self.assertEqual(regional_copc.sha(dest), report["sha256"])
                restored = laspy.read(dest)
                included = xyz if k == 0 else xyz[(xyz % 100 >= 25) & (xyz % 100 < 75)]
                np.testing.assert_array_equal(np.sort(restored.original_row), included)
                np.testing.assert_array_equal(restored.original_row, restored.Z)
                with self.assertRaises(FileExistsError):
                    build(source, dest)
            data.X = data.X + 50
            data.Y = data.Y + 50
            data.write(source)
            folder = root / "Survey #2"
            report = build(source, folder, block_size=1)
            self.assertEqual(len(report["files"]), 4)
            self.assertEqual(json.loads((folder / "index.json").read_text()), report)
            rows = []
            for entry in report["files"]:
                x, y, e, n = entry["selection_xy"]
                self.assertEqual(entry["file"], f"block-{x}-{y}.copc.laz")
                part = laspy.read(folder / entry["file"])
                self.assertTrue(
                    ((part.x >= x) & (part.y >= y) & (part.x < e) & (part.y < n)).all()
                )
                rows.extend(part.original_row)
            np.testing.assert_array_equal(np.sort(rows), xyz)
            with self.assertRaisesRegex(ValueError, "empty selection"):
                build(
                    source, root / "empty.copc.laz", bounds=[3, 3, 4, 4]
                )
            self.assertFalse((root / "empty.copc.laz").exists())

            # An incorrect source ID must stop before either writer creates output.
            with self.assertRaisesRegex(ValueError, "checksum"):
                build(source, root / "wrong.copc.laz", expected="0" * 64)
            self.assertFalse((root / "wrong.copc.laz").exists())

            for fmt in (7, 8):
                with self.subTest(writer=writer, point_format=fmt):
                    colour = laspy.convert(data, point_format_id=fmt)
                    for band, values in [
                        ("red", xyz + 1),
                        ("green", xyz + 2),
                        ("blue", xyz + 3),
                        ("nir", xyz + 4),
                    ]:
                        if band in colour.point_format.dimension_names:
                            colour[band] = values.astype("u2")
                    colour.write(source)
                    target = root / f"colour{fmt}.copc.laz"
                    build(source, target, expected=regional_copc.sha(source))
                    result = laspy.read(target)
                    self.assertEqual(result.point_format.id, fmt)
                    np.testing.assert_array_equal(result.red, result.original_row + 1)
                    if fmt == 8:
                        np.testing.assert_array_equal(result.nir, result.original_row + 4)
