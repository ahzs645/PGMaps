"""Windowed canopy cover on a buffered one-metre CHM. Torch is optional."""

import numpy as np
import scipy.ndimage as ndi


def resolve_device(device):
    if device == "cpu":
        return "cpu"
    if device not in ("auto", "cuda"):
        raise ValueError("Unknown cover backend")
    try:
        import torch
    except ImportError:
        torch = None
    if torch is not None and torch.cuda.is_available():
        return "cuda"
    if device == "cuda":
        raise RuntimeError(
            "CUDA requested but no CUDA-enabled Torch device is available"
        )
    return "cpu"


def reference_cover(h, threshold=2):
    # Same 21 m window, 80% support and >2 m threshold as heatmaps.canopy_cover.
    valid = np.isfinite(h)
    n = ndi.uniform_filter(valid.astype(float), 21, mode="constant") * 441
    k = ndi.uniform_filter((h > threshold).astype(float), 21, mode="constant") * 441
    return np.where(
        valid & (n >= 352.8), np.clip(100 * k / np.maximum(1, n), 0, 100), np.nan
    )


def tensor_cover(h, kernel, threshold=2):
    import torch
    from torch.nn import functional as F

    valid = torch.isfinite(h)
    counts = torch.stack((valid, h > threshold)).float().reshape(-1, 1, *h.shape[-2:])
    counts = F.conv2d(counts, kernel, padding=(0, 10))
    n, k = F.conv2d(counts, kernel.transpose(2, 3), padding=(10, 0)).reshape(
        2, *h.shape
    )
    return torch.where(valid & (n >= 353), 100 * k / n.clamp(min=1), torch.nan)


def cover_layers(chm, device):
    """Compute both PGMaps thresholds before cutting the mapsheet."""
    if chm.ndim != 2 or chm.dtype != np.float32 or np.isinf(chm).any():
        raise ValueError("Expected a float32 CHM with NaN for missing heights")
    if device == "cpu":
        return np.stack([reference_cover(chm, t) for t in (2, 5)]).astype("f4")
    if device != "cuda":
        raise ValueError("Resolve the cover backend first")
    import torch

    with torch.inference_mode(), torch.backends.cudnn.flags(
        enabled=True, deterministic=True, allow_tf32=False
    ):
        # One upload for both windows and one readback. Each grid keeps its own mask.
        uploaded = torch.from_numpy(chm).to(device)
        kernel = torch.ones((1, 1, 1, 21), device=device)
        return (
            torch.stack([tensor_cover(uploaded, kernel, t) for t in (2, 5)])
            .cpu()
            .numpy()
        )
