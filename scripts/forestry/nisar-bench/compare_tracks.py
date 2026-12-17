"""What the stacked ground movement shows: wetlands, harvest, the two passes'
agreement and the detection limit for slide-sized patches.
usage: compare_tracks.py WORK DESC_CUM.npz ASC_CUM.npz"""
import sys, json, numpy as np
from scipy import ndimage
from rasterio.features import rasterize
from rasterio.transform import from_origin
W, fa, fb = sys.argv[1:4]
H, Wd = 687, 750; tr = from_origin(485000, 6005000, 80, 80)
ras = lambda feats, val=lambda f: 1, dtype='uint8': rasterize([(f['geometry'], val(f)) for f in feats if f['geometry']], out_shape=(H, Wd), transform=tr, fill=0, dtype=dtype)
wet = ras(json.load(open(f'{W}/truth/wetlands.json'))['features']) > 0
yr = ras(json.load(open(f'{W}/truth/ccb.json'))['features'], lambda f: int(f['properties']['HARVEST_START_YEAR_CALENDAR']), 'uint16')
slope = np.load(f'{W}/lc/dem80.npz')['slope']; t = np.load(f'{W}/truth/truth80.npz')
rate = lambda z: z['anom'] / int(z['days']) * 365.25
a, b = np.load(fa), np.load(fb); ra, rb = rate(a), rate(b)
def stats(r, v, m, name):
    x = np.abs(r[m & v]); print(f'  {name:34s} cells {int((m & v).sum()):6d}  median {np.median(x):5.1f}  share >60 mm/yr {np.mean(x > 60):.3f}')
for lab, r, v in (('descending', ra, a['valid']), ('ascending', rb, b['valid'])):
    print(lab, f'({int(np.load(fa if lab == "descending" else fb)["days"])} days)')
    stats(r, v, wet, 'mapped wetland'); stats(r, v, ~ndimage.binary_dilation(wet, iterations=2), 'not within 160 m of a wetland')
    stats(r, v, (yr >= 2023) & ~wet, 'cut 2023-2025'); stats(r, v, (t['F'] > 0) | (t['R'] > 0), 'mapped slow/rapid mass movement')
    stats(r, v, (slope >= 15) & ~wet, 'steep (>=15 deg), not wetland')
    print('  wetland share positive: %.2f' % np.mean(r[v & wet] > 0))
v = a['valid'] & b['valid']; print('both passes, overlap cells', int(v.sum()))
for name, m in (('wetlands', wet), ('not wetland', ~wet), ('steep, not wetland', ~wet & (slope >= 15)), ('mapped F/R', (t['F'] > 0) | (t['R'] > 0))):
    x, y = ra[m & v], rb[m & v]; ok = (np.abs(x) < 300) & (np.abs(y) < 300)
    print(f'  {name:20s} n={ok.sum():6d}  r={np.corrcoef(x[ok], y[ok])[0, 1]:.2f}')
for name, m in (('outside wetlands', ~wet), ('in wetlands', wet)):
    sa = (np.abs(ra) > 60) & v & m; sb = (np.abs(rb) > 60) & v & m
    print(f'  strong (>60 mm/yr) {name}: both {(sa & sb).sum()}, by chance {sa.sum() * sb.sum() / (v & m).sum():.0f}')
far = ~ndimage.binary_dilation(wet, iterations=4)
for lab, r, vv in (('descending', ra, a['valid'] & far), ('ascending', rb, b['valid'] & far)):
    for k in (1, 5, 9):
        num = ndimage.uniform_filter(np.where(vv, r, 0), k); den = ndimage.uniform_filter(vv.astype(float), k); m = den > 0.99
        print(f'  {lab} {k * 80} m patch: 95th percentile |rate| {np.percentile(np.abs(num[m] / den[m]), 95):.0f} mm/yr')
