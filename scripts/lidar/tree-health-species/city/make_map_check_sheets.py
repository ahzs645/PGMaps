"""Picture sheets for checking the citywide conifer or broadleaf map by eye, without seeing its answers.

    python make_map_check_sheets.py TILE... [--each 10]

Draw TILE... at random from the index. First run, for those tiles: city_crowns.py; get_forest_windows.py and
align_photos.py with --photos 2020 2026 --lidar 2023; outline_crowns.py --years 2023 (before align_photos.py).
Crowns are drawn at random from the middle 300 m of each tile.
Each cell shows May 2026 before leaf-out in colour and in near infrared (evergreens red), then summer 2020.
Write one letter per crown, in order, to mapcheck/labels.txt: C conifer, B broadleaf, D dead, N not a tree or gone, U unclear.
"""

import argparse
import json

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from skimage.segmentation import find_boundaries

from common import FOREST, MARGIN, PIXEL, WINDOW, WORK, quarter, shifts, window

SIDE, STEP, ACROSS, DOWN = 170, 0.075, 3, 5

def trusted(quarters):
    """Shifts per quarter; a poor match (little canopy) takes the median of the tile's good ones, or no shift."""
    good = [q[1:3] for q in quarters if q[0] > 0.3 and max(map(abs, q[1:3])) <= 5]
    spare = np.median(good, 0) if good else (0, 0)
    return [q[1:3] if q[1:3] in good else spare for q in quarters]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("tiles", nargs="+")
    p.add_argument("--each", type=int, default=10)
    p.add_argument("--crowns", default=WORK / "citywide", help="folder city_crowns.py wrote")
    a = p.parse_args()
    rng, picks = np.random.default_rng(5), []
    for t in a.tiles:
        rows = np.load(f"{a.crowns}/{t}.npz")["rows"]
        x0, y1 = window(t)
        u, v = rows[:, 0] - x0, y1 - rows[:, 1]
        inside = np.nonzero((u > 6) & (v > 6) & (u < WINDOW - 6) & (v < WINDOW - 6))[0]
        for i in rng.permutation(inside)[: a.each]:
            picks.append(dict(t=t, x=rows[i, 0], y=rows[i, 1], h=rows[i, 2], inside=len(inside), tile=len(rows)))
    picks = [picks[i] for i in rng.permutation(len(picks))]
    out = WORK / "mapcheck"
    out.mkdir(exist_ok=True)
    json.dump(picks, open(out / "key.json", "w"))

    shift = {k: trusted(v) for k, v in shifts().items()}
    photos, white = {}, {}
    for t in {q["t"] for q in picks}:
        for y in (2020, 2026):
            photos[t, y] = rasterio.open(FOREST / f"{t}_photo{y}.tif").read()
            white[t, y] = np.array([max(np.percentile(b[::7, ::7], 98), 1) for b in photos[t, y]])
    step = (np.arange(SIDE) - SIDE / 2) * STEP
    width, high = 3 * SIDE + 16, SIDE + 18
    for s in range(0, len(picks), ACROSS * DOWN):
        sheet = Image.new("RGB", (ACROSS * width, DOWN * high), "white")
        draw = ImageDraw.Draw(sheet)
        for n, q in enumerate(picks[s : s + ACROSS * DOWN]):
            t = q["t"]
            crowns = np.load(FOREST / f"{t}_crowns2023.npz")["L"]
            x0, y1 = window(t)
            cx, cy = (q["x"] - x0) * 2, (y1 - q["y"]) * 2
            left, top = (n % ACROSS) * width, (n // ACROSS) * high
            draw.text((left + 2, top + 3), f"{s + n + 1}   {q['h']:.0f} m", "black")
            r, c = ((v + step * 2).astype(int).clip(0, WINDOW * 2 - 1) for v in (cy, cx))
            k = crowns[int(cy), int(cx)]
            edge = find_boundaries(crowns[r][:, c] == k, mode="inner") if k else np.zeros((SIDE, SIDE), bool)
            for m, (y, bands) in enumerate(((2026, (0, 1, 2)), (2026, (3, 0, 1)), (2020, (0, 1, 2)))):
                dx, dy = shift[t, y][quarter(cx, cy)]
                last = photos[t, y].shape[1] - 1
                i, j = (
                    ((v * 0.5 + step + MARGIN + e) / PIXEL).astype(int).clip(0, last) for v, e in ((cy, dy), (cx, dx))
                )
                bands = list(bands)
                pic = photos[t, y][bands][:, i][:, :, j].transpose(1, 2, 0) / white[t, y][bands]
                pic = (np.clip(pic, 0, 1) ** 0.7 * 255).astype(np.uint8)
                pic[edge] = (255, 255, 0)
                sheet.paste(Image.fromarray(pic), (left + m * SIDE, top + 16))
        sheet.save(out / f"sheet{s // (ACROSS * DOWN) + 1:02d}.png")
    print(len(picks), "crowns in", out)
