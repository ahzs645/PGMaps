"""CPU tree inventory with opt-in, point-aligned two-view SAM review.

The primary IDs are always the original stable grid result. Additional
proposals can only appear in the review layer. No training labels are read.
"""

import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

from selective_inventory import _PlotIndex, inventory


def stem_evidence(points, anchor, peak, neighbour):
    """Measure lower-stem persistence, fitted lean and high lateral connections.

    All positions and heights are metres. Use one centre per occupied height
    band so a single dense branch cannot dominate the stem line.
    """
    xy = points[:, :2] - anchor
    h = points[:, 2]
    bands = max(3, min(12, int(peak) - 2))
    near = (np.sum(xy**2, axis=1) <= 0.48**2) & (h >= 1) & (h < bands + 1)
    heights = h[near].astype(int) - 1
    n = np.bincount(heights, minlength=bands)
    used = n > 0
    # Measure the longest uninterrupted run of supported one-metre bands.
    gaps = np.flatnonzero(~np.r_[False, used, False])
    run = int(np.diff(gaps).max() - 1)
    centers = (
        np.array(
            [np.bincount(heights, weights=c, minlength=bands) for c in xy[near].T]
        ).T[used]
        / n[used, None]
    )
    z = np.flatnonzero(used).astype(float)
    lean = scatter = None
    if len(z) >= 3:
        z -= z.mean()
        centered = centers - centers.mean(axis=0)
        slope = z @ centered / (z @ z)
        lean = float(np.linalg.norm(slope))
        scatter = float(
            np.sqrt(np.mean(np.sum((centered - z[:, None] * slope) ** 2, axis=1)))
        )
    radial = np.sum(xy**2, axis=1)
    outer = np.sum((radial > 0.48**2) & (radial <= 1.0) & (h >= 1) & (h < bands + 1))
    contrast = float(n.sum() * (1 - 0.48**2) / (0.48**2 * max(1, outer)))
    # Count occupied half-metre steps on the direct route to the rival
    # in each upper 1 m band. Crowns in contact can also form a bridge.
    delta = neighbour - anchor
    distance = np.linalg.norm(delta)
    bridge = 0.0
    if distance > 1:
        along = xy @ (delta / distance)
        cross = np.abs(xy @ (np.array([-delta[1], delta[0]]) / distance))
        keep = (
            (along > 0)
            & (along < distance)
            & (cross < 0.32)
            & (h > peak * 0.45)
            & (h <= peak + 0.5)
        )
        steps = int(np.ceil(distance / 0.5))
        a = np.zeros((int(peak) + 2, steps), bool)
        a[
            h[keep].astype(int),
            np.minimum((along[keep] * steps / distance).astype(int), steps - 1),
        ] = True
        bridge = float(a.mean(axis=1).max())
    supported = bool(
        run >= 4
        and used.mean() >= 0.65
        and used[:2].any()
        and lean is not None
        and lean <= 0.14
        and scatter <= 0.22
        and contrast >= 1.5
    )
    return {
        "occupied": int(used.sum()),
        "bands": bands,
        "longest_run_m": run,
        "lean_m_per_m": lean,
        "residual_m": scatter,
        "contrast": contrast,
        "bridge": bridge,
        "supported": supported,
        "branch_warning": bool(bridge >= 0.8 and not supported),
    }


def vertical_centres(xyz, side):
    """Seek vertical concentrations under the canopy independent of the CHM."""
    # 25 cm horizontal cells, one-metre layers. Contrast tests use area ratios.
    dim = int(np.ceil(side * 4))
    pts = xyz[(xyz[:, 2] >= 1) & (xyz[:, 2] < 13)]
    if not len(pts):
        return np.empty((0, 2))
    ix = (pts[:, :2] * 4).astype(np.int32)
    c = np.bincount(
        ((pts[:, 2].astype(int) - 1) * dim + ix[:, 0]) * dim + ix[:, 1],
        minlength=12 * dim * dim,
    )
    c = c.reshape(12, dim, dim).astype("f")
    near = ndi.uniform_filter(c, (1, 3, 3), mode="constant") * 9
    outer = ndi.uniform_filter(c, (1, 9, 9), mode="constant") * 81 - near
    occ = near > 0.5
    contrast = (near * 8 >= 1.7 * np.maximum(1, outer)) & occ
    # Require support from low layers but allow gaps due to occlusion.
    score = contrast.sum(0) + 0.25 * occ.sum(0) + 0.18 * np.minimum(near, 4).sum(0)
    ok = (occ[:2].any(0)) & (occ[:8].sum(0) >= 4) & (contrast.sum(0) >= 3)
    peaks = ok & (score == ndi.maximum_filter(np.where(ok, score, 0), 5))
    i, j = np.nonzero(peaks)
    order = np.argsort(-score[i, j], kind="stable")
    return (np.column_stack([i, j])[order] + 0.5) / 4


def hidden_patch(xyz, indices, center, stable, seeds, protected):
    """Find the top of a lower layer before a gap, or a subordinate apex."""
    pts = xyz[indices]
    d2 = ((pts[:, :2] - center) ** 2).sum(axis=1)
    z = pts[:, 2]
    near = (d2 <= 0.48**2) & (z >= 1)
    if not near.any():
        return None
    # Stop at the first empty gap of two metres after the base.
    layers = np.unique(np.floor(z[near]).astype(int))
    gap = np.flatnonzero(np.diff(layers) >= 3)
    top = layers[gap[0]] + 1 if len(gap) else layers[-1] + 1
    if top <= 5:
        return None
    low = (
        (d2 <= 0.6**2)
        & (z >= 2)
        & (z < top)
        & (stable[indices] > 0)
        & ~protected[indices]
    )
    if not low.any():
        return None
    owner = int(np.bincount(stable[indices[low]]).argmax())
    parent = xyz[seeds[owner - 1]]
    peak = indices[np.flatnonzero(low)[np.argmax(z[low])]]
    height = float(xyz[peak, 2])
    if height < 5 or height > parent[2] - 1.5:
        return None
    dist = float(np.linalg.norm(parent[:2] - center))
    if dist < 1.15:
        return None
    evidence = stem_evidence(pts, center, height, parent[:2])
    if not evidence["supported"]:
        return None
    radius = min(1.65, max(0.8, 0.12 * height), dist * 0.65)
    region = indices[
        (d2 <= radius**2) & (z >= 2) & (z <= height + 0.25) & ~protected[indices]
    ]
    if len(region) < 30:
        return None
    return region, {
        "original": owner,
        "peak_index": int(peak),
        "x": float(center[0]),
        "y": float(center[1]),
        "height": height,
        "drop": float(parent[2] - height),
        "offset": dist,
        "overlap": False,
        "lower": True,
        "column": None,
        "source": "lower_layer",
        "evidence": evidence,
    }


def candidates(xyz, side, cache, records, budget, index, *, eligible=None):
    """Retain the full alert list separately from the bounded model queue."""
    stable = cache["stable"]
    _, _, seeds, _, _ = index.grid(xyz, side)
    if not len(seeds):
        return [], stable.copy()
    tree = index.spatial
    protected = np.zeros(len(xyz), bool)
    protected[seeds] = True
    regions = cache["cpu_columns"].copy()
    alerts = []
    centres = []
    for record in records:
        r = record.copy()
        anchor = np.array([r["x"], r["y"]])
        if r["column"]:
            anchor = np.array([r["column"]["x"], r["column"]["y"]])
        centres.append(anchor)
        other = xyz[seeds[r["original"] - 1], :2]
        local = np.asarray(
            tree.query_ball_point(
                anchor, max(1.2, np.linalg.norm(other - anchor) + 0.3)
            )
        )
        r["evidence"] = stem_evidence(xyz[local], anchor, r["height"], other)
        r["source"] = "grid"
        alerts.append(r)
    next_id = max([len(seeds)] + [r["id"] for r in records]) + 1
    anchors = cKDTree(xyz[seeds, :2])
    locations = vertical_centres(xyz, side)
    for center in locations[anchors.query(locations)[0] >= 1.15]:
        if (
            centres
            and np.min(np.sum((np.asarray(centres) - center) ** 2, axis=1)) < 1.0
        ):
            continue
        local = np.asarray(tree.query_ball_point(center, 6.0), int)
        patch = hidden_patch(xyz, local, center, stable, seeds, protected)
        if patch is None:
            continue
        ix, r = patch
        # Preserve all original candidate regions. New proposals must own
        # their actual return at the top even after resolving collisions.
        ix = ix[regions[ix] == stable[ix]]
        if len(ix) < 30 or r["peak_index"] not in ix:
            continue
        centres.append(center)
        r.update(id=next_id, points=len(ix))
        regions[ix] = next_id
        alerts.append(r)
        next_id += 1

    def priority(r):
        e = r["evidence"]
        return (
            e["supported"],
            bool(r["column"]),
            r["overlap"],
            not e["branch_warning"],
            r["drop"],
            -r["id"],
        )

    if eligible is not None:
        # Context points can support a split but only the core containing the
        # competing peak should spend a review slot on that candidate.
        if eligible.shape != (len(xyz),) or eligible.dtype != np.bool_:
            raise ValueError("Expected one ownership flag per point")
        peaks = index.grid(xyz, side)[3]
        alerts = [
            r
            for r in alerts
            if eligible[
                r["peak_index"] if "peak_index" in r else peaks[r["fine_id"] - 1]
            ]
        ]
    picks = sorted(alerts, key=priority, reverse=True)[:budget]
    for r in alerts:
        r["selected"] = False
    for r in picks:
        r["selected"] = True
    return alerts, regions


def review_inventory(
    xyz, side, model=None, *, budget=4, inspect=None, pack_size=4, tensor_batch=1
):
    """Return primary CPU IDs and separate SAM suggestions, never overwrite."""
    if not isinstance(budget, int) or budget < 0:
        raise ValueError("Expected non-negative candidate budget")
    xyz = np.asarray(xyz, float)
    index = _PlotIndex(xyz, side)
    cpu, records, meta = inventory(xyz, side, _index=index)
    stable = cpu["stable"]
    start = perf_counter()
    alerts, regions = candidates(xyz, side, cpu, records, budget, index)
    selected = [r for r in alerts if r["selected"]]
    queue_ids = [r["id"] for r in selected]
    cpu_review = np.where(np.isin(regions, queue_ids), regions, stable)
    labels = {"primary": stable, "proposals": regions, "cpu_review": cpu_review}
    meta = {k: meta[k] for k in ("seeds", "grid_s", "cpu_s", "possible_prompts")}
    meta.update(
        grid_flags=len(records),
        pack_size=pack_size,
        tensor_batch=tensor_batch,
        flags=len(alerts),
        selected=len(selected),
        review_s=perf_counter() - start,
    )
    decisions = []
    if model is not None:
        from section_sam import segment_sections

        cache = {
            "stable": stable,
            "cpu_columns": regions,
            "review": json.dumps(selected),
        }
        result, decisions, timing = segment_sections(
            xyz,
            side,
            cache,
            model,
            inspect,
            clicks_only=True,
            _index=index,
            pack_size=pack_size,
            tensor_batch=tensor_batch,
        )
        labels["suggested"] = result["clicks"]
        meta["sam"] = timing
    return labels, alerts, decisions, meta


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument(
        "--sam", type=Path, help="Optional local SAM 2.1 Tiny ONNX directory"
    )
    parser.add_argument(
        "--budget",
        type=int,
        default=4,
        help="Maximum proposed splits sent to SAM per plot",
    )
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cpu")
    parser.add_argument(
        "--pack-size",
        type=int,
        choices=[1, 2, 4],
        default=4,
        help="Candidate pairs rendered into one SAM image. Changing packing may change masks.",
    )
    parser.add_argument(
        "--tensor-batch",
        type=int,
        choices=[1, 2, 4],
        default=1,
        help="Independent images in one encoder call. Requires --pack-size 1.",
    )
    args = parser.parse_args()
    if args.tensor_batch > 1 and args.pack_size != 1:
        parser.error("--tensor-batch > 1 requires --pack-size 1")
    model = None
    if args.sam:
        from section_sam import SectionModel

        model = SectionModel(args.sam, device=args.device)
    elif args.device != "cpu":
        parser.error("--device cuda requires --sam")
    with np.load(args.input) as src:
        labels, alerts, decisions, meta = review_inventory(
            src["xyz"],
            float(src["L"]),
            model,
            budget=args.budget,
            pack_size=args.pack_size,
            tensor_batch=args.tensor_batch,
        )
    with args.output.open("xb") as stream:
        np.savez_compressed(
            stream,
            **labels,
            alerts=json.dumps(alerts),
            decisions=json.dumps(decisions),
            metrics=json.dumps(meta),
        )
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
