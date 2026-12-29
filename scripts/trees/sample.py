"""Draws trees picked at random, to judge by eye whether the build was right about them.

    python3 scripts/trees/sample.py prince-george 40 out-folder

Run it after scripts/trees/build.ts. For each tree called gone, and each called new, it draws the 40 m around it in both
surveys: brighter is taller, the circle is the tree the build found, and its height is above it. Wires are still in these
pictures, so a circle on a line may be brush under it. Write what you see to checks/<city>.json, as
{"each": 40, "gone": {"right": 0, "wrong": 0}, "new": {"right": 0, "wrong": 0}}, leaving out the ones you cannot tell,
and build again. Needs NumPy and Pillow.
"""

import json
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REACH, ZOOM, ACROSS, GAP = 20, 4, 10, 6
SIDE = 2 * REACH * ZOOM


def main():
    city, each, out = sys.argv[1], int(sys.argv[2]), Path(sys.argv[3])
    root = Path(__file__).resolve().parents[2]
    folder = root / "node_modules/.cache/tree-change" / city
    settings = json.loads((Path(__file__).parent / "cities" / f"{city}.json").read_text())
    frames = json.loads((folder / "sheets.json").read_text())
    trees = json.loads((folder / "trees.json").read_text())
    pick = random.Random(2026)

    def around(x, y, year):
        """Heights around a place, over every sheet that has some of them."""
        west, north = int(x) - REACH, int(y) + REACH
        view = np.zeros((2 * REACH, 2 * REACH))
        for frame in frames:
            left, top, width, height = (frame[key] for key in ("west", "north", "width", "height"))
            columns = max(west, left), min(west + 2 * REACH, left + width)
            rows = max(top - north, 0), min(top - north + 2 * REACH, height)
            if columns[0] >= columns[1] or rows[0] >= rows[1]:
                continue
            file = folder / f"{frame['sheet']}-{year}.bin"
            grid = np.memmap(file, "<i2", "r", shape=(height, width))
            part = grid[rows[0] : rows[1], columns[0] - left : columns[1] - left] / 100
            row, column = rows[0] - (top - north), columns[0] - west
            spot = view[row : row + part.shape[0], column : column + part.shape[1]]
            np.maximum(spot, part, out=spot)
        shade = (np.clip(view / 20, 0, 1) * 255).astype("u1")
        dim = (shade * 0.4).astype("u1")
        return Image.fromarray(np.stack([dim, shade, dim], -1)).resize((SIDE, SIDE), Image.Resampling.NEAREST)

    for fate in ("gone", "new"):
        chosen = pick.sample([tree for tree in trees if tree[4] == fate], each)
        sheet = Image.new("RGB", (ACROSS * (SIDE + GAP), -(-each // ACROSS) * 2 * (SIDE + GAP)), "white")
        for i, (number, x, y, width, _, height) in enumerate(chosen):
            for k, year in enumerate(settings["surveys"]):
                view = around(x, y, year)
                draw = ImageDraw.Draw(view)
                half = width / 2 * ZOOM
                draw.ellipse([SIDE / 2 - half, SIDE / 2 - half, SIDE / 2 + half, SIDE / 2 + half], outline=(255, 60, 60))
                draw.text((3, 2), f"{i + 1}: {height} m, {year}", fill="white")
                sheet.paste(view, (i % ACROSS * (SIDE + GAP), (i // ACROSS * 2 + k) * (SIDE + GAP)))
        sheet.save(out / f"{fate}.png")


main()
