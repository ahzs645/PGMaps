"""Choose round 2's diagnostic windows from a tile's raw points, on the VM.

    python select_windows.py <laz> <site id> <out json>

A 10 m grid of the tile: mean ground elevation (class 2), highest return, ground returns per m².
Height is the highest return less the mean ground; slope comes from the ground grid. Over 150 m
blocks at least 30 m inside the tile, four windows are chosen, never the same block twice:

- dense: the tallest mean height among blocks with under 10 % of cells below 2 m;
- edge: the largest spread of heights (crowns beside openings);
- steep: the steepest mean slope among blocks with a mean height over 5 m;
- sparse_ground: the fewest ground returns per m² among blocks with a mean height over 5 m.

Each window is its 150 m core and the core with a 30 m buffer, whole metres, so every library's
grid starts on the same corner.
"""

import json
import math
import sys

import laspy
import numpy as np

CELL, BLOCK, BUFFER = 10, 150, 30


def main(laz, site, out):
    with laspy.open(laz) as f:
        h = f.header
        x0, y0 = math.floor(h.x_min / CELL) * CELL, math.floor(h.y_min / CELL) * CELL
        nx, ny = math.ceil((h.x_max - x0) / CELL), math.ceil((h.y_max - y0) / CELL)
        gsum, gcnt = np.zeros(nx * ny), np.zeros(nx * ny)
        zmax = np.full(nx * ny, -np.inf)
        for pts in f.chunk_iterator(5_000_000):
            cls = np.asarray(pts.classification)
            ok = (cls != 7) & (cls != 18)
            x, y, z = np.asarray(pts.x)[ok], np.asarray(pts.y)[ok], np.asarray(pts.z)[ok]
            idx = np.clip(((y - y0) // CELL).astype(int), 0, ny - 1) * nx + np.clip(((x - x0) // CELL).astype(int), 0, nx - 1)
            np.maximum.at(zmax, idx, z)
            g = cls[ok] == 2
            np.add.at(gsum, idx[g], z[g])
            np.add.at(gcnt, idx[g], 1)
    ground = np.where(gcnt > 0, gsum / np.maximum(gcnt, 1), np.nan).reshape(ny, nx)
    height = (zmax.reshape(ny, nx) - ground)
    gy, gx = np.gradient(ground, CELL)
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    density = (gcnt / CELL**2).reshape(ny, nx)
    k, m = BLOCK // CELL, BUFFER // CELL
    blocks = []
    for r in range(m, ny - k - m + 1, k):
        for c in range(m, nx - k - m + 1, k):
            hh = height[r : r + k, c : c + k]
            if np.isnan(hh).mean() > 0.1:
                continue
            bx0, by0 = x0 + c * CELL, y0 + r * CELL
            blocks.append({
                "core": [bx0, by0, bx0 + BLOCK, by0 + BLOCK],
                "mean_height_m": float(np.nanmean(hh)),
                "sd_height_m": float(np.nanstd(hh)),
                "below_2m_share": float(np.nanmean(hh < 2)),
                "mean_slope_deg": float(np.nanmean(slope[r : r + k, c : c + k])),
                "ground_per_m2": float(np.nanmean(density[r : r + k, c : c + k])),
            })
    used, chosen = set(), []
    rules = [
        ("dense", lambda b: b["below_2m_share"] < 0.1, lambda b: -b["mean_height_m"]),
        ("edge", lambda b: True, lambda b: -b["sd_height_m"]),
        ("steep", lambda b: b["mean_height_m"] > 5, lambda b: -b["mean_slope_deg"]),
        ("sparse_ground", lambda b: b["mean_height_m"] > 5, lambda b: b["ground_per_m2"]),
    ]
    for kind, ok, key in rules:
        cands = sorted((b for b in blocks if ok(b) and tuple(b["core"]) not in used), key=key)
        if not cands:
            continue
        b = cands[0]
        used.add(tuple(b["core"]))
        cx0, cy0, cx1, cy1 = b["core"]
        chosen.append({"site": site, "name": f"{site}_{kind}", "kind": kind, "core": b["core"],
                       "box": [cx0 - BUFFER, cy0 - BUFFER, cx1 + BUFFER, cy1 + BUFFER],
                       "stats": {k2: round(v, 3) for k2, v in b.items() if k2 != "core"}})
    with open(out, "w") as fh:
        json.dump(chosen, fh, indent=1)
    print(json.dumps(chosen))


if __name__ == "__main__":
    main(*sys.argv[1:4])
