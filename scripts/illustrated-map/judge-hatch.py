#!/usr/bin/env python3
"""Judge a rendered hatch against page 8's own, by what the drawing does and by a blind test.

`measure-hatch.py` reads single averages (coverage, spacing, stroke length), and a hatch can match
them all and still look like brickwork. Page 8's hatch is built from its white lines: long rolling
lines that swell apart, pinch together and stop, with strokes that run exactly from one to the next.
This reads those lines out of a picture and says how they behave, then asks whether anyone could tell:

  profile   what the drawing does, each as a figure with page 8's own beside it, and the spread
            between separate parts of page 8, so a difference can be told from the drawing's variety
  told      a blind test. A classifier learns page 8 from the candidate on some parts of both and is
            scored on others: 0.5 is a coin toss (it cannot tell them apart), 1 is told every time.
            `page 8 against itself` is the same test between two parts of the drawing: the floor.

Requires numpy, scipy, Pillow, scikit-image and scikit-learn. A candidate is a picture of hatching
alone, one image pixel to one of page 8's (1536 across), at least 400 x 300.

  python scripts/illustrated-map/judge-hatch.py candidate.png [more.png ...] [--json out.json]
"""
from __future__ import annotations

import argparse
import io
import json
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.signal import oaconvolve
from skimage.morphology import remove_small_objects, skeletonize

REFERENCE = Path(__file__).resolve().parents[2] / "public/illustrated-map/page8-reference.jpg"
warnings.filterwarnings("ignore", category=FutureWarning)
ANGLES = np.radians(np.arange(-60, 61, 7.5))
PATCH = 48


def ink_of(rgb: np.ndarray, mask: np.ndarray | None = None) -> np.ndarray:
    """Ink from 0 (paper) to 1, whatever green it is drawn in: blue is what tells it from white."""
    blue = rgb[..., 2]
    inside = blue[mask] if mask is not None else blue.ravel()
    paper, full = np.percentile(inside, 98), np.percentile(inside, 4)
    return np.clip((paper - blue) / max(paper - full, 1), 0, 1.2)


def reference() -> tuple[np.ndarray, np.ndarray]:
    """Page 8's ink and where there is only hatching: no symbol, water, label or bare paper."""
    rgb = np.asarray(Image.open(REFERENCE).convert("RGB")).astype(float)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    hatch = (b < 190) & (g > 130) & (r > 110) & (g - b > 40)
    other = (g < 110) | ((abs(r - g) < 12) & (abs(g - b) < 14) & (r < 236))
    other = remove_small_objects(other, max_size=12)
    mask = (ndimage.uniform_filter(hatch.astype(float), 31) > 0.38) & (ndimage.maximum_filter(other, 9) == 0)
    mask = remove_small_objects(ndimage.binary_opening(mask, iterations=6), max_size=5000)
    return ink_of(rgb, mask), mask


def candidate(path: str) -> tuple[np.ndarray, np.ndarray]:
    """A candidate's ink, through the same JPEG page 8 has been through, and where it is hatched.

    A lake or other open paper is no part of the hatch, so a screenshot of the map can be judged too.
    """
    buffer = io.BytesIO()
    Image.open(path).convert("RGB").save(buffer, "JPEG", quality=88)
    rgb = np.asarray(Image.open(buffer)).astype(float)
    ink = ink_of(rgb)
    open_paper = ndimage.maximum_filter(ink, 9) < 0.2
    mask = ndimage.maximum_filter(open_paper, 25) == 0
    mask[:8] = mask[-8:] = mask[:, :8] = mask[:, -8:] = False
    return ink, mask


class Hatch:
    """A picture of hatching, with its lines and leans worked out once."""

    def __init__(self, ink: np.ndarray, mask: np.ndarray):
        self.ink, self.mask = ink, mask
        self.lines, self.slope = white_lines(ink)
        self.lean, self.sure = stroke_lean(ink)

    def part(self, low: int, high: int) -> "Hatch":
        """The same picture, looked at only between two columns."""
        part = Hatch.__new__(Hatch)
        part.__dict__.update(self.__dict__)
        part.mask = self.mask.copy()
        part.mask[:, :low] = part.mask[:, high:] = False
        return part


def bar(angle: float) -> np.ndarray:
    """A 13-pixel line through a kernel's middle, spread over the pixels it crosses."""
    kernel = np.zeros((15, 15))
    for step in np.arange(-6, 6.5, 0.5):
        y, x = 7 + step * np.sin(angle), 7 + step * np.cos(angle)
        for j in (int(y), int(y) + 1):
            for i in (int(x), int(x) + 1):
                if j < 15 and i < 15:
                    kernel[j, i] += (1 - abs(y - j)) * (1 - abs(x - i))
    return kernel / kernel.sum()


def white_lines(ink: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The white lines between rows, thinned to one pixel, and the slope of each point (radians)."""
    smooth = ndimage.gaussian_filter(ink, 0.6)
    along = np.stack([oaconvolve(np.pad(smooth, 7, "edge"), bar(a)[::-1, ::-1], "valid") for a in ANGLES])
    best, slope = along.min(0), ANGLES[along.argmin(0)]
    line = remove_small_objects(best < 0.62 * ndimage.uniform_filter(ink, 41), max_size=14)
    return remove_small_objects(skeletonize(line), max_size=7, connectivity=2), slope


def stroke_lean(ink: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Lean of the strokes from upright (radians, tops to the right positive) and how sure it is."""
    gy, gx = ndimage.gaussian_filter(ink, 0.7, order=(1, 0)), ndimage.gaussian_filter(ink, 0.7, order=(0, 1))
    xx, yy, xy = (ndimage.gaussian_filter(v, 2.5) for v in (gx * gx, gy * gy, gx * gy))
    lean = 0.5 * np.arctan2(2 * xy, xx - yy)
    return lean, np.hypot(xx - yy, 2 * xy) / (xx + yy + 1e-9)


def profile(hatch: Hatch) -> dict[str, float]:
    ink, mask, slope, lean, sure = hatch.ink, hatch.mask, hatch.slope, hatch.lean, hatch.sure
    lines = hatch.lines & mask
    area = mask.sum() / 10_000
    labels, count = ndimage.label(lines, np.ones((3, 3)))
    lengths = np.bincount(labels.ravel())[1:]
    neighbours = ndimage.convolve(lines.astype(int), np.ones((3, 3), int)) - 1
    inner = ndimage.binary_erosion(mask, iterations=5)
    # Row heights: from one white line down to the next, in every column.
    heights = []
    for x in range(ink.shape[1]):
        at = np.flatnonzero(lines[:, x])
        at = at[np.insert(np.diff(at) > 2, 0, True)] if len(at) else at
        for top, bottom in zip(at[:-1], at[1:]):
            if bottom - top < 45 and mask[top:bottom, x].all():
                heights.append(bottom - top)
    heights = np.array(heights or [0])
    good = mask & (sure > 0.45)
    line_slope = slope[lines]
    # Do strokes lean with the lines beside them? 1 stands them square to a line, 0 leaves them upright.
    # Read in the middle of the rows, where a stroke's direction is its own and not its end's.
    weight = ndimage.gaussian_filter(lines.astype(float), 5)
    beside = ndimage.gaussian_filter(lines * slope, 5) / np.maximum(weight, 1e-6)
    middle = good & (ndimage.distance_transform_edt(~lines) >= 3) & (weight > 0.01)
    s, l = beside[middle], lean[middle] - lean[middle].mean()
    square = float(((s - s.mean()) * l).sum() / max(((s - s.mean()) ** 2).sum(), 1e-9))
    # Contrast across a line: the ink a pixel off either side against the ink on it.
    crisp = ndimage.uniform_filter1d(ink, 9, axis=1)
    on = crisp[lines]
    off = 0.5 * (np.roll(crisp, 3, 0) + np.roll(crisp, -3, 0))[lines]
    turn = np.abs(ndimage.gaussian_filter(np.sin(2 * lean), 1, order=(0, 1)))[good]
    spectrum = np.zeros(33)
    for y in range(0, ink.shape[0], 2):
        for x in range(0, ink.shape[1] - 64, 32):
            if mask[y, x : x + 64].all():
                v = ink[y, x : x + 64]
                power = np.abs(np.fft.rfft((v - v.mean()) * np.hanning(64))) ** 2
                spectrum += power / max(power.sum(), 1e-9)
    frequency = np.arange(33) / 64
    band = (frequency > 0.18) & (frequency < 0.5)
    centre = (spectrum * frequency)[band].sum() / spectrum[band].sum()
    return {
        "ink": float(ink[mask].mean()),
        "stroke spacing": float(1 / centre),
        "spacing spread": float(np.sqrt((spectrum * (frequency - centre) ** 2)[band].sum() / spectrum[band].sum()) / centre),
        "row height p10": float(np.percentile(heights, 10)),
        "row height p50": float(np.percentile(heights, 50)),
        "row height p90": float(np.percentile(heights, 90)),
        "line length, mean by pixel": float((lengths**2).sum() / max(lengths.sum(), 1)),
        "line per area": float(lines.sum() / area),
        "line ends per area": float((lines & (neighbours == 1) & inner).sum() / area),
        "line slope p50": float(np.degrees(np.percentile(np.abs(line_slope), 50))),
        "line slope p90": float(np.degrees(np.percentile(np.abs(line_slope), 90))),
        "line whiteness": float(on.mean() / max(off.mean(), 1e-9)),
        "stroke lean, mean": float(np.degrees(lean[good].mean())),
        "stroke lean p50": float(np.degrees(np.percentile(np.abs(lean[good]), 50))),
        "stroke lean p90": float(np.degrees(np.percentile(np.abs(lean[good]), 90))),
        "strokes square to lines": square,
        "lean change along a row": float(turn.mean() * 100),
    }


def patches(hatch: Hatch, step: int = 24) -> tuple[np.ndarray, np.ndarray]:
    """What a square of hatching looks like, as numbers: strokes at several sizes and directions."""
    ink, mask, lines, slope = hatch.ink, hatch.mask, hatch.lines, hatch.slope
    level = np.zeros(ink.shape)
    # Tone by rank, so softness, contrast and the shade of green give nothing away: only the drawing.
    soft = ndimage.gaussian_filter(ink, 0.8)
    level[...] = np.searchsorted(np.sort(soft[mask]), soft) / mask.sum()
    planes = []
    for sigma in (0.5, 1.4, 2.8, 5.6):
        blurred = ndimage.gaussian_filter(level, sigma)
        gy, gx = np.gradient(blurred)
        size, way = np.hypot(gx, gy), np.mod(np.arctan2(gy, gx), np.pi)
        planes += [blurred, blurred**2, size]
        planes += [size * np.maximum(0, np.cos(way - k * np.pi / 8)) ** 6 for k in range(8)]
    planes += [lines, lines * np.sin(slope), lines * np.abs(np.sin(slope))]
    planes += [np.sin(2 * hatch.lean) * hatch.sure, np.sin(2 * hatch.lean) ** 2 * hatch.sure]
    features, places = [], []
    for y in range(0, ink.shape[0] - PATCH, step):
        for x in range(0, ink.shape[1] - PATCH, step):
            if mask[y : y + PATCH, x : x + PATCH].mean() < 0.97:
                continue
            cut = [p[y : y + PATCH, x : x + PATCH] for p in planes]
            line = lines[y : y + PATCH, x : x + PATCH]
            drops = [np.diff(np.flatnonzero(line[:, k])) for k in range(0, PATCH, 4)]
            drops = np.concatenate([d[d > 2] for d in drops] or [np.zeros(1)])
            features.append(
                [v for p in cut for v in (p.mean(), p.std())]
                + ([drops.mean(), drops.std(), drops.min(), drops.max()] if len(drops) else [PATCH, 0, PATCH, PATCH])
            )
            places.append((x + PATCH / 2, y + PATCH / 2))
    return np.array(features), np.array(places)


def told_apart(a: np.ndarray, at_a: np.ndarray, b: np.ndarray, at_b: np.ndarray) -> float:
    """How often a trained eye names the right one of a pair, on parts it has not seen (ROC area)."""
    from sklearn.ensemble import ExtraTreesClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import roc_auc_score
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    # Folds are blocks of ground, so no square is tested beside one it was trained on.
    fold_a, fold_b = (((p[:, 0] // 130).astype(int) * 3 + (p[:, 1] // 130).astype(int)) % 4 for p in (at_a, at_b))
    x, y = np.vstack([a, b]), np.r_[np.ones(len(a)), np.zeros(len(b))]
    fold = np.r_[fold_a, fold_b]
    scores = []
    for make in (
        lambda: ExtraTreesClassifier(200, min_samples_leaf=3, class_weight="balanced", random_state=1),
        lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.02, max_iter=300, class_weight="balanced")),
    ):
        got, truth = [], []
        for k in range(4):
            train, test = fold != k, fold == k
            if len(set(y[test])) < 2 or len(set(y[train])) < 2:
                continue
            got.append(roc_auc_score(y[test], make().fit(x[train], y[train]).predict_proba(x[test])[:, 1]))
        scores.append(np.mean(got))
    return float(max(max(scores), 0.5))


def apart(a: np.ndarray, b: np.ndarray) -> float:
    """How far apart two sets of patches lie (energy distance, on page 8's own scales)."""
    middle, scale = a.mean(0), a.std(0) + 1e-6
    a, b = (np.clip((v - middle) / scale, -8, 8)[:900] for v in (a, b))
    far = lambda p, q: float(np.sqrt(((p[:, None] - q[None]) ** 2).mean(-1)).mean())  # noqa: E731
    return max(2 * far(a, b) - far(a, a) - far(b, b), 0)


def look(path: str | None) -> tuple:
    """A picture's profile and patches (None is page 8), with page 8's parts measured alone."""
    hatch = Hatch(*(candidate(path) if path else reference()))
    parts = [] if path else [profile(hatch.part(*cut)) for cut in ((0, 170), (170, 330), (330, 500), (500, 770))]
    return profile(hatch), parts, *patches(hatch)


def judge(paths: list[str]) -> dict:
    with ProcessPoolExecutor(min(4, len(paths) + 1)) as pool:
        (whole, parts, a, at_a), *others = pool.map(look, [None, *paths])
        # How much the drawing differs from itself, part to part.
        spread = {k: float(np.std([p[k] for p in parts], ddof=1)) for k in whole}
        across = at_a[:, 0] + 0.7 * at_a[:, 1]
        left = across < np.median(across)
        tests = [(a[left], at_a[left], a[~left], at_a[~left])] + [(a, at_a, b, at_b) for _, _, b, at_b in others]
        told = list(pool.map(told_apart, *zip(*tests)))
    own = apart(a[left], a[~left])
    out = {"page 8": {"profile": whole, "spread": spread, "told": told[0]}, "candidates": {}}
    for path, (got, _, b, _), certain in zip(paths, others, told[1:]):
        off = {k: abs(got[k] - whole[k]) / max(spread[k], 0.03 * abs(whole[k]), 1e-9) for k in whole}
        score = float(np.mean([min(v, 6) for v in off.values()]))
        out["candidates"][Path(path).stem] = {"profile": got, "off": off, "score": score, "told": certain, "apart": apart(a, b) / own}
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("images", nargs="+")
    parser.add_argument("--json")
    args = parser.parse_args()
    out = judge(args.images)
    names = list(out["candidates"])
    ref = out["page 8"]
    width = max(12, *(len(n) + 2 for n in names))
    print(f"{'':28}{'page 8':>8} {'+/-':>6}" + "".join(n.rjust(width) for n in names))
    for key, value in ref["profile"].items():
        cells = ""
        for n in names:
            c = out["candidates"][n]
            cells += f"{c['profile'][key]:.2f}{'*' if c['off'][key] > 3 else ' '}".rjust(width)
        print(f"{key:28}{value:8.2f} {ref['spread'][key]:6.2f}{cells}")
    print(f"{'mean distance, in spreads':28}{'':15}" + "".join(f"{out['candidates'][n]['score']:.2f} ".rjust(width) for n in names))
    print(f"{'patches apart (1 = page 8)':28}{1:8.2f} {'':6}" + "".join(f"{out['candidates'][n]['apart']:.1f} ".rjust(width) for n in names))
    print(f"{'told apart (0.5 = cannot)':28}{ref['told']:8.2f} {'':6}" + "".join(f"{out['candidates'][n]['told']:.2f} ".rjust(width) for n in names))
    print("* more than three spreads from page 8. Page 8's own `told` is one part of it against the rest.")
    if args.json:
        Path(args.json).write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
