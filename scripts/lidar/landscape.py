"""Reusable preparation for local metre scenes. Rows increase northwards."""

import base64

import numpy as np
from pyproj import Transformer
from scipy import ndimage as ndi

to_mercator = Transformer.from_crs(4326, 3857, always_xy=True)
to_degrees = Transformer.from_crs(3857, 4326, always_xy=True)


def encode(a, dtype="u1"):
    return base64.b64encode(a.astype(dtype).tobytes()).decode()


def xy(site, offsets):
    x, y = to_mercator.transform(*site)
    d = offsets / np.cos(np.radians(site[1]))
    return np.meshgrid(d + x, d + y)


def sample(src, grid):
    x, y = Transformer.from_crs(3857, src.crs, always_xy=True).transform(*grid)
    col, row = ~src.transform * (x, y)
    assert col.min() >= 0 and row.min() >= 0 and col.max() < src.width and row.max() < src.height
    return src.read()[:, row.astype(int), col.astype(int)].transpose(1, 2, 0)


def structure(points, radius=960, step=8):
    """Sparse 3DEP overview. Infer regional peaks independently for each survey."""
    n = radius * 2 // step + 1
    g = points[points[:, 3] == 2, :3]
    ix = np.rint((g[:, :2] + radius) / step).astype(int)
    ok = ((ix >= 0) & (ix < n)).all(axis=1)
    k = ix[ok, 1] * n + ix[ok, 0]
    mass = np.bincount(k, minlength=n * n).reshape(n, n)
    z = np.bincount(k, weights=g[ok, 2], minlength=n * n).reshape(n, n) / np.maximum(1, mass)
    dist, ii = ndi.distance_transform_edt(mass == 0, return_indices=True)
    z = ndi.gaussian_filter(z[tuple(ii)], 0.55)
    # A 2 m maximum grid with a support check rejects single-point peaks.
    top = np.zeros((radius, radius), dtype="f4")
    for start in range(0, len(points), 500000):
        p = points[start : start + 500000]
        p = p[(p[:, 3] == 1) & (np.abs(p[:, :2]) < radius).all(axis=1)]
        ij = (p[:, :2] + radius).T
        h = p[:, 2] - ndi.map_coordinates(z, ij[::-1] / step, order=1)
        valid = (h >= 0) & (h < 65)
        np.maximum.at(top, tuple((ij[::-1, valid] / 2).astype(int)), h[valid])
    smooth = ndi.gaussian_filter(ndi.rank_filter(top, rank=-3, size=3), 0.85)
    row, col = np.where((smooth == ndi.maximum_filter(smooth, 5)) & (smooth >= 6))
    height = ndi.maximum_filter(top, 3)[row, col]
    x = col * 2 + 1 - radius
    y = row * 2 + 1 - radius
    coords = [(y + radius) / step, (x + radius) / step]
    good = (ndi.map_coordinates(dist, coords, order=1) <= 2) & (height >= 8)
    trees = np.stack((x, y, np.rint(height * 10)), axis=1)[good]
    print(
        "Terrain range",
        z.min(),
        z.max(),
        "max gap",
        dist.max() * step,
        "m, peaks",
        len(trees),
        flush=True,
    )
    return z, trees


def vegetation(heights, photo, cover, grid):
    """Map candidates at 1 m and aggregate onto the source grid in its own CRS."""
    red, _, _, nir, valid = photo.astype(float).transpose(2, 0, 1)
    shadow = (red + nir) < 85
    green = (nir - red) / np.maximum(nir + red, 1) > 0.25
    usable = (heights >= 0) & (valid > 0) & ~shadow
    candidate = usable & (((heights >= 50) & (heights <= 500)) | ((heights < 50) & green))
    # Keep the two types of evidence distinguishable.
    classes = np.select(
        [~usable, heights > 500, candidate & (heights >= 50), candidate], [0, 1, 2, 3], default=4
    )
    x, y = Transformer.from_crs(3857, cover.crs, always_xy=True).transform(*grid)
    c, r = ~cover.transform * (x, y)
    indices = r.astype(int) * cover.width + c.astype(int)
    src = cover.read(1).ravel()
    counts = np.bincount(indices[usable], minlength=src.size)
    sums = np.bincount(indices[candidate], minlength=src.size)
    cells = []
    for k in np.unique(indices):
        # Original EVC shrub cover values 210–279 encode percentages above 200.
        if not (210 <= src[k] <= 279 and counts[k] >= 450):
            continue
        cells.append([int(k), int(src[k] - 200), int(sums[k]), int(counts[k])])
    return {
        "mask": encode(classes),
        "grid": encode(indices, "<u2"),
        "cells": cells,
        "valid": int(usable.sum()),
        "candidates": int(candidate.sum()),
    }


def calibrate(aerial, target, check, display):
    """Match channel statistics, then test on a second scene in the same display space."""
    fit = target[:, :, 3] > 0
    a = aerial[:, :, :3].astype(float)
    ref = target[:, :, :3].astype(float)
    gain = ref[fit].std(0) / np.maximum(a[fit].std(0), 1)
    offset = ref[fit].mean(0) - gain * a[fit].mean(0)

    def apply(img):
        return np.rint(np.clip(img * gain + offset, 0, 255)).astype("u1")

    return apply(display), brightness_score(a, check), brightness_score(apply(a), check)


def brightness_score(img, check):
    errors = []
    # 36 non-overlapping 300 x 300 m patches at a 10 m sample interval.
    for y in range(6, 186, 30):
        for x in range(6, 186, 30):
            crop = np.s_[y : y + 30, x : x + 30]
            good = check[crop][:, :, 3] > 0
            if good.sum() < 720:
                continue
            rgb = check[crop][good, :3].mean()
            errors.append((img[crop][good].mean() - rgb) / rgb * 100)
    return [
        len(errors),
        round(float(np.mean(errors)), 2),
        round(float(np.median(np.abs(errors))), 2),
    ]
