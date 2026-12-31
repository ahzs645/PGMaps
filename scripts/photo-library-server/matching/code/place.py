"""How alike two photos are as pictures of one place, whatever the day and the light: MegaLoc (Berton and Masone, 2025; MIT, code and weights).

Of 142 campus photos, held against those of other days only, 90% had one of the same place among its first 5, where DINOv2 small, which
compares the pictures as they are (vidx.py), had 75%. Among the first 24 it was 94% against 86%.
"""

import os

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps

D = os.environ.get("MATCH_DEVICE", "mps")
SIDE = 322
_M = []


def places(files):
    """One row of numbers for each picture. The product of two rows is 1 for the same picture."""
    if not _M:
        _M.append(torch.hub.load("gmberton/MegaLoc", "get_trained_model", trust_repo=True).eval().to(D))
    mean, spread = torch.tensor([0.485, 0.456, 0.406]), torch.tensor([0.229, 0.224, 0.225])
    out = []
    with torch.no_grad():
        for at in range(0, len(files), 16):
            some = [np.asarray(ImageOps.exif_transpose(Image.open(file)).convert("RGB")) for file in files[at : at + 16]]
            some = [cv2.resize(one, (SIDE, SIDE), interpolation=cv2.INTER_AREA) for one in some]
            batch = ((torch.from_numpy(np.stack(some)).float() / 255 - mean) / spread).permute(0, 3, 1, 2)
            rows = _M[0](batch.to(D)).float()
            out.append(torch.nn.functional.normalize(rows, dim=1).cpu().numpy())
    return np.concatenate(out).astype(np.float32)
