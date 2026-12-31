"""python3 -m unittest scripts/lidar/area-run/test_edges.py (needs NumPy and SciPy only)."""

import contextlib
import csv
import io
import json
import struct
import sys
import tempfile
import types
import unittest
from pathlib import Path

import numpy as np
from scipy.interpolate import LinearNDInterpolator

sys.path.insert(0, str(Path(__file__).resolve().parent))
import area_job  # noqa: E402
import edges  # noqa: E402

# A 3 x 3 block of 100 m tiles; each overlaps the next by nothing, as LidarBC's do.
BOXES = {f"{c}{r}": (1000 + 100 * c, 5000 + 100 * r, 1100 + 100 * c, 5100 + 100 * r) for c in range(3) for r in range(3)}


def header(box) -> bytes:
    h = bytearray(375)
    h[:4] = b"LASF"
    struct.pack_into("<4d", h, 179, box[2] - 0.25, box[0] + 0.25, box[3] - 0.25, box[1] + 0.25)
    return bytes(h)


def ground():
    """Rough ground over the whole block, about 1 return in 2 m²."""
    rng = np.random.default_rng(7)
    x, y = rng.uniform(1000, 1300, 45_000), rng.uniform(5000, 5300, 45_000)
    return x, y, (700 + 0.4 * (x - 1000) + 3 * np.sin(x / 4) * np.cos(y / 5)).astype(np.float32)


def tile_points(name, all_ground):
    x, y, z = all_ground
    x0, y0, x1, y1 = BOXES[name]
    k = (x >= x0) & (x < x1) & (y >= y0) & (y < y1)
    return (x[k] - x0).astype(np.float32), (y[k] - y1).astype(np.float32), z[k]


def surface(px, py, pz):
    gx, gy = np.meshgrid(np.arange(100) + 0.5, -(np.arange(100) + 0.5))
    return LinearNDInterpolator(np.column_stack([px, py]), pz)(gx, gy)


class Edges(unittest.TestCase):
    def test_header_box_is_the_tile_grid(self):
        self.assertEqual(edges.header_box(header(BOXES["11"])), BOXES["11"])
        with self.assertRaises(ValueError):
            edges.header_box(b"<html>")

    def test_neighbours_include_corners_and_stop_at_the_border(self):
        near = edges.neighbours(BOXES)
        self.assertEqual(len(near["11"]), 8)
        self.assertEqual(near["00"], ["01", "10", "11"])
        self.assertEqual(edges.neighbours({"a": (0, 0, 10, 10), "b": (31, 0, 40, 10)}), {"a": [], "b": []})

    def test_borders_give_the_tile_the_ground_of_one_model(self):
        everything = ground()
        with tempfile.TemporaryDirectory() as d:
            paths = []
            for n in edges.neighbours(BOXES)["11"]:
                paths.append(Path(d) / f"{n}.npz")
                edges.save_border(paths[-1], n, BOXES[n], *tile_points(n, everything), {"11": BOXES["11"]})
            lent = edges.borrowed(BOXES["11"], paths)
        own = tile_points("11", everything)
        x0, _, _, y1 = BOXES["11"]
        whole = surface(everything[0] - x0, everything[1] - y1, everything[2])
        joined = surface(*(np.concatenate(p) for p in zip(own, lent)))
        self.assertLess(np.abs(joined - whole).max(), 0.001)
        alone = np.abs(surface(*own) - whole)  # the fault this module is for
        self.assertGreater(np.nanmax(alone), 0.5)
        self.assertTrue(((lent[0] >= -20) & (lent[0] < 120) & (lent[1] >= -120) & (lent[1] < 20)).all())

    def test_a_saved_border_serves_only_its_flight_and_neighbours(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "00.npz"
            edges.save_border(p, "00_2025.laz", BOXES["00"], *tile_points("00", ground()), {"01": BOXES["01"]})
            self.assertTrue(edges.border_serves(p, "00_2025.laz", ["01"]))
            self.assertFalse(edges.border_serves(p, "00_2025.laz", ["01", "10"]))
            self.assertFalse(edges.border_serves(p, "00_2026.laz", ["01"]))
            self.assertFalse(edges.border_serves(Path(d) / "none.npz", "x", []))


class Job(unittest.TestCase):
    """`area_job.main` with the downloads, the LAZ and the GPU stubbed: what is read, and with which borders."""

    def run_job(self, mine, broken=(), again=None):
        everything, made, downloads = ground(), {}, []
        stub = types.ModuleType("tile_products")

        def read_points(laz):
            name = Path(laz).stem
            if name in broken:
                raise OSError("damaged file")
            x, y, z = tile_points(name, everything)
            return None, BOXES[name], x, y, z, np.ones(x.size, bool), x.size

        def products(points, out, name, borders=(), read_s=0.0):
            made[name] = sorted(p.stem for p in borders)
            (out / f"{name}_bem_1m.tif").write_text("raster")
            return {"tile": name, "returns": points[-1], "timings_s": {"total": 0}, "lent": int(edges.borrowed(points[1], borders)[0].size)}

        stub.read_points, stub.products = read_points, products
        cupy = types.ModuleType("cupy")
        cupy.get_default_memory_pool = lambda: types.SimpleNamespace(free_all_blocks=lambda: None)

        def download(url, dest):
            downloads.append(dest.stem)
            dest.write_text("laz")
            return 0.0

        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            root = Path(d)
            saved = {k: getattr(area_job, k) for k in ("ROOT", "LAZ", "OUT", "WORK", "setup", "download", "read_boxes")}
            modules = {k: sys.modules.get(k) for k in ("tile_products", "cupy")}
            argv = sys.argv
            try:
                area_job.ROOT, area_job.LAZ, area_job.OUT, area_job.WORK = root, root / "laz", root / "out", root / "work"
                area_job.setup, area_job.download, area_job.read_boxes = (lambda: None), download, (lambda rows: dict(BOXES))
                sys.modules.update(tile_products=stub, cupy=cupy)
                sys.argv = ["area_job.py"]
                for tiles in (mine, again) if again else (mine,):
                    downloads.clear()
                    for file, names in (("area_tiles.csv", BOXES), ("tiles.csv", tiles)):
                        with open(root / file, "w", newline="") as f:
                            w = csv.writer(f)
                            w.writerow(["maptile", "filename", "s3Url"])
                            w.writerows([n, f"{n}.laz", "-"] for n in names)
                    area_job.main()
                records = {p.stem: json.loads(p.read_text()) for p in (root / "out").glob("??.json")}
                left = [p.name for folder in ("laz", "work") for p in (root / folder).iterdir()]
                failed = json.loads((root / "out" / "failed.json").read_text())
            finally:
                for k, v in saved.items():
                    setattr(area_job, k, v)
                for k, v in modules.items():
                    sys.modules.pop(k) if v is None else sys.modules.__setitem__(k, v)
                sys.argv = argv
        return types.SimpleNamespace(made=made, downloads=sorted(downloads), records=records, left=left, failed=failed)

    def test_every_tile_gets_every_neighbour_and_is_read_once(self):
        j = self.run_job(list(BOXES))
        self.assertEqual(j.made, edges.neighbours(BOXES))
        self.assertEqual(j.downloads, sorted(BOXES))
        self.assertTrue(all(r["lent"] > 0 and r["neighbours_missing"] == [] for r in j.records.values()))
        self.assertEqual((j.left, j.failed), ([], {}))

    def test_a_neighbour_of_another_vm_is_read_for_its_border_only(self):
        j = self.run_job(["00"])
        self.assertEqual(j.made, {"00": ["01", "10", "11"]})
        self.assertEqual(j.downloads, ["00", "01", "10", "11"])

    def test_resuming_reads_no_neighbour_whose_border_is_saved(self):
        j = self.run_job(["00", "01", "02", "10", "11", "12"], again=list(BOXES))
        self.assertEqual(j.downloads, ["20", "21", "22"])
        self.assertEqual(j.made, edges.neighbours(BOXES))

    def test_a_tile_that_cannot_be_read_does_not_stop_its_neighbours(self):
        j = self.run_job(list(BOXES), broken={"11"})
        self.assertEqual(sorted(j.records), sorted(set(BOXES) - {"11"}))
        self.assertEqual(list(j.failed), ["11"])
        self.assertTrue(all(r["neighbours_missing"] == ["11"] for r in j.records.values()))
        self.assertEqual(j.left, [])


if __name__ == "__main__":
    unittest.main()
