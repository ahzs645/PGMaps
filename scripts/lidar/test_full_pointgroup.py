"""Coverage, seam continuity and original-row ownership checks for full runs."""

import hashlib
import json
import tempfile
import unittest
from importlib.util import find_spec
from pathlib import Path

import numpy as np
from merge_full_pointgroup import (
    Components,
    merge,
    stitch_tile,
    map_owner_labels,
    label_counts,
)
from pointgroup_full_runtime import centres_for_core, merge_window


class FullPointGroupTests(unittest.TestCase):
    def test_window_lattice_covers_edges_and_corners(self):
        low = np.array([511450.0, 5971000.0])
        high = low + 50
        centres = np.array([c for c, *_ in centres_for_core([low, high], low)])
        x, y = np.meshgrid(
            np.linspace(low[0], high[0], 101), np.linspace(low[1], high[1], 101)
        )
        points = np.column_stack([x.ravel(), y.ravel()])
        distances = ((points[:, None, :] - centres[None, :, :]) ** 2).sum(2).min(1)
        self.assertLess(float(distances.max()), 8**2)
        self.assertTrue(np.all(centres - 8 >= low - 16))
        self.assertTrue(np.all(centres + 8 <= high + 16))

    def test_overlapping_windows_keep_one_id_and_disjoint_objects_separate(self):
        result, n = merge_window(
            np.array([4, 4, 4, -1, -1, -1]), np.array([8, 8, 8, 8, -1, -1]), 5
        )
        np.testing.assert_array_equal(result, [4, 4, 4, 4, -1, -1])
        self.assertEqual(n, 5)
        result, n = merge_window(result, np.array([-1, -1, -1, -1, 0, 0]), n)
        np.testing.assert_array_equal(result, [4, 4, 4, 4, 5, 5])
        self.assertEqual(n, 6)

    def test_cross_tile_components_join_transitively(self):
        components = Components()
        a = components.add()
        b = components.add()
        mapping, values = stitch_tile(
            components, np.array([a, a, b, b, -1]), np.array([2, 2, 2, 2, 2])
        )
        self.assertEqual(components.root(a), components.root(b))
        self.assertEqual(mapping[2], components.root(a))
        self.assertEqual(len(np.unique(components.resolve(values))), 1)

    def test_sparse_ids_and_threshold_are_exact(self):
        components = Components()
        a = components.add()
        previous = np.array([a] * 3 + [-1] * 8, dtype=np.int32)
        labels = np.array([2000000000] * 10 + [0], dtype=np.int32)
        mapping, halo = stitch_tile(components, previous, labels)
        # 3 / 10 exactly must not join. The first three previous rows survive in the halo.
        self.assertEqual(mapping, {0: 1, 2000000000: 2})
        np.testing.assert_array_equal(halo, [a] * 3 + [2] * 7 + [1])
        np.testing.assert_array_equal(
            map_owner_labels(np.array([-1, 2000000000, 0]), mapping), [-1, 2, 1]
        )
        np.testing.assert_array_equal(previous, [a] * 3 + [-1] * 8)
        mapping, halo = stitch_tile(components, previous, np.full(11, -1))
        self.assertEqual(mapping, {})
        np.testing.assert_array_equal(halo, previous)
        np.testing.assert_array_equal(
            map_owner_labels(np.full(11, -1), mapping), np.full(11, -1)
        )

    def test_counts_reconstruct_dense_and_sparse_labels(self):
        for values in ([], [2000000010, 2000000011, 2000000010], [0, 2000000000, 0, 7]):
            arr = np.array(values, dtype=np.int32)
            ids, index, counts = label_counts(arr)
            np.testing.assert_array_equal(ids[index], arr)
            np.testing.assert_array_equal(counts, np.unique(arr, return_counts=True)[1])

    def write_fixture(self, root, duplicate_owner=False):
        inputs = root / "input"
        run = root / "run"
        inputs.mkdir()
        run.mkdir()
        source = "fixture-source-hash"
        tiles = [{"x": 0, "y": 0, "returns": 4}, {"x": 1, "y": 0, "returns": 4}]
        (inputs / "manifest.json").write_text(
            json.dumps({"point_count": 8, "source_sha256": source, "tiles": tiles})
        )
        (run / "run.json").write_text(
            json.dumps(
                {
                    "model": "sat",
                    "adapter": "test-shared-adapter",
                    "source_sha256": source,
                }
            )
        )
        (run / "inference-completed.json").write_text(
            json.dumps({"core_returns_processed": 8, "source_sha256": source})
        )
        for key, rows, core, semantic, instance in [
            (
                "0-0",
                [0, 1, 2, 3, 4, 5],
                [1, 1, 1, 1, 0, 0],
                [0, 1, 1, 1, 1, 0],
                [-1, 0, 0, 0, 0, -1],
            ),
            (
                "1-0",
                [2, 3, 4, 5, 6, 7],
                [0, 0, 1, 1, 1, 1],
                [1, 1, 1, 1, 0, 0],
                [3, 3, 3, 3, -1, -1],
            ),
        ]:
            if duplicate_owner and key == "1-0":
                core = [0, 1, 0, 1, 1, 1]
            path = run / f"tile-{key}.npz"
            np.savez_compressed(
                path,
                source_rows=np.array(rows),
                core=np.array(core, dtype=bool),
                semantic=np.array(semantic),
                instance=np.array(instance),
            )
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            (run / f"tile-{key}.json").write_text(
                json.dumps({"point_output_sha256": digest})
            )
        return inputs, run

    def test_full_merge_preserves_every_row_and_deduplicates_boundary_tree(self):
        with tempfile.TemporaryDirectory() as temporary:
            inputs, run = self.write_fixture(Path(temporary))
            merge(inputs, run)
            summary = json.loads((run / "merged/summary.json").read_text())
            self.assertEqual(summary["original_returns"], 8)
            self.assertEqual(summary["missing_returns"], 0)
            self.assertEqual(summary["tree_candidates"], 1)
            np.testing.assert_array_equal(
                np.load(run / "merged/instance.npy"), [-1, 0, 0, 0, 0, 0, -1, -1]
            )
            np.testing.assert_array_equal(
                np.load(run / "merged/semantic.npy"), [0, 1, 1, 1, 1, 1, 0, 0]
            )

    def test_duplicate_core_ownership_prevents_success_marker(self):
        with tempfile.TemporaryDirectory() as temporary:
            inputs, run = self.write_fixture(Path(temporary), True)
            with self.assertRaisesRegex(ValueError, "multiple core owners"):
                merge(inputs, run)
            self.assertFalse((run / "merged/summary.json").exists())

    @unittest.skipUnless(find_spec("zstandard"), "Zstd checkpoint integration")
    def test_zstd_worker_resume_and_mixed_format_merge(self):
        from types import SimpleNamespace
        from unittest.mock import patch
        import torch
        from prepare_full_tile import DTYPE, atomic_json
        from run_full_pointgroup import run
        from pointgroup_cache import read_tile
        from full_tile_cuda import collect

        class FixtureModel:
            classes = 2

            def subsample(self, local, seed):
                return SimpleNamespace(
                    pos=torch.from_numpy(local), origin_id=torch.arange(len(local))
                )

            def predict(self, xyz, ids, seed):
                return (
                    ids.numpy(),
                    np.tile([0.0, 1.0], (len(ids), 1)),
                    np.zeros(len(ids), dtype=np.int32),
                    1,
                )

        with tempfile.TemporaryDirectory() as tmp, patch(
            "pointgroup_full_runtime.PointGroup", return_value=FixtureModel()
        ):
            root = Path(tmp)
            weights = root / "fixture"
            weights.write_bytes(b"weights")
            tiles = []
            for i, x in enumerate([49, 51]):
                file = f"tile-{i}-0.bin"
                np.array([(x, 10, 3, i)], dtype=DTYPE).tofile(root / file)
                tiles.append(dict(file=file, x=i, y=0, returns=1))
            atomic_json(
                root / "manifest.json",
                dict(
                    source_sha256="src",
                    point_count=2,
                    tile_size_m=50,
                    origin_xy=[0, 0],
                    scales=[1, 1, 1],
                    offsets=[0, 0, 0],
                    tiles=tiles,
                ),
            )
            workers = []
            for i, codec in enumerate(["zstd", "npz"]):
                args = SimpleNamespace(
                    input=root,
                    output=root / codec,
                    weights=weights,
                    model="sat",
                    device="cpu",
                    threads=1,
                    repo=root,
                    only=None,
                    cache=codec,
                )
                key = f"{i}-0"
                run(args, verified_revision="test", owned={key})
                with patch.object(
                    FixtureModel,
                    "predict",
                    side_effect=AssertionError("resumed tile was recomputed"),
                ):
                    run(args, verified_revision="test", owned={key})
                arrays = read_tile(args.output / f"tile-{key}.json")
                self.assertEqual(len(arrays["core"]), 2)
                self.assertEqual(arrays["core"].sum(), 1)
                self.assertTrue((arrays["predictions_per_return"] > 0).all())
                workers.append(args.output)
            target = root / "collected"
            collect(root, workers, target)
            self.assertTrue((target / "tile-0-0.npz.zst").exists())
            merge(root, target)
            np.testing.assert_array_equal(
                np.load(target / "merged/instance.npy"), [0, 0]
            )
            np.testing.assert_array_equal(
                np.load(target / "merged/semantic.npy"), [1, 1]
            )

    def test_annotated_laz_preserves_original_fields_and_source_order(self):
        import laspy
        from export_full_pointgroup_comparison import annotate

        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            header = laspy.LasHeader(point_format=6, version="1.4")
            header.scales = np.array([0.01, 0.01, 0.01])
            header.offsets = np.array([511450.0, 5971000.0, 500.0])
            header.add_extra_dim(
                laspy.ExtraBytesParams(name="original_extra", type="i2")
            )
            source = laspy.LasData(header)
            source.x = [511450, 511451, 511452]
            source.y = [5971000, 5971001, 5971002]
            source.z = [510, 520, 530]
            source.intensity = [11, 123, 64000]
            source.classification = [2, 5, 18]
            source.withheld = [0, 1, 0]
            source.gps_time = [15.1, 15.2, 15.3]
            source.original_extra = [-4, 7, 19]
            source.write(root / "original.las")
            arrays = {
                "sat_instance": np.array([-1, 2, 3]),
                "sat_semantic": np.array([0, 1, 1]),
                "forainet_instance": np.array([-1, 5, -1]),
                "forainet_semantic": np.array([1, 3, 0]),
            }
            annotate(root / "original.las", root / "classified.laz", arrays, 3)
            result = laspy.read(root / "classified.laz")
            for name in source.point_format.dimension_names:
                np.testing.assert_array_equal(source[name], result[name])
            for name, values in arrays.items():
                np.testing.assert_array_equal(result[name], values)


if __name__ == "__main__":
    unittest.main()
