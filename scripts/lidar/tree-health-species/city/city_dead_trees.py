"""Dead trees over whole City tiles: DTE-aerial on the 2020 and 2023 photos, scored on every LiDAR crown at least 10 m tall.

    python city_dead_trees.py TILE...     (needs index.json from get_inventory.py)

About 3-4 minutes a tile for both years on 4 Intel cores with AMX, 8 GB of memory, ~850 MB downloaded and ~40 MB kept a tile.
Restart it freely: finished steps are skipped. Writes, in citydead/:
  TILE_crowns.npz       crown numbers and canopy height on a 0.5 m grid (October 2023 LiDAR), treetops
  TILE_photoYEAR.jpg    the photo at 10 cm; TILE_nirYEAR.jpg its near infrared
  TILE_shiftYEAR.npz    how far the photo sits from the LiDAR, m east and south, every 25 m
  TILE_maskYEAR.png     pixels DTE-aerial calls dead, in the photo's own position
  TILE_dead.npz         one row per crown: x, y, height, area, dead2020, dead2023 (share of the crown mapped as dead)
A share over 0.5 means dead. Crowns cut by the tile's edge are left out.

A few of the City's 2023 photos are cut short at the source (508259699, 508259721). Such a year is marked TILE_noneYEAR and
its shares are left empty.

Two things that halved the dead trees found: giving the model a JPEG of the photo, even at quality 95, and one shift for
each 150 m block. The photos' offset changes by up to 4 m in a few hundred metres, more than a crown's radius.
"""

import sys
import time
from multiprocessing import Pool

import numpy as np
import rasterio
from PIL import Image
from scipy.ndimage import gaussian_filter, median_filter, zoom

from city_crowns import border, read_points
from common import PIXEL, TILE, WORK, bounds, city_file
from species_features import outline, shaded

Image.MAX_IMAGE_PIXELS = None
OUT = WORK / "citydead"
OUT.mkdir(exist_ok=True)
YEARS = (2020, 2023)
CELL, SIZE = 0.1, TILE * 10  # DTE-aerial's pixel, m, and a tile's width in them
STEP, VIEW, REACH = 50, 120, 18  # cells of 0.5 m: a shift every 25 m, from the 60 m round it, up to 9 m


def write(path, how):
    part = path.with_name("part_" + path.name)
    how(part)
    part.rename(path)


def crowns(tile):
    out = OUT / f"{tile}_crowns.npz"
    if not out.exists():
        with city_file("lidar", 2023, tile) as path:
            canopy, marks, tops, height = outline(read_points(path, np.array(bounds(tile))))
        data = dict(L=marks.astype(np.uint32), C=canopy.astype(np.float16), tops=tops, height=height.astype(np.float32))
        write(out, lambda p: np.savez_compressed(p, **data))


def photo(tile, year):
    """The photo at 10 cm in tile position (nearest pixel, as in find_dead_trees.py). The model needs it uncompressed."""
    raw = OUT / f"{tile}_raw{year}.npy"
    none = OUT / f"{tile}_none{year}"
    if raw.exists() or none.exists() or (OUT / f"{tile}_mask{year}.png").exists():
        return
    x0, _, _, y1 = bounds(tile)
    with city_file("photo", year, tile) as path:
        try:
            with rasterio.open(path) as s:
                a, t = s.read(), s.transform
        except rasterio.errors.RasterioIOError as e:
            none.write_text(repr(e))
            return
    at = (np.arange(SIZE) + 0.5) * CELL
    i, j = ((t.f - y1 + at) / PIXEL).astype(int), ((x0 + at - t.c) / PIXEL).astype(int)
    a = a[:, i.clip(0, a.shape[1] - 1)][:, :, j.clip(0, a.shape[2] - 1)]
    save = lambda b, q: lambda p: Image.fromarray(b).save(p, "JPEG", quality=q)
    write(OUT / f"{tile}_photo{year}.jpg", save(a[:3].transpose(1, 2, 0), 90))
    write(OUT / f"{tile}_nir{year}.jpg", save(a[3], 80))
    write(raw, lambda p: np.save(p, a[:3]))


def standard(a):
    return (a - a.mean()) / (a.std() + 1e-6)


def level(a):
    """Light and contrast evened out over about 40 m."""
    a = a - gaussian_filter(a, 20)
    return a / np.sqrt(gaussian_filter(a * a, 20) + 1e-3)


def align(tile, year):
    out = OUT / f"{tile}_shift{year}.npz"
    if out.exists() or (OUT / f"{tile}_none{year}").exists():
        return
    canopy = np.load(OUT / f"{tile}_crowns.npz")["C"].astype(np.float32)
    grey = np.asarray(Image.open(OUT / f"{tile}_photo{year}.jpg")).mean(2, dtype=np.float32)
    grey = gaussian_filter(grey.reshape(TILE * 2, 5, TILE * 2, 5).mean((1, 3)), 0.45)
    n, m, steps = TILE * 2, 20, range(-16, 17, 4)
    best = None
    for lit in shaded(canopy):  # the sun position that looks most like the photo, at a coarse shift
        c = standard(lit[m : n - m : 2, m : n - m : 2])
        match = max(
            float((c * standard(grey[m + dy : n - m + dy : 2, m + dx : n - m + dx : 2])).mean())
            for dy in steps
            for dx in steps
        )
        if best is None or match > best[0]:
            best = match, level(lit)
    grey = level(grey)
    size, half = VIEW + 2 * REACH, VIEW // 2 + REACH
    lit, grey = np.pad(best[1], half), np.pad(grey, half)
    soft = np.outer(np.hanning(VIEW + 2)[1:-1], np.hanning(VIEW + 2)[1:-1])
    spots = range(STEP // 2, n, STEP)
    match = np.zeros((len(spots), len(spots), 2 * REACH + 1, 2 * REACH + 1), np.float32)
    for a, i in enumerate(spots):  # cross-correlation by Fourier transform, all shifts at once
        small = np.stack([lit[i + REACH :, j + REACH :][:VIEW, :VIEW] * soft for j in spots])
        large = np.stack([grey[i:, j:][:size, :size] for j in spots])
        both = np.conj(np.fft.rfft2(small, (size, size))) * np.fft.rfft2(large)
        match[a] = np.fft.irfft2(both, (size, size))[:, : 2 * REACH + 1, : 2 * REACH + 1] / soft.sum()
    match = gaussian_filter(match, (0, 0, 1, 1))
    k = match.reshape(len(spots), len(spots), -1).argmax(-1)
    dy, dx = (median_filter((v - REACH) / 2, 3) for v in np.unravel_index(k, match.shape[2:]))
    write(out, lambda p: np.savez(p, east=dx, south=dy, match=match.max((2, 3))))


def prepare(tile):
    start = time.time()
    try:
        if not (OUT / f"{tile}_dead.npz").exists():
            crowns(tile)
            for y in YEARS:
                photo(tile, y)
                align(tile, y)
        return tile, round(time.time() - start)
    except Exception as e:
        return tile, "FAILED " + repr(e)[:200]


def dead_mask(model, tile, year):
    from photo_models import run_dte_fast

    out = OUT / f"{tile}_mask{year}.png"
    if out.exists() or (OUT / f"{tile}_none{year}").exists():
        return
    raw = OUT / f"{tile}_raw{year}.npy"
    rgb = np.load(raw)
    mask = np.zeros((SIZE, SIZE), bool)
    starts = np.linspace(0, SIZE - 1024, 9).astype(int)  # squares overlap by 21 m; each keeps its middle
    cut = [0, *(starts[1:] + starts[:-1] + 1024) // 2, SIZE]
    for a, i in enumerate(starts):
        for b, j in enumerate(starts):
            dead = run_dte_fast(model, rgb[:, i : i + 1024, j : j + 1024]).argmax(0) == 2
            rows, cols = slice(cut[a], cut[a + 1]), slice(cut[b], cut[b + 1])
            mask[rows, cols] = dead[rows.start - i : rows.stop - i, cols.start - j : cols.stop - j]
    write(out, lambda p: Image.fromarray(mask).save(p, "PNG"))
    raw.unlink()


def score(tile):
    z = np.load(OUT / f"{tile}_crowns.npz")
    L, tops, height = z["L"].astype(int), z["tops"], z["height"]
    count = len(height)
    area = np.bincount(L.ravel(), minlength=count) * 0.25
    whole = np.ones(count, bool)
    whole[border(L)] = False
    use = np.nonzero(whole & (height >= 10) & (area >= 4))[0]
    use = use[use > 0]
    fine = np.arange(SIZE) // 5
    share = []
    for y in YEARS:
        if (OUT / f"{tile}_none{y}").exists():
            share.append(np.full(len(use), np.nan))
            continue
        mask = np.asarray(Image.open(OUT / f"{tile}_mask{y}.png"))
        z = np.load(OUT / f"{tile}_shift{y}.npz")
        full = lambda a: zoom(a, TILE * 2 / len(a), order=1, mode="nearest", grid_mode=True)
        shift = np.stack([full(z[v])[tuple(tops.T)] for v in ("east", "south")], 1)  # a crown moves as one
        shift = np.round(shift * 10).astype(int)
        hit, seen = np.zeros(count), np.zeros(count)
        for r in range(0, SIZE, 500):
            row = np.arange(r, r + 500)
            lab = L[fine[row]][:, fine]
            i, j = np.nonzero(lab)
            k = lab[i, j]
            u, v = row[i] + shift[k, 1], j + shift[k, 0]
            ok = (u >= 0) & (v >= 0) & (u < SIZE) & (v < SIZE)
            seen += np.bincount(k[ok], minlength=count)
            hit += np.bincount(k[ok], mask[u[ok], v[ok]], minlength=count)
        s = hit / np.maximum(seen, 1)
        s[seen < area * 100 * 0.6] = np.nan  # shifted off the photo
        share.append(s[use])
    x0, _, _, y1 = bounds(tile)
    rows = dict(k=use, x=x0 + (tops[use, 1] + 0.5) / 2, y=y1 - (tops[use, 0] + 0.5) / 2, height=height[use], area=area[use])
    rows |= {f"dead{y}": s for y, s in zip(YEARS, share)}
    write(OUT / f"{tile}_dead.npz", lambda p: np.savez_compressed(p, **rows))
    return len(use), *(float(np.mean(s[np.isfinite(s)] > 0.5)) if np.isfinite(s).any() else np.nan for s in share)


if __name__ == "__main__":
    tiles = [t for t in dict.fromkeys(sys.argv[1:]) if not (OUT / f"{t}_dead.npz").exists()]
    failed, model, waiting, todo = 0, None, [], iter(tiles)
    with Pool(2) as pool:
        for n in range(1, len(tiles) + 1):
            while len(waiting) < 3 and (t := next(todo, None)):  # stay a little ahead: photos waiting take 340 MB a tile
                waiting.append(pool.apply_async(prepare, (t,)))
            tile, took = waiting.pop(0).get()
            if isinstance(took, str):
                print(n, tile, took, flush=True)
                failed += 1
                continue
            if model is None:
                from photo_models import load_dte_fast

                model = load_dte_fast()
            start = time.time()
            for y in YEARS:
                dead_mask(model, tile, y)
            found = score(tile)
            print(
                f"{n} of {len(tiles)}  {tile}: {found[0]} crowns, dead {found[1]:.1%} in 2020, {found[2]:.1%} in 2023"
                f"  ({took} s to prepare, {time.time() - start:.0f} s to map)",
                flush=True,
            )
    raise SystemExit(bool(failed))
