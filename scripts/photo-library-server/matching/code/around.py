"""Street panoramas as placed photos: each is looked at in eight directions, and what it shares with a photo is put on the model.

Their places are known less well than a photo's: about 1.75 m out and 0.85 m too low, measured on 72 of them against the model: all much the
same way. One move for all of them leaves 0.7 m.
"""

import cv2
import numpy as np
from cam import cast, eye, mesh, rays
from find2 import stored
from lightglue.utils import rbd
from PIL import Image
from rm import lgm

"""East, up and south, metres."""
MOVED = np.array([1.23, 0.85, -0.87])
SIDE, LENS, UP = 640, 75, 8
"""Farther off than this, a small turn of the panorama is too many metres."""
FAR = 300
_last = {}


def stands(camera):
    return eye(camera) + MOVED


def flat(file, camera, look, wide=SIDE, high=SIDE):
    """What a camera that looks as `look` does sees of a panorama. The middle of its picture is where its own camera faces."""
    if file not in _last:
        _last.clear()
        _last[file] = np.asarray(Image.open(file).convert("RGB"))
    whole = _last[file]
    tall, long = whole.shape[:2]
    x, y = np.meshgrid(np.arange(wide) + 0.5, np.arange(high) + 0.5)
    way = rays(look, np.stack([x.ravel(), y.ravel()], 1), (wide, high))
    turn = np.degrees(np.arctan2(way[:, 0], -way[:, 2])) - camera["bearing"]
    across = ((turn + 180) % 360) / 360 * long - 0.5
    down = (90 - np.degrees(np.arcsin(np.clip(way[:, 1], -1, 1)))) / 180 * tall - 0.5
    return cv2.remap(
        whole, across.reshape(high, wide).astype(np.float32), down.reshape(high, wide).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP
    )  # fmt: skip


def held(here, there):
    """The pairs that two cameras could have seen: any two pictures have some twenty in common, also of different places."""
    none = np.zeros(len(here), bool)
    if len(here) < 15:
        return none
    try:
        good = cv2.findFundamentalMat(here.astype(np.float64), there.astype(np.float64), cv2.USAC_MAGSAC, 3, 0.999, 5000)[1]
    except cv2.error:
        return none
    good = none if good is None else good.ravel().astype(bool)
    return good if good.sum() >= 15 and good.mean() >= 0.3 else none


def shared(mine, name, file, camera):
    """The points of a photo that a panorama has too, and where on the model they are."""
    points, eyes = mine["keypoints"][0].cpu().numpy(), stands(camera)
    uv, places = [], []
    for bearing in range(0, 360, 45):
        look = {"bearing": bearing, "pitch": UP, "roll": 0, "hfov": LENS}
        theirs = stored(f"a{name}-{bearing}", 1300, lambda: flat(file, camera, look))
        found = rbd(lgm(1300)[1]({"image0": mine, "image1": theirs}))
        pairs = found["matches"][found["scores"] > 0.2].cpu().numpy()
        here, there = points[pairs[:, 0]], theirs["keypoints"][0].cpu().numpy()[pairs[:, 1]]
        good = held(here, there)
        if not good.any():
            continue
        ahead = rays(look, there[good], (SIDE, SIDE))
        far, _ = cast(mesh("outdoors"), eyes, ahead)
        hits = np.isfinite(far) & (far < FAR)
        uv.append(here[good][hits])
        places.append((eyes + far[:, None] * ahead)[hits])
    return (np.concatenate(uv), np.concatenate(places)) if uv else (np.zeros((0, 2)), np.zeros((0, 3)))
