"""Score every LiDAR crown at least 10 m tall in a forest window for being dead, on one photo year.

    python find_dead_trees.py TILE YEAR...     (about 4 minutes a year on 2 CPU threads, ~5 GB of memory)

Writes forest/TILE_deadYEAR.npz, one row per crown: k crown number, ht height, ar area, cx/cy centre (cells), and
  dtef  share of the crown DTE-aerial maps as dead: over 0.5 is the rule that worked best (2020 and 2023 photos)
  dte   mean DTE-aerial dead probability
  tmn   TreeMortNet probability; tmnn the same after matching the photo's brightness to its training photos
  gs    green share of the crown's colour; gsf share of pixels under 0.37 (Cheng et al. 2024's rule: fails here)
  ndvi  near infrared index
Bare broadleaves look dead on the May 2026 photos: don't use that year without a leaf-on check.
"""

import sys

import numpy as np
import rasterio
import torch
from PIL import Image
from scipy import ndimage as nd

from common import FOREST, MARGIN, PIXEL, WINDOW, quarter, shifts
from photo_models import TREEMORTNET_LIVE, load_dte, load_treemortnet, run_dte, run_treemortnet

N = WINDOW * 2


def resample(photo, cell, dx, dy):
    """The window at `cell` metres in the LiDAR's frame: photo shifted dx east, dy south, averaged over each cell."""
    size = max(1, int(round(cell / PIXEL)))
    smooth = nd.uniform_filter(photo.astype(np.float32), (0, size, size))
    at = (np.arange(int(round(WINDOW / cell))) + 0.5) * cell + MARGIN
    i, j = ((at + dy) / PIXEL).astype(int), ((at + dx) / PIXEL).astype(int)
    return smooth[:, i.clip(0, photo.shape[1] - 1)][:, :, j.clip(0, photo.shape[2] - 1)]


def dead_map(model, rgb, q):
    """DTE-aerial over one 150 m quarter at 10 cm, in overlapping 1024 pixel squares: dead probability, dead or not."""
    out = np.zeros((2, 3000, 3000), np.float16)
    top, left = (q // 2) * 1500, (q % 2) * 1500
    for i in (top, top + 750):
        for j in (left, left + 750):
            i0, j0 = (max(0, min(v - 137, 3000 - 1024)) for v in (i, j))
            p = run_dte(model, rgb[:, i0 : i0 + 1024, j0 : j0 + 1024].astype(np.float32))
            a, b = slice(max(i - 100, 0), min(i + 850, 3000)), slice(max(j - 100, 0), min(j + 850, 3000))
            inner = (slice(a.start - i0, a.stop - i0), slice(b.start - j0, b.stop - j0))
            out[0][a, b], out[1][a, b] = p[2][inner], (p.argmax(0) == 2)[inner]
    return out


def chip(a):
    a = np.clip(a, 0, 255).astype(np.uint8)
    return np.stack([np.array(Image.fromarray(b).resize((64, 64), Image.BILINEAR)) for b in a], -1)


def score(tile, year, dte, treemortnet):
    crowns = np.load(FOREST / f"{tile}_crowns2023.npz")
    L, height = crowns["L"], crowns["ht"]
    count = len(height)
    boxes = nd.find_objects(L, max_label=count - 1)
    area = np.bincount(L.ravel(), minlength=count) * 0.25
    centres = nd.center_of_mass(L > 0, L, range(1, count))
    cy, cx = np.array([(0, 0)] + [tuple(np.nan_to_num(c)) for c in centres]).T
    use = [
        k for k in range(1, count) if area[k] >= 4 and height[k] >= 10 and 10 < cx[k] < N - 10 and 10 < cy[k] < N - 10
    ]
    with rasterio.open(FOREST / f"{tile}_photo{year}.tif") as s:
        photo = s.read()
    shift = [tuple(q[1:3]) for q in shifts()[tile, year]]
    grids, dead = {}, {}
    for q in range(4):
        if shift[q] not in grids:
            grids[shift[q]] = (
                resample(photo, 0.6, *shift[q]),
                resample(photo, 0.15, *shift[q]).astype(np.float16),
                resample(photo[:3], 0.1, *shift[q]).astype(np.float16),
            )
        dead[q] = dead_map(dte, grids[shift[q]][2], q)
    tall = nd.zoom((crowns["C"] > 10).astype(float), 500 / 600, order=0) > 0
    typical = np.median(next(iter(grids.values()))[0].reshape(4, -1)[:, tall.ravel()], 1)
    names = ("tmn", "tmnn", "dte", "dtef", "gs", "gsf", "ndvi")
    out = {k: np.full(count, np.nan) for k in names}
    raw, matched, scored = [], [], []
    for k in use:
        q = quarter(cx[k], cy[k])
        g60, g15, _ = grids[shift[q]]
        si, sj = boxes[k - 1]
        i0, i1, j0, j1 = max(0, si.start - 3), min(N, si.stop + 3), max(0, sj.start - 3), min(N, sj.stop + 3)
        inside = L[i0:i1, j0:j1] == k

        def crown(cell, grow):
            """Rows, columns and mask of the crown on a grid of `cell` metres, grown by `grow` metres."""
            near = nd.distance_transform_edt(~inside) * 0.5 <= grow
            ii, jj = (np.arange(int(a * 0.5 / cell), int(b * 0.5 / cell)) for a, b in ((i0, i1), (j0, j1)))
            row = (((ii + 0.5) * cell / 0.5).astype(int) - i0).clip(0, near.shape[0] - 1)
            col = (((jj + 0.5) * cell / 0.5).astype(int) - j0).clip(0, near.shape[1] - 1)
            return slice(ii[0], ii[-1] + 1), slice(jj[0], jj[-1] + 1), near[row][:, col]

        ii, jj, m = crown(0.6, 1.0)
        if m.sum() < 4:
            continue
        r, c = np.nonzero(m)
        tight = (slice(r.min(), r.max() + 1), slice(c.min(), c.max() + 1))
        cut = g60[:, ii, jj][(slice(None), *tight)] * m[tight]
        raw.append(chip(cut))
        matched.append(chip(cut * (TREEMORTNET_LIVE / typical)[:, None, None]))
        scored.append(k)
        ii, jj, m = crown(0.15, 0.0)
        v = g15[:, ii, jj][:, m].astype(float)
        total = v[:3].sum(0)
        sunlit = total > np.percentile(total, 40)
        v, total = v[:, sunlit], total[sunlit] + 1e-6
        out["gs"][k] = np.median(v[1] / total)
        out["gsf"][k] = (v[1] / total < 0.37).mean()
        out["ndvi"][k] = np.median((v[3] - v[0]) / (v[3] + v[0] + 1))
        ii, jj, m = crown(0.1, 0.0)
        p = dead[q][:, ii, jj][:, m].astype(float)
        out["dte"][k], out["dtef"][k] = p.mean(1)
    for name, chips in (("tmn", raw), ("tmnn", matched)):
        out[name][scored] = run_treemortnet(treemortnet, np.stack(chips))
    rows = dict(
        k=np.array(use), ht=height[use], ar=area[use], cx=cx[use], cy=cy[use], **{n: v[use] for n, v in out.items()}
    )
    np.savez(FOREST / f"{tile}_dead{year}.npz", **rows)
    flag = lambda n, t: np.nanmean(rows[n] > t)
    print(
        f"{tile} {year}: {len(use)} crowns; called dead by DTE-aerial {flag('dtef', 0.5):.1%}, "
        f"TreeMortNet {flag('tmn', 0.5):.1%}, brightness-matched {flag('tmnn', 0.5):.1%}",
        flush=True,
    )


if __name__ == "__main__":
    torch.set_num_threads(2)
    models = load_dte(), load_treemortnet()
    for y in sys.argv[2:]:
        score(sys.argv[1], int(y), *models)
