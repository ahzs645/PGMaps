"""Experimental compact watershed for dense, height-normalized drone LiDAR.

Input LAS/LAZ Z MUST already be height above ground in metres. This command
does not derive a DTM or read classification or point labels. Process one
bounded survey crop at a time. The 20 m reporting cores use a 4 m halo.
"""

import argparse
import hashlib
import json
from pathlib import Path

import laspy
import numpy as np
from pyproj import Transformer
from scipy import ndimage as ndi
from skimage.segmentation import watershed

from crown_review import add_review_option, validate_review
from tree_registration import (
    add_registration_options,
    registration_args,
    write_registration,
)


def detect_tile(xyz):
    """Label points of a 28 m tile in local coordinates. Zero is unassigned."""
    xyz = np.asarray(xyz, dtype=np.float32)
    if xyz.ndim != 2 or xyz.shape[1] != 3 or not np.isfinite(xyz).all():
        raise ValueError("Expected finite local XYZ metres")
    if np.any(xyz[:, :2] < 0) or np.any(xyz[:, :2] >= 28):
        raise ValueError("Use a 28 m tile with local coordinates in [0, 28)")
    labels = np.zeros(len(xyz), np.int32)
    ok = xyz[:, 2] >= 2
    a = xyz[ok]
    if not len(a):
        return labels
    cell = 0.15
    n = int(np.ceil(28 / cell)) + 1
    ij = np.floor(a[:, :2] / cell).astype(int)
    ind = ij[:, 0] * n + ij[:, 1]
    counts = np.bincount(ind, minlength=n * n).reshape(n, n)
    peak = np.zeros((n, n), np.float32)
    np.maximum.at(peak.ravel(), ind, a[:, 2])
    surface = ndi.maximum_filter(peak, 3) * 0.45 + peak * 0.55
    vox = np.zeros((n * n, 100), bool)
    vox[ind, np.minimum(99, (a[:, 2] * 2).astype(int))] = True
    column = vox.sum(1).reshape(n, n).astype(np.float32)
    height = ndi.gaussian_filter(surface, 0.24 / cell)
    density = ndi.gaussian_filter(np.log1p(counts), 0.24 / cell)
    score = density**0.55 * height**0.45
    candidates = np.argwhere(
        (score == ndi.maximum_filter(score, size=7)) & (surface >= 4.95) & (score > 0)
    )
    if not len(candidates):
        return labels
    candidates = candidates[np.argsort(-score[tuple(candidates.T)])]
    xy = (candidates + 0.5) * cell
    keep = np.ones(len(candidates), bool)
    for i in range(len(candidates)):
        if keep[i]:
            keep[i + 1 :] &= ((xy[i + 1 :] - xy[i]) ** 2).sum(1) > 0.6**2
    markers = np.zeros((n, n), np.int32)
    markers[tuple(candidates[keep].T)] = np.arange(1, keep.sum() + 1)
    terrain = -height - 0.45 * ndi.gaussian_filter(column, 0.24 / cell)
    raster = watershed(
        terrain, markers, mask=ndi.maximum_filter(counts, 3) > 0, compactness=0.17
    )
    ids = raster.ravel()[ind]
    count = np.bincount(ids)
    h = np.zeros(len(count))
    np.maximum.at(h, ids, a[:, 2])
    accepted = (count >= 30) & (h >= 5)
    accepted[0] = False
    labels[ok] = (np.cumsum(accepted) * accepted)[ids]
    return labels


def apices(xyz, labels):
    """Mean horizontal position of returns within 50 cm of the crown peak."""
    h = np.zeros(int(labels.max(initial=0)) + 1)
    np.maximum.at(h, labels, xyz[:, 2])
    use = (labels > 0) & (xyz[:, 2] >= h[labels] - 0.5)
    count = np.bincount(labels[use], minlength=len(h))[1:]
    return np.column_stack(
        [
            *[
                np.bincount(labels[use], weights=xyz[use, i], minlength=len(h))[1:]
                / count
                for i in (0, 1)
            ],
            h[1:],
        ]
    )


def detect_cores(xyz):
    """Report each peak only in its owning half-open core. IDs are run-local."""
    xyz = np.asarray(xyz, dtype=float)
    if xyz.ndim != 2 or xyz.shape[1] != 3 or not np.isfinite(xyz).all():
        raise ValueError("Expected finite metric XYZ")
    if not len(xyz):
        return
    origin = np.floor(xyz[:, :2].min(0) / 20) * 20
    indices = np.floor((xyz[:, :2] - origin) / 20).astype(int)
    # Only neighbouring buckets may contribute to a core.
    keys, inv = np.unique(indices, axis=0, return_inverse=True)
    order = np.argsort(inv)
    buckets = {
        tuple(k): rows
        for k, rows in zip(keys, np.split(order, np.cumsum(np.bincount(inv))[:-1]))
    }
    for i, j in keys:
        rows = np.concatenate(
            [
                buckets[x, y]
                for x in range(i - 1, i + 2)
                for y in range(j - 1, j + 2)
                if (x, y) in buckets
            ]
        )
        base = origin + np.array([i, j]) * 20 - 4
        local = xyz[rows].copy()
        local[:, :2] -= base
        local = local.astype(np.float32)
        local = local[((local[:, :2] >= 0) & (local[:, :2] < 28)).all(1)]
        labels = detect_tile(local)
        for tag, (x, y, h) in enumerate(apices(local, labels), 1):
            if 4 <= x < 24 and 4 <= y < 24:
                yield f"{i}-{j}-{tag}", float(x + base[0]), float(y + base[1]), float(h)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument(
        "--normalized",
        required=True,
        action="store_true",
        help="Confirm metre heights above ground",
    )
    add_review_option(parser)
    add_registration_options(parser)
    args = registration_args(parser)
    validate_review(parser, args)
    if args.output.resolve() in [
        p.resolve() for p in (args.source, args.tree_controls) if p
    ]:
        parser.error("Use distinct input and output paths")
    with args.source.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    cloud = laspy.read(args.source)
    crs = cloud.header.parse_crs()
    if (
        not crs
        or not crs.is_projected
        or not crs.to_epsg()
        or any(ax.unit_conversion_factor != 1 for ax in crs.axis_info[:2])
    ):
        parser.error("Use a projected metre CRS with EPSG metadata")
    tr = Transformer.from_crs(crs, 4326, always_xy=True)
    features = []
    for tag, e, n, h in detect_cores(cloud.xyz):
        features.append(
            {
                "type": "Feature",
                "properties": {"id": tag, "method": "drone-compact", "height_m": h},
                "geometry": {
                    "type": "Point",
                    "coordinates": tr.transform(e, n, errcheck=True),
                },
            }
        )
    write_registration(
        features, digest, crs.to_epsg(), args.registration_out, args.tree_controls
    )
    if args.crown_review_out:
        from crown_review import from_las

        from_las(args.source, crs.to_epsg(), digest, args.crown_review_out)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "source_sha256": digest,
                "features": features,
            },
            allow_nan=False,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
