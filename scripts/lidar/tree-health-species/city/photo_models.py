"""The two ready-made dead-tree photo models. Weights are downloaded once into TREE_WORK/models and checked.

DTE-aerial (SegFormer MiT-B3; background, live tree, dead tree): https://huggingface.co/ayushi3536/DTE-aerial-model, CC BY 4.0.
TreeMortNet (one 64 x 64 crown chip, R G B NIR at 60 cm; probability dead): https://github.com/mickeycampbell/TreeMortNet, MIT.
"""

import hashlib
import os
import urllib.request

os.environ["KERAS_BACKEND"] = "torch"
import numpy as np
import torch
import torch.nn.functional as F

from common import WORK

DTE = (
    "dte-aerial.safetensors",
    "fb5bf8c5c602f56fe6bec265e180dbb21eaae27b4a167d09ffeca6628510f126",
    "https://huggingface.co/ayushi3536/DTE-aerial-model/resolve/9a31c925bd0ffa9024b41efc568c0c512a659f8f/DTE_aerial_model.safetensors",
)
TREEMORTNET = (
    "treemortnet.keras",
    "3710d15f4a4c3fefbb5cac7c9ea6eeeae2b6f5a67593dcce606b048ca093f9c5",
    "https://raw.githubusercontent.com/mickeycampbell/TreeMortNet/bf6cd63d0fc27c39c76d12292e9f0aa7b39e03bc/treemortnet/models/model.keras",
)
TREEMORTNET_LIVE = np.array(
    [42.0, 52.0, 45.0, 92.0]
)  # median R G B NIR of live crowns in its authors' validation chips
MEAN = torch.tensor([0.485, 0.456, 0.406])[:, None, None]
STD = torch.tensor([0.229, 0.224, 0.225])[:, None, None]


def weights(name, sha256, url):
    path = WORK / "models" / name
    if not path.exists():
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(url, part)
        part.rename(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha256:
        raise SystemExit(f"{path} is not the file these results were made with")
    return path


def load_dte():
    from safetensors.torch import load_file
    from transformers import SegformerConfig, SegformerForSemanticSegmentation

    model = SegformerForSemanticSegmentation(
        SegformerConfig(
            num_labels=3,
            depths=[3, 4, 18, 3],
            hidden_sizes=[64, 128, 320, 512],
            decoder_hidden_size=768,
            num_attention_heads=[1, 2, 5, 8],
            sr_ratios=[8, 4, 2, 1],
            mlp_ratios=[4, 4, 4, 4],
            patch_sizes=[7, 3, 3, 3],
            strides=[4, 2, 2, 2],
        )
    )
    state = {k.removeprefix("module.").removeprefix("model."): v for k, v in load_file(weights(*DTE)).items()}
    model.load_state_dict(state, strict=True)
    return model.eval()


@torch.inference_mode()
def run_dte(model, rgb):
    """rgb: 3 x H x W, 0-255, about 10 cm pixels. Returns 3 x H x W probabilities; [2] is dead."""
    x = ((torch.from_numpy(rgb.copy()).float() / 255 - MEAN) / STD)[None]
    logits = model(pixel_values=x).logits
    return F.interpolate(logits, size=rgb.shape[1:], mode="bilinear", align_corners=False)[0].softmax(0).numpy()


def load_treemortnet():
    import keras

    return keras.models.load_model(weights(*TREEMORTNET), compile=False)


def run_treemortnet(model, chips):
    """chips: N x 64 x 64 x 4, 0-255, black outside the crown."""
    return model.predict(chips.astype("float32") / 255, batch_size=48, verbose=0).ravel()


def load_dte_fast(threads=0):
    """DTE-aerial through OpenVINO, about 10 times faster on Intel processors with AMX. Give it to run_dte_fast.
    Against the original it changed 0.3% of pixels."""
    import openvino as ov

    path = WORK / "models" / "dte-aerial-1024.xml"
    if not path.exists():

        class Logits(torch.nn.Module):
            def __init__(self, model):
                super().__init__()
                self.model = model

            def forward(self, x):
                return self.model(pixel_values=x).logits

        example = (torch.zeros(1, 3, 1024, 1024),)
        model = ov.convert_model(torch.export.export(Logits(load_dte()), example))
        model.reshape([1, 3, 1024, 1024])
        ov.save_model(model, path, compress_to_fp16=False)
    hints = {"PERFORMANCE_HINT": "LATENCY", "INFERENCE_NUM_THREADS": threads}
    return ov.Core().compile_model(path, "CPU", hints)


def run_dte_fast(model, rgb):
    """As run_dte, for squares of exactly 1024 pixels."""
    x = ((torch.from_numpy(rgb.copy()).float() / 255 - MEAN) / STD)[None].numpy()
    logits = torch.from_numpy(model(x)[0].copy())
    return F.interpolate(logits, size=(1024, 1024), mode="bilinear", align_corners=False)[0].softmax(0).numpy()
