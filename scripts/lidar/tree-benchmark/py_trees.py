"""The benchmark's R tree methods (lidr_one.R), written in Python from the published methods, to see
whether R can be dropped. Nothing here is taken from lidR or ForestTools (both GPL-3): each step is
written from its paper or from the parameter's documented meaning.

    python3 py_trees.py METHOD PLOT.laz OUTDIR

Methods: faib_lmf, dalponte2016, silva2016, ft_small, ft_ref, ft_large, li2012_pdal. Writes the
same files as lidr_one.R: labels.bin (int32 per return, file order, 0 = no tree), tops.csv (id, x,
y, h in the file's CRS) and inner.json (prep_s, method_s).

- Height above ground: one Delaunay TIN of the class-2 returns, linear inside it, nearest ground
  return outside (lidR's tin()).
- CHM: highest normalised return in each 1 m cell on a grid aligned to whole metres, empty cells 0
  (lidR's p2r with res = 1), then the 3 x 3 mean ignoring cells outside the grid (terra focal,
  na.rm = TRUE).
- Local maxima (lmf, ws = 3): a cell at least as high as its eight neighbours and at least hmin.
- Dalponte and Coomes (2016), Methods in Ecology and Evolution 7: crowns grow from the tops into
  four-neighbour cells taller than th_tree, than th_seed x the top, than th_cr x the crown's mean
  height, not more than 5% above the top, and within half of max_cr (the crown's largest diameter,
  in cells) of it.
- Silva et al. (2016), Scand. J. For. Res. 31: each cell goes to its nearest top (Voronoi), kept
  when taller than exclusion x the top and within max_cr_factor x the top's height of it.
- Popescu and Wynne (2004), Photogramm. Eng. Remote Sens. 70: variable window filter; a cell is a
  top when nothing in the circle of radius win(h) round it is taller; the window always holds the
  eight neighbours (ForestTools' documented minWinNeib = "queen").
- Marker-controlled watershed (Meyer and Beucher 1990) of the CHM from the tops, on cells at least
  minHeight (scikit-image).
- Li et al. (2012), PE&RS 78: PDAL's filters.litree (BSD-3), when PDAL is installed.
"""

import json
import sys
import time
from pathlib import Path

import laspy
import numpy as np
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import maximum_filter, uniform_filter
from scipy.spatial import cKDTree


def normalise(las):
    x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
    g = np.asarray(las.classification) == 2
    gxy = np.c_[x[g], y[g]]
    ground = LinearNDInterpolator(gxy, z[g])(x, y)
    miss = np.isnan(ground)
    if miss.any():
        _, i = cKDTree(gxy).query(np.c_[x[miss], y[miss]])
        ground[miss] = z[g][i]
    return x, y, z - ground


class Grid:
    """A 1 m raster aligned to whole metres; row 0 is the north edge."""

    def __init__(self, x, y, res=1.0):
        self.res = res
        self.x0 = np.floor(x.min() / res) * res
        self.y1 = np.ceil(y.max() / res) * res
        if self.y1 == y.max():
            self.y1 += res
        self.nx = int(np.floor((x.max() - self.x0) / res)) + 1
        self.ny = int(np.ceil((self.y1 - y.min()) / res))

    def cells(self, x, y):
        j = np.clip(((x - self.x0) // self.res).astype(int), 0, self.nx - 1)
        i = np.clip(((self.y1 - y) // self.res).astype(int), 0, self.ny - 1)
        return i, j

    def centre(self, i, j):
        return self.x0 + (j + 0.5) * self.res, self.y1 - (i + 0.5) * self.res


def p2r(grid, x, y, h):
    chm = np.full((grid.ny, grid.nx), -np.inf)
    i, j = grid.cells(x, y)
    np.maximum.at(chm, (i, j), h)
    chm[~np.isfinite(chm)] = 0.0
    return chm


def focal_mean(chm):
    s = uniform_filter(chm, 3, mode="constant", cval=0.0) * 9
    n = uniform_filter(np.ones_like(chm), 3, mode="constant", cval=0.0) * 9
    return s / n


def lmf(chm, hmin):
    mx = maximum_filter(chm, size=3, mode="constant", cval=-np.inf)
    i, j = np.nonzero((chm >= mx) & (chm >= hmin))
    return i, j


def vwf(chm, win, min_h):
    """Popescu and Wynne's variable window: a cell is a top when it is the highest in the circle of
    radius win(h) about it. Ties keep the first cell met in row order."""
    i, j = np.nonzero(chm >= min_h)
    h = chm[i, j]
    order = np.argsort(-h, kind="stable")
    i, j, h = i[order], j[order], h[order]
    r = win(h)
    rmax = int(np.ceil(r.max())) if len(r) else 0
    pad = np.pad(chm, rmax, constant_values=-np.inf)
    taken = np.zeros_like(chm, bool)
    keep = []
    offsets = {}
    for k in range(len(i)):
        rr = r[k]
        key = round(rr, 3)
        if key not in offsets:
            n = int(np.ceil(rr))
            dy, dx = np.mgrid[-n:n + 1, -n:n + 1]
            m = ((dy ** 2 + dx ** 2) <= rr ** 2) | ((np.abs(dy) <= 1) & (np.abs(dx) <= 1))  # at least the 8 neighbours
            offsets[key] = (dy[m], dx[m])
        dy, dx = offsets[key]
        win_h = pad[i[k] + rmax + dy, j[k] + rmax + dx]
        if h[k] < win_h.max():
            continue
        # a plateau: keep one top, the first in height then row order
        near = taken[np.clip(i[k] + dy, 0, chm.shape[0] - 1), np.clip(j[k] + dx, 0, chm.shape[1] - 1)]
        if near.any():
            continue
        taken[i[k], j[k]] = True
        keep.append(k)
    keep = np.array(keep, int)
    return i[keep], j[keep]


def dalponte(chm, ti, tj, th_tree=2.0, th_seed=0.45, th_cr=0.55, max_cr=10):
    crowns = np.zeros(chm.shape, np.int64)
    seed_h = chm[ti, tj]
    ids = np.arange(1, len(ti) + 1)
    crowns[ti, tj] = ids
    total = seed_h.astype(float).copy()
    count = np.ones(len(ti))
    frontier = [(int(a), int(b)) for a, b in zip(ti, tj)]
    ny, nx = chm.shape
    while frontier:
        mean_h = total / count
        new = []
        for (a, b) in frontier:
            c = crowns[a, b]
            k = c - 1
            for da, db in ((-1, 0), (0, -1), (0, 1), (1, 0)):
                p, q = a + da, b + db
                if not (0 <= p < ny and 0 <= q < nx) or crowns[p, q]:
                    continue
                hp = chm[p, q]
                if (hp > th_tree and hp > seed_h[k] * th_seed and hp > mean_h[k] * th_cr
                        and hp <= seed_h[k] * 1.05
                        and abs(p - ti[k]) <= max_cr / 2 and abs(q - tj[k]) <= max_cr / 2):
                    crowns[p, q] = c
                    total[k] += hp; count[k] += 1
                    new.append((p, q))
        frontier = new
    return crowns


def silva(chm, ti, tj, max_cr_factor=0.6, exclusion=0.3):
    crowns = np.zeros(chm.shape, np.int64)
    if not len(ti):
        return crowns
    ii, jj = np.nonzero(chm > 0)
    d, k = cKDTree(np.c_[ti, tj]).query(np.c_[ii, jj])
    sh = chm[ti, tj][k]
    ok = (chm[ii, jj] >= exclusion * sh) & (d <= max_cr_factor * sh)
    crowns[ii[ok], jj[ok]] = k[ok] + 1
    return crowns


def mcws(chm, ti, tj, min_h):
    from skimage.segmentation import watershed
    markers = np.zeros(chm.shape, np.int64)
    markers[ti, tj] = np.arange(1, len(ti) + 1)
    return watershed(-chm, markers, connectivity=int(__import__('os').environ.get('MCWS_CONN', '1')), mask=chm >= min_h)


def li2012_pdal(las):
    """Li et al. 2012 through PDAL's filters.litree, on PDAL's own height above ground (a TIN of the
    nearest ground returns). Labels come back in the file's order through an index dimension."""
    import pdal
    arr = np.zeros(len(las.points), dtype=[("X", "<f8"), ("Y", "<f8"), ("Z", "<f8"), ("Classification", "u1"),
                                            ("OrigIdx", "<u4")])
    arr["X"], arr["Y"], arr["Z"] = las.x, las.y, las.z
    arr["Classification"] = np.asarray(las.classification)
    arr["OrigIdx"] = np.arange(len(arr))
    pipe = pdal.Pipeline(json.dumps([
        {"type": "filters.range", "limits": "Classification![7:7],Classification![18:18]"},
        {"type": "filters.hag_delaunay"},
        {"type": "filters.sort", "dimension": "HeightAboveGround", "order": "DESC"},
        {"type": "filters.litree", "min_points": 1, "min_height": 2.0, "radius": 100.0},
    ]), arrays=[arr])
    pipe.execute()
    out = pipe.arrays[0]
    lab = np.zeros(len(arr), np.int64)
    cid = np.asarray(out["ClusterID"], np.int64)
    ok = (cid >= 0) & (np.asarray(out["HeightAboveGround"]) >= 2)
    lab[np.asarray(out["OrigIdx"], np.int64)[ok]] = cid[ok] + 1
    return lab


def main(method, plot, out):
    out = Path(out); out.mkdir(parents=True, exist_ok=True)
    las = laspy.read(plot)
    t0 = time.perf_counter()
    if method == "li2012_pdal":
        t1 = time.perf_counter()
        labels = li2012_pdal(las)
        np.asarray(labels, "<i4").tofile(out / "labels.bin")
        json.dump({"prep_s": 0.0, "method_s": time.perf_counter() - t1}, open(out / "inner.json", "w"))
        return
    x, y, h = normalise(las)
    grid = Grid(x, y)
    chm_raw = p2r(grid, x, y, h)
    chm_mean = focal_mean(chm_raw)
    t1 = time.perf_counter()
    crowns, tops_h = None, None
    if method == "faib_lmf":
        ti, tj = lmf(chm_mean, 5.0)
        tops_h = chm_raw[ti, tj]
    elif method in ("dalponte2016", "silva2016"):
        ti, tj = lmf(chm_mean, 5.0)
        crowns = dalponte(chm_mean, ti, tj) if method == "dalponte2016" else silva(chm_mean, ti, tj)
        tops_h = chm_mean[ti, tj]
    elif method in ("ft_small", "ft_ref", "ft_large"):
        slope = {"ft_small": 0.04, "ft_ref": 0.06, "ft_large": 0.10}[method]
        ti, tj = vwf(chm_raw, lambda v: v * slope + 0.5, 5.0)
        crowns = mcws(chm_raw, ti, tj, 2.0)
        tops_h = chm_raw[ti, tj]
    else:
        sys.exit(f"unknown method {method}")
    t2 = time.perf_counter()
    if crowns is not None:
        i, j = grid.cells(x, y)
        labels = crowns[i, j]
        labels[h < 2] = 0
        np.asarray(labels, "<i4").tofile(out / "labels.bin")
    cx, cy = grid.centre(ti, tj)
    with open(out / "tops.csv", "w") as f:
        f.write("id,x,y,h\n")
        for k, (a, b, c) in enumerate(zip(cx, cy, tops_h), 1):
            f.write(f"{k},{a},{b},{c}\n")
    json.dump({"method": method, "prep_s": t1 - t0, "method_s": t2 - t1}, open(out / "inner.json", "w"))


if __name__ == "__main__":
    main(*sys.argv[1:4])
