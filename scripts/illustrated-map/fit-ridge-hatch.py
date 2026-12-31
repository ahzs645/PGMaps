#!/usr/bin/env python3
"""Fit the ridge hatch's manner (`RIDGE_SHAPE`, in the toolkit's `ridge-hatch.ts`) to page 8.

An evolution strategy: draw a generation of variants, judge each (`judge-hatch.py`) against the west
half of page 8's hatch only, keep the best and draw the next round them. The east half is never
shown to it, and the hatch the toolkit draws now is scored against both at the end: no better on the
west than on the east means it learned the drawing's manner, not that corner of it.

  python scripts/illustrated-map/fit-ridge-hatch.py <work folder> [generations] [variants each]

Prints the scores of each generation (0 is page 8 itself) and the shape it ends on, which goes into
`ridge-hatch.ts` by hand. It carries on from `best.json` in the work folder; 0 generations only
scores the toolkit's own shape.
Requires what `judge-hatch.py` does, and node with the repository's packages installed.
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
spec = importlib.util.spec_from_file_location("judge_hatch", HERE / "judge-hatch.py")
J = importlib.util.module_from_spec(spec)
sys.modules["judge_hatch"] = J
spec.loader.exec_module(J)

SIZE = (560, 400)
# name: (start, spread to try, least, most); the first three are options, the rest the shape
SPACE = {
    "spacing": (3.2, 0.2, 2.6, 4.2),
    "bandHeight": (11.5, 1.5, 7, 18),
    "strokeWidth": (1.45, 0.15, 0.9, 2.2),
    "roll": (1.0, 0.3, 0.2, 2.2),
    "across": (48, 12, 22, 110),
    "down": (120, 40, 30, 400),
    "own": (0.4, 0.15, 0.05, 1.3),
    "ownLength": (40, 12, 14, 100),
    "hill": (0.8, 0.3, 0, 2),
    "open": (0.12, 0.08, 0, 0.45),
    "openLength": (36, 12, 12, 90),
    "square": (0.5, 0.2, 0, 1),
    "leanBias": (7, 3, -5, 18),
    "leanSpread": (22, 8, 0, 55),
    "leanLength": (45, 15, 18, 140),
    "leanOwn": (0.5, 0.25, 0, 1),
    "gap": (1.3, 0.3, 0.6, 2.6),
    "ragged": (0.5, 0.25, 0, 1.6),
    "uneven": (0.25, 0.15, 0, 0.8),
    "bow": (0.05, 0.03, 0, 0.2),
}
NAMES = list(SPACE)
LOW, HIGH = (np.array([SPACE[n][k] for n in NAMES], float) for k in (2, 3))
WAVES = np.array([11, 10, 7, 4, 2.0])
OPTIONS = ("spacing", "bandHeight", "strokeWidth")

DRAW = """
import { readFileSync, writeFileSync } from 'node:fs'
import { ridgeHatchStrokes, RIDGE_SHAPE } from '%s/packages/geo-toolkit/src/patterns/ridge-hatch.ts'
const [,, file, width, height] = process.argv
const sets = JSON.parse(readFileSync(file, 'utf8'))
for (const { out, options, shape } of sets) {
  const { strokes } = ridgeHatchStrokes({ x: 0, y: 0, width: +width, height: +height }, options, { shape: { ...RIDGE_SHAPE, ...shape } })
  writeFileSync(out, JSON.stringify(strokes.map((s) => [s.start, s.c1, s.c2, s.end].flatMap((p) => [p.x, p.y]).concat(s.width))))
}
""" % ROOT


def shape_of(values: np.ndarray) -> dict:
    named = dict(zip(NAMES, (float(v) for v in values)))
    named["waves"] = [round(float(w), 2) for w in WAVES * named.pop("roll")]
    return named


def picture(strokes: str, out: str, size=SIZE, ink=(188, 196, 84), k=4):
    """Strokes as a picture, as a browser would draw them."""
    image = Image.new("RGB", (size[0] * k, size[1] * k), "white")
    draw = ImageDraw.Draw(image)
    t = np.linspace(0, 1, 6)[:, None]
    basis = np.hstack([(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t**3])
    for s in np.array(json.loads(Path(strokes).read_text()), float):
        points = basis @ s[:8].reshape(4, 2) * k
        width = s[8] * k
        draw.line([tuple(p) for p in points], fill=ink, width=max(1, round(width)), joint="curve")
        for x, y in (points[0], points[-1]):
            draw.ellipse([x - width / 2, y - width / 2, x + width / 2, y + width / 2], fill=ink)
    image.resize(size, Image.BOX).save(out)


def half(east: bool) -> "J.Hatch":
    hatch = J.Hatch(*J.reference())
    ys, xs = np.mgrid[0 : hatch.ink.shape[0], 0 : hatch.ink.shape[1]]
    across = xs + 0.7 * ys
    middle = np.median(across[hatch.mask])
    hatch.mask = hatch.mask & ((across > middle) if east else (across <= middle))
    return hatch


def look(hatch) -> tuple:
    return J.profile(hatch), J.patches(hatch)[0]


def score(got: tuple, want: tuple) -> float:
    """Distance from page 8's part: its figures, each by a twelfth of itself, and its patches."""
    (figures, patches), (wanted, wanted_patches) = got, want
    off = [min(abs(figures[k] - v) / max(abs(v) / 12, 0.02), 8) for k, v in wanted.items() if np.isfinite(v)]
    return float(np.mean(off)) + 6 * J.apart(wanted_patches, patches)


def trial(paths: tuple[str, str, tuple]) -> float:
    strokes, image, want = paths
    picture(strokes, image)
    return score(look(J.Hatch(*J.candidate(image))), want)


def render(work: Path, script: Path, sets: list[dict]):
    (work / "sets.json").write_text(json.dumps(sets))
    command = ["node", "--import", "tsx", str(script), str(work / "sets.json"), *map(str, SIZE)]
    subprocess.run(command, cwd=ROOT, check=True)


def main():
    work = Path(sys.argv[1]).resolve()
    work.mkdir(parents=True, exist_ok=True)
    generations, size = (int(v) for v in (sys.argv[2:] + ["10", "24"][len(sys.argv) - 2 :])[:2])
    script = work / "draw.ts"
    script.write_text(DRAW)
    want = look(half(east=False))
    saved = work / "best.json"
    if saved.exists():
        state = json.loads(saved.read_text())
        mean, sigma = np.array(state["mean"]), np.array(state["sigma"])
    else:
        mean = np.array([SPACE[n][0] for n in NAMES], float)
        sigma = np.array([SPACE[n][1] for n in NAMES], float)
    rng = np.random.default_rng(int(mean.sum() * 1e6) % 2**32)
    with ProcessPoolExecutor(4) as pool:
        for generation in range(generations):
            tries = np.clip(mean + sigma * rng.standard_normal((size, len(NAMES))), LOW, HIGH)
            tries[0] = mean
            sets = []
            for i, values in enumerate(tries):
                named = shape_of(values)
                options = {n: named.pop(n) for n in OPTIONS} | {"seed": int(rng.integers(1, 9999))}
                sets.append({"out": str(work / f"v{i}.json"), "options": options, "shape": named})
            render(work, script, sets)
            scores = list(pool.map(trial, [(s["out"], s["out"].replace(".json", ".png"), want) for s in sets]))
            order = np.argsort(scores)[: max(4, size // 4)]
            weights = np.log(len(order) + 0.5) - np.log(np.arange(1, len(order) + 1))
            weights /= weights.sum()
            chosen = tries[order]
            moved = weights @ chosen
            sigma = np.maximum(0.6 * sigma + 0.4 * np.sqrt(weights @ (chosen - mean) ** 2), 0.004 * (HIGH - LOW))
            mean = moved
            saved.write_text(json.dumps({"mean": mean.tolist(), "sigma": sigma.tolist(), "shape": shape_of(mean)}))
            print(f"{generation}: best {min(scores):.2f}, middle {np.median(scores):.2f}, of the mean {scores[0]:.2f}", flush=True)
        print(json.dumps({k: v if isinstance(v, list) else round(v, 3) for k, v in shape_of(mean).items()}))
        sets = [{"out": str(work / f"now{i}.json"), "options": {"seed": 8 + 31 * i}, "shape": {}} for i in range(4)]
        render(work, script, sets)
        files = [(s["out"], s["out"].replace(".json", ".png")) for s in sets]
        for name, part in (("west, fitted to", want), ("east, never shown", look(half(east=True)))):
            scores = list(pool.map(trial, [(*f, part) for f in files]))
            print(f"the toolkit's hatch against the {name}: {np.mean(scores):.2f}")


if __name__ == "__main__":
    main()
