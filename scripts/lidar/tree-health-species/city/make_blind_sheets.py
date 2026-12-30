"""Picture sheets for judging crowns by eye without knowing what any method said.

    python make_blind_sheets.py TILE... [--photos 2020 2023] [--random 40] [--each 14]

Per tile: random crowns, plus some flagged by each method. Each cell shows one crown (LiDAR outline in red) in
every photo year. The key goes to blind/key.json: don't open it before the labels are written. Then write one letter per
crown, in order, to blind/labels.txt: D dead, L live conifer, B broadleaf, U unclear. Score with score_blind_labels.py.
"""

import argparse
import json

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from skimage.segmentation import find_boundaries

from common import FOREST, MARGIN, PIXEL, WORK, quarter, shifts

SIDE, PER_SHEET = 150, 20  # pixels per picture, 7.2 cm each


def flags(tile, year):
    d, b = np.load(FOREST / f"{tile}_dead{year}.npz"), np.load(FOREST / f"{tile}_brightness.npz")
    leaf_on, leaf_off = (b[f"br{y}"][d["k"]] / np.nanmedian(b[f"br{y}"][d["k"]]) for y in (2018, 2023))
    return d, dict(
        dte=d["dtef"] > 0.5,
        treemortnet=d["tmn"] >= 0.5,
        treemortnet_matched=d["tmnn"] >= 0.5,
        lidar_dim=(leaf_on < 0.7) & (leaf_off < 0.88),
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("tiles", nargs="+")
    p.add_argument("--photos", nargs="+", type=int, default=[2020, 2023], help="flags come from the first")
    p.add_argument("--random", type=int, default=40)
    p.add_argument("--each", type=int, default=14)
    p.add_argument("--seed", type=int, default=11)
    a = p.parse_args()
    rng, picks, crowns = np.random.default_rng(a.seed), [], {}
    for t in a.tiles:
        d, f = flags(t, a.photos[0])
        crowns[t] = d
        why = {int(i): ["random"] for i in rng.permutation(len(d["k"]))[: a.random]}
        for name, v in f.items():
            for i in rng.permutation(np.nonzero(v)[0])[: a.each]:
                why.setdefault(int(i), []).append(name)
        picks += [dict(t=t, i=i, why=w) for i, w in why.items()]
    picks = [picks[i] for i in rng.permutation(len(picks))]
    out = WORK / "blind"
    out.mkdir(exist_ok=True)
    json.dump(dict(year=a.photos[0], picks=picks), open(out / "key.json", "w"))

    shift = shifts()
    photos = {(t, y): rasterio.open(FOREST / f"{t}_photo{y}.tif").read([1, 2, 3]) for t in a.tiles for y in a.photos}
    white = {k: np.mean([np.percentile(b[::7, ::7], 98) for b in v]) for k, v in photos.items()}
    outlines = {t: np.load(FOREST / f"{t}_crowns2023.npz")["L"] for t in a.tiles}
    step = (np.arange(SIDE) - SIDE / 2) * 0.072
    width = len(a.photos) * SIDE + 14
    for s in range(0, len(picks), PER_SHEET):
        sheet = Image.new("RGB", (4 * width, 5 * (SIDE + 18)), "white")
        draw = ImageDraw.Draw(sheet)
        for n, q in enumerate(picks[s : s + PER_SHEET]):
            t, d = q["t"], crowns[q["t"]]
            cx, cy, k = (d[v][q["i"]] for v in ("cx", "cy", "k"))
            left, top = (n % 4) * width, (n // 4) * (SIDE + 18)
            draw.text((left + 2, top + 3), str(s + n + 1), "black")
            r, c = (((v + step * 2).astype(int)).clip(0, 599) for v in (cy, cx))
            edge = find_boundaries(outlines[t][r][:, c] == k, mode="inner")
            for m, y in enumerate(a.photos):
                dx, dy = shift[t, y][quarter(cx, cy)][1:3]
                last = photos[t, y].shape[1] - 1
                i, j = (
                    ((v * 0.5 + step + MARGIN + e) / PIXEL).astype(int).clip(0, last) for v, e in ((cy, dy), (cx, dx))
                )
                pic = np.clip(photos[t, y][:, i][:, :, j].transpose(1, 2, 0) / white[t, y], 0, 1) ** 0.7
                pic = (pic * 255).astype(np.uint8)
                pic[edge] = (255, 60, 60)
                sheet.paste(Image.fromarray(pic), (left + m * SIDE, top + 16))
        sheet.save(out / f"sheet{s // PER_SHEET + 1}.png")
    print(len(picks), "crowns on", -(-len(picks) // PER_SHEET), "sheets in", out)
