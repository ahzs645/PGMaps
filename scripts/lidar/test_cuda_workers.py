import hashlib
import tempfile
import unittest
from pathlib import Path

from full_tile_cuda import split_inputs, collect
from prepare_full_tile import atomic_json


class WorkerTests(unittest.TestCase):
    def test_load_balancing_and_complete_collection(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            tiles = [dict(x=i, y=0, returns=n) for i, n in enumerate([4, 2, 2])]
            atomic_json(base / "manifest.json", dict(tiles=tiles, point_count=8))
            groups = split_inputs(base, 2)
            self.assertEqual(groups, [["0-0"], ["1-0", "2-0"]])
            outputs = []
            for ix, keys in enumerate(groups):
                part = base / str(ix)
                part.mkdir()
                outputs.append(part)
                atomic_json(part / "run.json", dict(device="cuda"))
                for key in keys:
                    atomic_json(
                        part / f"tile-{key}.json",
                        dict(
                            stage="core_inference_completed",
                            tile=key,
                            point_output_sha256=hashlib.sha256(b"").hexdigest(),
                            core_missing_returns=0,
                            core_returns=tiles[int(key[0])]["returns"],
                            window_inputs=[
                                dict(
                                    x_index=0,
                                    y_index=1,
                                    representative_source_ids_sha256="abc",
                                )
                            ],
                        ),
                    )
                    (part / f"tile-{key}.npz").touch()
            for case, workers in [
                ("missing", outputs[:1]),
                ("duplicate", outputs + outputs[:1]),
            ]:
                with self.assertRaises(ValueError):
                    collect(base, workers, base / case)
                self.assertFalse((base / case / "inference-completed.json").exists())
            report = collect(base, outputs, base / "ok")
            self.assertEqual(report["windows"], 3)
            self.assertEqual(report["core_returns_processed"], 8)
