"""Exercise the compute comparisons offline, without requiring a GPU."""

import hashlib
import tempfile
import unittest
from importlib.util import find_spec
from pathlib import Path

import numpy as np

import benchmark_inputs
import benchmark_tree_cuda
from heatmaps import canopy_cover


class InputTests(unittest.TestCase):
    def test_reject_unpinned_local_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            name = "height-1m.tif"
            (Path(tmp) / name).write_bytes(b"some other tile")
            with self.assertRaisesRegex(ValueError, "Unrecognized input"):
                benchmark_inputs.read_input(name, Path(tmp))

    def test_same_cylinder_for_both_models(self):
        folder = (
            Path(__file__).resolve().parents[2]
            / "docs/research/hf-tree-model-tests/cpu-results"
        )
        for plot in benchmark_tree_cuda.PLOTS:
            samples = []
            for model, spec in benchmark_tree_cuda.MODELS.items():
                path = folder / f"{model}-{plot}-points.npz"
                self.assertEqual(
                    hashlib.sha256(path.read_bytes()).hexdigest(), spec[-1][plot]
                )
                xyz, ids = benchmark_tree_cuda.inputs(path, plot)
                self.assertEqual(len(ids), len(np.unique(ids)))
                self.assertEqual(xyz.shape, (len(ids), 3))
                samples.append((xyz, ids))
            for first, second in zip(*samples):
                np.testing.assert_array_equal(first, second)


@unittest.skipUnless(
    find_spec("torch") and find_spec("sklearn"), "optional compute dependencies"
)
class TensorTests(unittest.TestCase):
    def test_masks_exact_thresholds_and_independent_planes(self):
        import torch
        from benchmark_compute import reference_cover, tensor_cover

        grid = np.full((21, 21), 2, dtype="float32")
        grid[10, 10:12] = [5, 6]
        grid.flat[:88] = np.nan
        # At 353 valid cells the centre just passes. Dropping one more
        # sample, or dropping the centre itself, must mask it.
        layers = np.stack([grid] * 4)
        layers[2, 4, 4] = np.nan
        layers[3, 0, 0] = 5
        layers[3, 10, 10] = np.nan
        limits = [2, 5, 2, 5]
        actual = tensor_cover(
            torch.from_numpy(layers),
            torch.ones(1, 1, 1, 21),
            torch.tensor(limits)[:, None, None],
        ).numpy()
        np.testing.assert_allclose(
            actual[:, 10, 10], [200 / 353, 100 / 353, np.nan, np.nan], atol=1e-6
        )
        for layer, limit, result in zip(layers, limits, actual):
            expected = canopy_cover(layer, np.isfinite(layer), limit)
            np.testing.assert_allclose(
                reference_cover(layer, limit), expected, atol=1e-10
            )
            np.testing.assert_allclose(result, expected, rtol=0, atol=1e-5)

    def test_packed_folds_with_unequal_tree_depths(self):
        import torch
        from sklearn.ensemble import RandomForestRegressor
        from benchmark_compute import pack_forests, predict

        x = np.arange(36, dtype="float32").reshape(18, 2)
        y = np.column_stack([x[:, 1] ** 2, x[:, 0]])
        models = [
            RandomForestRegressor(n_estimators=4, random_state=42).fit(x, target)
            for target in (np.zeros_like(y), y)
        ]
        folds = np.arange(len(x)) % 2
        packed, depth = pack_forests(models, folds)
        result = predict(torch.from_numpy(x), packed, depth).numpy()
        for fold, model in enumerate(models):
            rows = folds == fold
            np.testing.assert_allclose(result[rows], model.predict(x[rows]))
