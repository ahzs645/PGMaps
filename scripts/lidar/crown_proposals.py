"""Survey-specific review suggestions. Input XY is centred in metres, Z is height above ground."""

import numpy as np
from scipy import ndimage, spatial


def reciprocal(a, b, radius):
    """Spatial agreement does not establish identity across flights."""
    if not len(a) or not len(b):
        return
    distance, forward = spatial.cKDTree(b).query(a)
    reverse = spatial.cKDTree(a).query(b)[1]
    for i, j in enumerate(forward):
        if distance[i] <= radius and reverse[j] == i:
            yield i, int(j)


def _maxima(grid, minimum, size):
    row, col = np.where((grid == ndimage.maximum_filter(grid, 5)) & (grid >= minimum))
    return np.column_stack(((col + .5 - size) / 2, (row + .5 - size) / 2, grid[row, col]))


def _tops(points, halves, index, baseline, size):
    peaks = []
    for half in (0, 1):
        grid = np.zeros((2 * size, 2 * size))
        x, y, h = points[halves == half].T
        np.maximum.at(grid, ((2*y+size).astype(int), (2*x+size).astype(int)), h)
        peaks.append(_maxima(ndimage.gaussian_filter(ndimage.rank_filter(grid, -3, size=3), .7), 8, size))
    a, b = peaks
    for i, j in reciprocal(a[:, :2], b[:, :2], 1):
        x, y, height = (a[i] + b[j]) / 2
        if abs(a[i, 2] - b[j, 2]) > 2 or max(abs(x), abs(y)) >= size/2 - 3:
            continue
        if baseline.query([x, y])[0] < 2:
            continue
        near = np.array(index.query_ball_point([x, y], 1), dtype=int)
        bands = [np.histogram(points[near[halves[near] == k], 2], [1, 3, 5, 7, 9])[0] for k in (0, 1)]
        yield dict(kind="top", x=x, y=y, height=round(float(height), 1),
                   bands=int(np.all(np.array(bands) > 0, axis=0).sum()), repeats=0)


def _columns(points, halves, known, size):
    """No height estimate from low returns. A reviewer must supply one before adding a tree."""
    low = (points[:, 2] >= 1) & (points[:, 2] < 7)
    cloud, groups = points[low], halves[low]
    index = spatial.cKDTree(cloud[:, :2])
    occupied = np.zeros((6, 2*size, 2*size), bool)
    x, y = (2*cloud[:, :2] + size).astype(int).T
    occupied[cloud[:, 2].astype(int)-1, y, x] = True
    weights = ndimage.gaussian_filter(occupied.sum(0).astype(float), .6)
    for x, y, _ in _maxima(weights, 1e-9, size):
        if max(abs(x), abs(y)) >= size/2 - 3 or known.query([x, y])[0] < 1.5:
            continue
        near = np.array(index.query_ball_point([x, y], .45), dtype=int)
        if len(near) < 8 or len(near) < .4 * len(index.query_ball_point([x, y], .9)):
            continue
        bands = min(len(np.unique(cloud[near[groups[near] == k], 2].astype(int))) for k in (0, 1))
        if bands >= 4:
            yield dict(kind="column", x=x, y=y, height=None, bands=bands, count=len(near))


def locations(rows):
    return np.array([(r["x"], r["y"]) for r in rows]).reshape(-1, 2)


def proposals(points, pulse, centres, size, draw):
    """Use the complete survey. Timestamp groups hold all returns of a pulse together."""
    n = int(pulse.max()) + 1
    within = np.max(abs(points[:, :2]), axis=1) < size/2
    points, pulse = points[within], pulse[within]
    index = spatial.cKDTree(points[:, :2])
    baseline = spatial.cKDTree(np.array(centres).reshape(-1, 2))
    half = np.random.default_rng(13017).integers(0, 2, n)[pulse]
    tops = list(_tops(points, half, index, baseline, size))
    xy = locations(tops)
    known = spatial.cKDTree(np.concatenate([baseline.data, xy]))
    columns = list(_columns(points, half, known, size))
    for seed in range(85000, 85010):
        rng = np.random.default_rng(seed)
        selected = rng.choice(n, draw, replace=False)
        groups = np.full(n, 2, dtype=np.int8)
        groups[selected] = rng.integers(0, 2, draw)
        again = list(_tops(points, groups[pulse], index, baseline, size))
        for i, j in reciprocal(xy, locations(again), 1.5):
            if again[j]["bands"] >= 3:
                tops[i]["repeats"] += 1
    return tops + columns
