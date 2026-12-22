"""How often the dead trees city_dead_trees.py maps are right, and how many it misses, judged by eye without its answers.

    python city_dead_check.py sheets     # deadcheck/sheetNN.png and key.json, after city_dead_trees.py
    python city_dead_check.py score      # after writing deadcheck/labels.txt

Each picture is centred on a random point on the 2020 (or 2023) photo, drawn within groups so that rare things are seen:
inside a dead patch, by its size; within 2 m of one; bright with little near infrared, but not mapped dead; and the rest.
Points are weighted back to the whole photo when scored. Each cell shows that year in colour and in near infrared (living
needles and leaves red, dead wood blue-green), then the other year. Write one letter per cell for what is in the small circle
in the first two pictures: D dead tree standing, L live conifer, B live broadleaf, N none of these (ground, log, shadow,
shrub), U unclear.
"""

import json
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

from city_dead_patches import patches
from city_dead_trees import OUT, SIZE
from common import WORK

CHECK = WORK / "deadcheck"
VIEW, SIDE, ACROSS, DOWN = 140, 210, 3, 5  # 14 m of ground, drawn 1.5 times larger
GROUPS = ("patch 3-8 m2", "patch 8-20 m2", "patch over 20 m2", "near a patch", "looks dead, not mapped", "elsewhere")
EACH = {2020: (40, 40, 40, 40, 50, 40), 2023: (20, 20, 20, 0, 0, 0)}


def bands(tile, year):
    rgb = np.asarray(Image.open(OUT / f"{tile}_photo{year}.jpg"))
    return np.dstack([rgb, np.asarray(Image.open(OUT / f"{tile}_nir{year}.jpg"))])


def groups(tile, year):
    lab, area = patches(tile, year)
    size = np.digitize(area, (3, 8, 20))[lab]  # 1, 2, 3 inside patches
    if not EACH[year][-1]:
        return np.where(size > 0, size - 1, -1).astype(np.int8)
    near = nd.maximum_filter(size[::5, ::5], 9).repeat(5, 0).repeat(5, 1) > 0
    a = nd.uniform_filter(bands(tile, year).astype(np.float32), (5, 5, 1))
    index = (a[..., 3] - a[..., 0]) / (a[..., 3] + a[..., 0] + 1)
    light = a[..., :3].mean(2)
    pale = (index < np.percentile(index, 15)) & (light > np.median(light))
    g = np.where(size > 0, size - 1, np.where(near, 3, np.where(pale, 4, 5))).astype(np.int8)
    g[:100], g[-100:], g[:, :100], g[:, -100:] = -1, -1, -1, -1
    return g


def draw(job):
    """Equal numbers from every tile, more than needed; the weights put them right."""
    tile, year = job
    g, rng, out = groups(tile, year), np.random.default_rng([int(tile), year]), []
    for b, each in enumerate(EACH[year]):
        flat = np.flatnonzero(g == b)
        for p in rng.choice(flat, min(each, len(flat)), replace=False) if each else ():
            out.append(dict(t=tile, year=year, group=b, i=int(p // SIZE), j=int(p % SIZE), pixels=len(flat)))
    return out


def cut(job):
    """The three pictures of each point in one tile."""
    t, mine = job
    photo = {y: bands(t, y) if (OUT / f"{t}_mask{y}.png").exists() else np.zeros((SIZE, SIZE, 4), np.uint8) for y in (2020, 2023)}
    white = {y: np.maximum(np.percentile(a[::9, ::9], 98, (0, 1)), 1) for y, a in photo.items()}
    half, out = VIEW // 2, {}
    for n, q in mine:
        i, j = (min(max(q[k], half), SIZE - half) for k in "ij")
        at, r, out[n] = [(q["j"] - j + half) * SIDE / VIEW, (q["i"] - i + half) * SIDE / VIEW], 8, []
        other = 2023 if q["year"] == 2020 else 2020
        for y, use in ((q["year"], [0, 1, 2]), (q["year"], [3, 0, 1]), (other, [0, 1, 2])):
            a = photo[y][i - half : i + half, j - half : j + half][..., use]
            p = Image.fromarray((np.clip(a / white[y][use], 0, 1) ** 0.7 * 255).astype(np.uint8)).resize((SIDE, SIDE), 3)
            ImageDraw.Draw(p).ellipse((at[0] - r, at[1] - r, at[0] + r, at[1] + r), outline=(255, 255, 0))
            out[n].append(p)
    return out


def sheets():
    tiles = sorted(p.name[:9] for p in OUT.glob("*_dead.npz"))
    with Pool(3) as pool:
        found = [q for r in pool.imap(draw, [(t, y) for y in EACH for t in tiles if (OUT / f"{t}_mask{y}.png").exists()]) for q in r]
    rng, picks = np.random.default_rng(9), []
    for y, plan in EACH.items():
        for b, each in enumerate(plan):
            mine = [q for q in found if q["year"] == y and q["group"] == b]
            if not each or not mine:
                continue
            pixels = {q["t"]: q["pixels"] for q in mine}
            names, total = list(pixels), sum(pixels.values())
            for t, n in zip(names, rng.multinomial(each, [pixels[t] / total for t in names])):
                pool_ = [q for q in mine if q["t"] == t]
                picks += [q | dict(weight=total / each) for q in pool_[:n]]
    picks = [picks[i] for i in rng.permutation(len(picks))]
    CHECK.mkdir(exist_ok=True)
    json.dump(picks, open(CHECK / "key.json", "w"))
    cells = {}
    with Pool(3) as pool:
        for r in pool.imap(cut, [(t, [(n, q) for n, q in enumerate(picks) if q["t"] == t]) for t in {q["t"] for q in picks}]):
            cells |= r
    width, high = 3 * SIDE + 14, SIDE + 18
    for s in range(0, len(picks), ACROSS * DOWN):
        sheet = Image.new("RGB", (ACROSS * width, DOWN * high), "white")
        pen = ImageDraw.Draw(sheet)
        for n in range(s, min(s + ACROSS * DOWN, len(picks))):
            left, top = (n - s) % ACROSS * width, (n - s) // ACROSS * high
            pen.text((left + 2, top + 3), f"{n + 1}   {picks[n]['year']}", "black")
            for m, p in enumerate(cells[n]):
                sheet.paste(p, (left + m * SIDE, top + 16))
        sheet.save(CHECK / f"sheet{s // (ACROSS * DOWN) + 1:02d}.png")
    print(len(picks), "points from", len({q["t"] for q in picks}), "of", len(tiles), "tiles")


def score():
    key, said = json.load(open(CHECK / "key.json")), np.array((CHECK / "labels.txt").read_text().split())
    assert len(key) == len(said), "one letter per cell"
    year, group, weight, tile = (np.array([q[k] for q in key]) for k in ("year", "group", "weight", "t"))
    for y, plan in EACH.items():
        for b, each in enumerate(plan):
            k = (year == y) & (group == b)
            if each:
                print(f"{y} {GROUPS[b]:24s}", {c: int((said[k] == c).sum()) for c in "DLBNU"})
    rng = np.random.default_rng(0)
    for y, plan in EACH.items():
        k = (year == y) & (said != "U")
        w, dead, mapped, names = weight[k], said[k] == "D", group[k] < 3, np.unique(tile[k])
        at = np.searchsorted(names, tile[k])

        def rates(m):
            v = w * m
            return (v * mapped * dead).sum() / (v * mapped).sum(), (v * mapped * dead).sum() / (v * dead).sum()

        draws = [rates(np.bincount(rng.integers(0, len(names), len(names)), minlength=len(names))[at]) for _ in range(3000)]
        (a, b), r = rates(1), np.nanpercentile(draws, [2.5, 97.5], 0)
        print(f"{y}: {a:.0%} of mapped dead area is dead trees ({r[0][0]:.0%} to {r[1][0]:.0%})", end="")
        print(f"; {b:.0%} of dead tree area is mapped ({r[0][1]:.0%} to {r[1][1]:.0%})" if plan[-1] else "")


if __name__ == "__main__":
    {"sheets": sheets, "score": score}[sys.argv[1]]()
