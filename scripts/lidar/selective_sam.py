"""Optional CPU inference with onnx-community/sam2.1-hiera-tiny-ONNX.

Use the unquantized vision_encoder and prompt_encoder_mask_decoder exports
and their companion .onnx_data files. The caller chooses the weights directory.
"""

from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates


def relief(xyz, side):
    n = int(np.ceil(side * 4))
    grid = np.zeros((n, n))
    rc = np.clip(np.floor(np.c_[side - xyz[:, 1], xyz[:, 0]] * 4).astype(int), 0, n - 1)
    np.maximum.at(grid, (rc[:, 0], rc[:, 1]), xyz[:, 2])
    d, index = distance_transform_edt(grid <= 0, return_indices=True)
    grid = np.where((grid <= 0) & (d < 3), grid[tuple(index)], grid)
    grid = gaussian_filter(grid, 0.95)
    gy, gx = np.gradient(grid, 0.25)
    shade = 1 + np.clip((0.65 * gx + 0.65 * gy + 1) / np.sqrt(1 + gx**2 + gy**2), -1, 1)
    height = np.clip(grid / max(np.percentile(grid, 99.9), 1.0), 0, 1)
    rgb = np.stack(
        [
            height * 0.7 + 0.15 * shade,
            height * 0.55 + 0.22 * shade,
            height * 0.6 + 0.15 * shade,
        ],
        axis=-1,
    )
    return Image.fromarray(np.uint8(255 * np.clip(rgb, 0, 1))).resize(
        (1024, 1024), Image.Resampling.BILINEAR
    )


class SamBoxes:
    def __init__(self, folder: Path, *, device="cpu", profile=None):
        import onnxruntime as ort

        if device not in ("cpu", "cuda"):
            raise ValueError("Expected cpu or cuda")
        provider = (
            "CUDAExecutionProvider" if device == "cuda" else "CPUExecutionProvider"
        )
        if provider not in ort.get_available_providers():
            raise RuntimeError(f"{provider} unavailable in the installed ONNX Runtime")
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        opts.inter_op_num_threads = 1
        opts.log_severity_level = 3

        def load_session(name):
            if profile:
                opts.enable_profiling = True
                opts.profile_file_prefix = str(profile) + "-" + name
            return ort.InferenceSession(
                str(folder / (name + ".onnx")), opts, providers=[provider]
            )

        self.encoder = load_session("vision_encoder")
        self.decoder = load_session("prompt_encoder_mask_decoder")
        for session in (self.encoder, self.decoder):
            if session.get_providers()[0] != provider:
                raise RuntimeError(f"Failed to initialize {provider}")
            session.disable_fallback()

    def encode(self, xyz, side):
        self.side = side
        image = np.asarray(relief(xyz, side), dtype=np.float32) / 255.0
        pixels = ((image - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]).astype("f")
        emb = self.encoder.run(
            None,
            {
                self.encoder.get_inputs()[0].name: np.ascontiguousarray(
                    pixels.transpose(2, 0, 1)[None]
                )
            },
        )
        self.feed = {f"image_embeddings.{i}": v for i, v in enumerate(emb)}

    def mask(self, box, points):
        x0, y0, x1, y1 = box
        box = np.array([x0, self.side - y1, x1, self.side - y0]) * 1024 / self.side + [
            -2,
            -2,
            2,
            2,
        ]
        scores, masks, _ = self.decoder.run(
            None,
            dict(
                self.feed,
                input_points=np.zeros((1, 1, 0, 2), "f"),
                input_labels=np.zeros((1, 1, 0), "int64"),
                input_boxes=box.clip(0, 1024).astype("f").reshape(1, 1, 4),
            ),
        )
        mask = masks[0, 0, np.argmax(scores)]
        coords = (
            np.vstack([self.side - points[:, 1], points[:, 0]]) * 256 / self.side - 0.5
        )
        return map_coordinates(mask, coords, order=1)
