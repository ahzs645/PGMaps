"""Evaluate vertical SAM masks on competing tree IDs from selective_inventory.

The input is one normalized plot and its CPU/SAM proposal cache. Only measured
points are projected. No reference IDs or survey coordinates enter the prompts.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree
from selective_inventory import _grids
from selective_sam import SamBoxes

# Each 1024 px image holds two orthogonal views for up to four candidates.
PANEL_WIDTH = 256
PANEL_HEIGHT = 512
BATCH = 4
METHODS = ("profile", "dual", "clicks", "fusion", "checked")


class SectionModel(SamBoxes):
    """Reuse the SAM 2.1 Tiny ONNX sessions, changing only the input rendering."""

    def encode_sheet(self, pixels):
        self.feed = self.encode_sheets(pixels[None])[0]

    def encode_sheets(self, pixels):
        """Return one independent decoder input per encoder batch element."""
        norm = (
            (pixels.astype("f") / 255 - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
        ).astype("f")
        em = self.encoder.run(
            None,
            {
                self.encoder.get_inputs()[0].name: np.ascontiguousarray(
                    norm.transpose(0, 3, 1, 2)
                )
            },
        )
        if any(len(v) != len(pixels) for v in em):
            raise ValueError("Encoder batch output does not match input length")
        return [
            {f"image_embeddings.{i}": v[j : j + 1] for i, v in enumerate(em)}
            for j in range(len(pixels))
        ]

    def decode(self, box, clicks):
        scores, masks, _ = self.decoder.run(
            None,
            dict(
                self.feed,
                input_points=np.asarray(clicks, dtype="f").reshape(1, 1, -1, 2),
                input_labels=np.array([1, 0][: len(clicks)], dtype=np.int64).reshape(
                    1, 1, -1
                ),
                input_boxes=np.asarray(box, dtype="f").reshape(1, 1, 4),
            ),
        )
        j = scores[0, 0].argmax()
        return masks[0, 0, j], float(scores[0, 0, j])


def _project(points, center, horizontal):
    dx = points[:, :2] - center
    return dx @ horizontal, dx @ np.array([-horizontal[1], horizontal[0]])


def _density(coords, depth, half):
    # Different smoothing radii retain isolated stem returns while showing
    # continuous shapes in the canopy. Depth contrast separates the slice edges.
    canvas = np.zeros((PANEL_HEIGHT, PANEL_WIDTH), dtype=np.float32)
    x, y = np.floor(coords).astype(int).T
    np.add.at(canvas, (y, x), 1)
    near = np.zeros_like(canvas)
    np.add.at(near, (y, x), np.exp(-2 * (depth / half) ** 2))

    def channel(a, sigma):
        img = np.log1p(ndimage.gaussian_filter(a, sigma) * sigma**2 * 5)
        nz = img[img > 0]
        return np.clip(
            img / max(float(np.percentile(nz, 98)) if len(nz) else 0.0, 0.25), 0, 1
        )

    rgb = np.stack(
        [channel(canvas, 1.1), channel(near, 1.8), channel(canvas, 2.6)], axis=2
    )
    return (rgb * 255).astype(np.uint8)


def _view(points, is_proposal, center, axis, ceiling, origin, owner):
    """Return a true finite-depth vertical profile, its prompts and inverse map."""
    u, d = _project(points, center, axis)
    h = points[:, 2]
    target = is_proposal & (h >= 2)
    half = np.clip(np.quantile(np.abs(d[target]), 0.97) + 0.3, 1.35, 3.0)
    # A local view includes the competing crown and the column below it.
    top = max(10.0, ceiling + 1.5, float(np.percentile(h, 99.8)) + 1.0)
    scale = min((PANEL_HEIGHT - 30) / top, (PANEL_WIDTH - 24) / 10.0)
    px = PANEL_WIDTH * 0.5 + u * scale
    py = PANEL_HEIGHT - 13 - h * scale
    used = (
        (np.abs(d) <= half)
        & (px >= 7)
        & (px < PANEL_WIDTH - 7)
        & (py >= 7)
        & (py < PANEL_HEIGHT - 7)
        & (h >= 0)
    )
    xy = np.c_[px, py]
    rendered = _density(xy[used], d[used], half)
    t = target & used
    if not t.any():
        return None
    low, high = np.quantile(xy[t], [0.01, 0.99], axis=0)
    low = np.maximum(low - 4, 6)
    high = np.minimum(high + 4, [PANEL_WIDTH - 6, PANEL_HEIGHT - 6])
    box = np.r_[low + origin, high + origin]
    focused = np.flatnonzero(t)
    med = np.median(xy[focused], axis=0)
    mid = focused[np.argmin(np.linalg.norm(xy[focused] - med, axis=1))]
    clicks = [xy[mid] + origin]
    # Only use a negative when it is a visible point well away from the
    # positive click. A perpendicular view may hide the neighbour.
    neg = np.flatnonzero(used & owner & ~target & (h >= 2))
    if len(neg):
        neg_center = np.median(xy[neg], axis=0)
        no = neg[np.argmin(np.linalg.norm(xy[neg] - neg_center, axis=1))]
        if np.linalg.norm(xy[no] - xy[mid]) > 18:
            clicks.append(xy[no] + origin)
    return {
        "pixels": rendered,
        "box": box,
        "clicks": np.asarray(clicks),
        "coords": xy + origin,
        "visible": used,
        "half": float(half),
        "scale": float(scale),
        "origin": origin,
    }


def _unproject(mask, view):
    v = view["visible"]
    val = np.full(len(v), -100.0, dtype="f")
    val[v] = ndimage.map_coordinates(
        mask, (view["coords"][v, ::-1] * 0.25 - 0.5).T, order=1
    )
    return val


def _agreement(pred, proposal):
    union = np.count_nonzero(pred | proposal)
    return float(np.count_nonzero(pred & proposal) / max(union, 1))


def _candidate(record, xyz, tree, stable, cpu, peaks, seeds):
    if "peak_index" in record:
        p = record["peak_index"]
        if not 0 <= p < len(xyz) or cpu[p] != record["id"]:
            raise ValueError("Hidden peak does not belong to its proposal")
    else:
        p = peaks[record["fine_id"] - 1]
    center = xyz[p, :2]
    other = xyz[seeds[record["original"] - 1], :2]
    delta = other - center
    if np.linalg.norm(delta) < 1e-6:
        raise ValueError("Coincident competing peaks")
    axis = delta / np.linalg.norm(delta)
    ids = np.asarray(tree.query_ball_point(center, 9.0), int)
    proposal = cpu[ids] == record["id"]
    if not proposal.any():
        raise ValueError("Proposal IDs do not match source cloud")
    return {
        "ids": ids,
        "points": xyz[ids],
        "center": center,
        "axis": axis,
        "proposal": proposal,
        "owner": stable[ids] == record["original"],
        "record": record,
    }


def segment_sections(
    xyz,
    side,
    cache,
    model,
    inspect=None,
    *,
    dual_only=False,
    clicks_only=False,
    pack_size=BATCH,
    tensor_batch=1,
    _index=None,
):
    """Back-project side masks onto measured returns and compare five policies.

    The one-view and two-view versions use boxes. Clicks use the same two
    views plus automatic foreground/background prompts. Fusion uses a vote
    of both clicked masks and the previously accepted overhead mask.
    Either single-policy mode needs only CPU proposals and two decodes per candidate.
    """
    t0 = perf_counter()
    xyz = np.asarray(xyz, dtype=float)
    if (
        xyz.ndim != 2
        or xyz.shape[1] != 3
        or not 0 < side <= 256
        or not np.isfinite(xyz).all()
        or np.any((xyz[:, :2] < 0) | (xyz[:, :2] >= side))
    ):
        raise ValueError("Expected a local square of finite normalized points")
    stable = cache["stable"]
    cpu = cache["cpu_columns"]
    if tensor_batch not in (1, 2, 4) or (tensor_batch > 1 and pack_size != 1):
        raise ValueError("Use one candidate per sheet for independent tensor batches")
    if pack_size not in (1, 2, 4):
        raise ValueError("Expected 1, 2 or 4 candidates per sheet")
    if dual_only and clicks_only:
        raise ValueError("Choose only one section policy")
    single = dual_only or clicks_only
    if not single and "sam_columns" not in cache:
        raise ValueError("Full comparison requires --sam proposals or use --dual-only")
    plan = None if single else cache["sam_columns"]
    if any(a.shape != (len(xyz),) for a in [stable, cpu, plan] if a is not None):
        raise ValueError("Misaligned ID arrays")
    review = json.loads(str(cache["review"]))
    methods = (("clicks",) if clicks_only else ("dual",)) if single else METHODS
    labels = {name: stable.copy() for name in methods}
    report = []
    sheets = 0
    calls = 0
    encode = 0.0
    decode = 0.0
    if review:
        original, _, seeds, peaks, _ = (
            _index.grid(xyz, side) if _index is not None else _grids(xyz, side)
        )
        if not np.array_equal(original, stable):
            raise ValueError("Recomputed grid differs from proposal cache")
        spatial = _index.spatial if _index is not None else cKDTree(xyz[:, :2])
        fixed = np.zeros(len(xyz), bool)
        fixed[seeds] = True
        best = {m: np.zeros(len(xyz), dtype="f") for m in labels}
    step = pack_size * tensor_batch
    for offset in range(0, len(review), step):
        batch = []
        images = np.zeros((tensor_batch, 1024, 1024, 3), dtype=np.uint8)
        for pos, r in enumerate(review[offset : offset + step]):
            j = pos % pack_size
            sheet = images[len(batch) // pack_size]
            q = _candidate(r, xyz, spatial, stable, cpu, peaks, seeds)
            a = q["axis"]
            views = []
            for n, vec in enumerate((a, np.array([-a[1], a[0]]))):
                left = (j % 2 * 2 + n) * PANEL_WIDTH
                up = j // 2 * PANEL_HEIGHT
                v = _view(
                    q["points"],
                    q["proposal"],
                    q["center"],
                    vec,
                    r["height"],
                    np.array([left, up]),
                    q["owner"],
                )
                if v is None:
                    break
                sheet[up : up + PANEL_HEIGHT, left : left + PANEL_WIDTH] = v["pixels"]
                views.append(v)
            if len(views) == 2:
                batch.append((q, views))
            else:
                report.append({"id": r["id"], "skipped": True})
        if not batch:
            continue
        tick = perf_counter()
        if tensor_batch == 1:
            model.encode_sheet(images[0])
            sheets += 1
        else:
            feeds = model.encode_sheets(images[: len(batch)])
            sheets += len(batch)
        encode += perf_counter() - tick
        for idx, (q, views) in enumerate(batch):
            if tensor_batch > 1:
                model.feed = feeds[idx]
            ids = q["ids"]
            r = q["record"]
            target = q["proposal"]
            vals = []
            quality = []
            masks = []
            for v in views:
                both = []
                prompt_sets = ([], v["clicks"])
                if single:
                    prompt_sets = (v["clicks"],) if clicks_only else ([],)
                for prompts in prompt_sets:
                    tick = perf_counter()
                    mask, score = model.decode(v["box"], prompts)
                    decode += perf_counter() - tick
                    calls += 1
                    if mask.shape != (256, 256) or not np.isfinite(mask).all():
                        raise ValueError("Expected finite 256 by 256 mask logits")
                    quality.append(score)
                    both.append(_unproject(mask, v))
                    masks.append(mask)
                vals.append(both)
            p0, p1 = vals[0][0], vals[1][0]
            ok = (xyz[ids, 2] >= 2) & (xyz[ids, 2] <= r["height"] + 0.5) & (~fixed[ids])
            valid = ok & views[0]["visible"] & views[1]["visible"]
            dual = (p0 > 0) & (p1 > 0) & valid
            if single:
                policies = (dual,)
            else:
                c0, c1 = vals[0][1], vals[1][1]
                # A single section cannot distinguish separate points on the same ray.
                # Confine it to the proposal footprint plus a one-cell margin.
                lo = xyz[ids[target], :2].min(axis=0) - 0.5
                hi = xyz[ids[target], :2].max(axis=0) + 0.5
                within = np.all((xyz[ids, :2] >= lo) & (xyz[ids, :2] <= hi), axis=1)
                p = (p0 > 0) & ok & within
                clicked = (c0 > 0) & (c1 > 0) & valid
                overhead = plan[ids] == r["id"]
                fused = (clicked | ((c0 > 0) | (c1 > 0)) & overhead) & ok & within
                # A conservative combination requires a measured column or
                # independently consistent overhead and vertical predictions.
                check = (clicked & within) if r["column"] else fused & overhead
                policies = (p, dual, clicked, fused, check)
            row = {
                "id": r["id"],
                "skipped": False,
                "owner": r["original"],
                "height": r["height"],
                "column": bool(r["column"]),
                "plan_accepted": None if single else r["accepted"],
                "width_a": 2 * views[0]["half"],
                "width_b": 2 * views[1]["half"],
                "quality": quality,
            }
            for name, hits in zip(methods, policies, strict=True):
                iou = _agreement(hits, target)
                accept = bool(
                    iou >= 0.50
                    and hits.sum() >= 30
                    and np.max(xyz[ids[hits], 2], initial=0) >= 5
                )
                row[name] = {"iou": iou, "accepted": accept, "count": int(hits.sum())}
                if accept:
                    use = ids[hits & (best[name][ids] < iou)]
                    labels[name][use] = r["id"]
                    best[name][use] = iou
            if inspect is not None:
                inspect(q, views, masks, row)
            report.append(row)
    return (
        labels,
        report,
        {
            "sheets": sheets,
            "decodes": calls,
            "flagged": len(review),
            "encode_s": encode,
            "decode_s": decode,
            "total_s": perf_counter() - t0,
        },
    )


def screen_splits(xyz, stable, labels, records):
    """Keep proposals with column evidence or a lower half visible in height.

    This experimental check also works on CPU-only candidate IDs. An ID that
    does not pass returns to each point's original owner. Existing grid IDs
    stay intact. The height test uses robust percentiles of the final points.
    """
    if stable.shape != labels.shape or stable.shape != (len(xyz),):
        raise ValueError("Misaligned ID arrays")
    out = labels.copy()
    changed = np.flatnonzero(labels != stable)
    if not len(changed):
        return out
    flags = {r["id"]: bool(r["column"]) for r in records if not r.get("skipped")}
    order = changed[np.argsort(labels[changed], kind="stable")]
    ids, starts = np.unique(labels[order], return_index=True)
    for key, idx in zip(ids, np.split(order, starts[1:]), strict=True):
        if key not in flags:
            raise ValueError("Unknown candidate ID")
        low, high = np.percentile(xyz[idx, 2], [5, 95])
        if not flags[key] and low > 0.5 * high:
            out[idx] = stable[idx]
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="NPZ with local xyz and L")
    parser.add_argument(
        "proposals",
        type=Path,
        help="Output of selective_inventory.py (use --sam unless --dual-only)",
    )
    parser.add_argument("output", type=Path)
    parser.add_argument("--sam", type=Path, required=True)
    parser.add_argument(
        "--dual-only",
        action="store_true",
        help="Run two box prompts per candidate from CPU proposals, skipping overhead SAM and clicks",
    )
    args = parser.parse_args()
    with np.load(args.input) as z, np.load(args.proposals) as cache:
        labels, review, metrics = segment_sections(
            z["xyz"],
            float(z["L"]),
            cache,
            SectionModel(args.sam),
            dual_only=args.dual_only,
        )
        labels["screened"] = screen_splits(
            z["xyz"], cache["stable"], labels["dual"], review
        )
    with args.output.open("xb") as stream:
        np.savez_compressed(
            stream, **labels, review=json.dumps(review), metrics=json.dumps(metrics)
        )
    print(json.dumps(metrics))


if __name__ == "__main__":
    main()
