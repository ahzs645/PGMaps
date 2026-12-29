"""Heat maps of where the access model's bytes sit, from model_contents.py's rows.npz. Writes results/density.png
and results/density.json (the 20 watershed groups holding the most bytes)."""
import json, sqlite3
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.colors import LogNorm
from common import path, save

r = np.load(path('model', 'rows.npz'))
x, y, gb, nv = r['x'], r['y'], r['geom_bytes'].astype('f8'), r['vertices']
if 'unmodelled' in r:
    un = r['unmodelled']
else:
    db = sqlite3.connect(f"file:{path('gpkg', 'freshwater_fish_habitat_accessibility_MODEL.gpkg')}?mode=ro", uri=True)
    un = np.fromiter((v for (v,) in db.execute(
        'select model_access_salmon is null and model_access_steelhead is null from model_access')), 'bool')
    np.savez_compressed(path('model', 'rows.npz'), **{k: r[k] for k in r.files}, unmodelled=un)
CELL = 10_000
ex = [np.floor(x.min() / CELL) * CELL, np.ceil(x.max() / CELL) * CELL, np.floor(y.min() / CELL) * CELL,
      np.ceil(y.max() / CELL) * CELL]
bins = [np.arange(ex[0], ex[1] + CELL, CELL), np.arange(ex[2], ex[3] + CELL, CELL)]
mb, _, _ = np.histogram2d(x, y, bins, weights=gb / 1e6)
pieces, _, _ = np.histogram2d(x, y, bins)
un_mb, _, _ = np.histogram2d(x[un], y[un], bins, weights=gb[un] / 1e6)
verts, _, _ = np.histogram2d(x, y, bins, weights=nv)
test = [float(v) for v in open(path('data', 'bbox3005.txt')).read().replace(',', ' ').split()[:4]]

fig, ax = plt.subplots(1, 3, figsize=(17, 6.4), constrained_layout=True)
panels = [
    (np.where(mb > 0, mb, np.nan), 'Line-shape megabytes per 10 km cell', 'MB', LogNorm(0.05, mb.max())),
    (np.where(pieces > 0, verts / np.maximum(pieces, 1), np.nan), 'Vertices per stream piece (cell mean)',
     'vertices', LogNorm(5, 200)),
    (np.where(mb > 0, un_mb / np.maximum(mb, 1e-9), np.nan), 'Share of the cell\'s bytes with no access value',
     'share', None),
]
for a, (grid, title, unit, norm) in zip(ax, panels):
    im = a.imshow(grid.T, origin='lower', extent=ex, cmap='magma' if norm else 'viridis', norm=norm,
                  vmin=None if norm else 0, vmax=None if norm else 1, interpolation='nearest')
    a.add_patch(plt.Rectangle((test[0], test[1]), test[2] - test[0], test[3] - test[1], fill=False, ec='cyan', lw=1.4))
    a.set_title(title)
    a.set_xticks([]), a.set_yticks([])
    a.set_aspect('equal')
    fig.colorbar(im, ax=a, shrink=0.7, label=unit)
fig.suptitle(f'Freshwater Fish Habitat Accessibility Model: {len(gb):,} stream pieces, {gb.sum() / 1e9:.2f} GB of line '
             f'shapes (BC Albers, 10 km cells; cyan box = Prince George test area)')
fig.savefig(path('results', 'density.png'), dpi=110)

names = r['group_names']
g = r['group']
per = sorted(((names[i], float(gb[g == i].sum()), int((g == i).sum()), float(gb[(g == i) & un].sum()))
              for i in range(len(names))), key=lambda t: -t[1])
total = gb.sum()
top = [{'group': n, 'mb': round(b / 1e6), 'share': round(b / total, 4), 'pieces': p, 'unmodelled_mb': round(u / 1e6)}
       for n, b, p, u in per[:20]]
occ = np.sort(mb[mb > 0])[::-1]
summary = {
    'cells_with_streams': int((mb > 0).sum()),
    'bytes_in_densest_10pct_cells': float(occ[:len(occ) // 10].sum() / occ.sum()),
    'median_cell_mb': float(np.median(occ)),
    'max_cell_mb': float(occ[0]),
    'unmodelled_share': float(gb[un].sum() / total),
    'top_groups': top,
}
save(summary, 'results', 'density.json')
print(json.dumps({k: v for k, v in summary.items() if k != 'top_groups'}, indent=1))
for t in top[:12]:
    print(t)
