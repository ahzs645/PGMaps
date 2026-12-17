"""Per-pair coherence by land cover and the noise left on flat ground.
usage: NISAR_WORK=DIR pair_summary.py STACKDIR [STACKDIR...]"""
import sys, glob, os, json, numpy as np, datetime as dt
from scipy import ndimage
LAM = 299792458 / 1239e6  # m
N = os.environ['NISAR_WORK']
wc20 = np.load(f'{N}/lc/wc20.npy')
d80 = np.load(f'{N}/lc/dem80.npz'); slope80 = d80['slope']
E0, N1 = 485000, 6005000

def on80(a, x0, y0):
    """place an 80 m array (centres x0,y0) on the 80 m box grid with edges at E0,N1 (nearest)"""
    H, W = slope80.shape; out = np.full((H, W), np.nan, np.float32)
    c0 = int(round((x0 - (E0 + 40)) / 80)); r0 = int(round(((N1 - 40) - y0) / 80))
    h, w = a.shape
    rs, cs = max(0, r0), max(0, c0); re, ce = min(H, r0 + h), min(W, c0 + w)
    out[rs:re, cs:ce] = a[rs - r0:re - r0, cs - c0:ce - c0]
    return out

# forest share of each 80 m cell from 20 m WorldCover
wc20 = wc20[:slope80.shape[0] * 4, :slope80.shape[1] * 4]
forest80 = (wc20 == 10).reshape(slope80.shape[0], 4, slope80.shape[1], 4).mean((1, 3))
water80 = (wc20 == 80).reshape(slope80.shape[0], 4, slope80.shape[1], 4).mean((1, 3))
open80 = np.isin(wc20, (30, 40)).reshape(slope80.shape[0], 4, slope80.shape[1], 4).mean((1, 3))
built80 = (wc20 == 50).reshape(slope80.shape[0], 4, slope80.shape[1], 4).mean((1, 3))
yy, xx = np.mgrid[0:slope80.shape[0], 0:slope80.shape[1]].astype(np.float32)

results = {}
for sdir in sys.argv[1:]:
    files = sorted(glob.glob(sdir + '/*.npz'))
    rates, cohs, meta = [], [], []
    for f in files:
        z = np.load(f); b = os.path.basename(f).split('_')
        t0, t1 = dt.date.fromisoformat(b[0][:4] + '-' + b[0][4:6] + '-' + b[0][6:]), dt.date.fromisoformat(b[1][:4] + '-' + b[1][4:6] + '-' + b[1][6:])
        days = (t1 - t0).days
        ph = z['unwrappedPhase'].astype(np.float64) - np.nan_to_num(z['ionospherePhaseScreen'])
        coh = z['coherenceMagnitude']; cc = z['connectedComponents']
        # keep the largest connected component in the box
        vals, cnt = np.unique(cc[cc > 0], return_counts=True)
        if len(vals) == 0: continue
        big = vals[np.argmax(cnt)]
        ok = (cc == big) & (coh >= 0.3) & np.isfinite(ph)
        ph = on80(np.where(ok, ph, np.nan), z['unw_x0'], z['unw_y0'])
        coh = on80(coh, z['unw_x0'], z['unw_y0'])
        # displacement in mm, towards the satellite positive (NISAR phase convention checked by sign of rate on known slopes below)
        d = ph * LAM / (4 * np.pi) * 1000
        # remove a quadratic trend fitted on flat, open/built, stable-looking ground
        ref = np.isfinite(d) & (slope80 < 3) & (water80 < 0.1)
        if ref.sum() < 500: continue
        A = np.stack([np.ones(ref.sum()), xx[ref], yy[ref], xx[ref] ** 2, yy[ref] ** 2, xx[ref] * yy[ref]], 1)
        c, *_ = np.linalg.lstsq(A, d[ref], rcond=None)
        full = c[0] + c[1] * xx + c[2] * yy + c[3] * xx ** 2 + c[4] * yy ** 2 + c[5] * xx * yy
        d = d - full
        rates.append(d / days * 365.25); cohs.append(coh)
        meta.append(dict(pair=f'{t0}..{t1}', days=days, valid=float(np.isfinite(d).mean()),
                         coh_forest=float(np.nanmedian(coh[forest80 > 0.9])), coh_open=float(np.nanmedian(coh[open80 > 0.9])),
                         coh_built=float(np.nanmedian(coh[built80 > 0.6])),
                         resid_mm=float(np.nanstd(d[ref]))))
    R = np.array(rates); C = np.array(cohs)
    n = np.isfinite(R).sum(0)
    mean = np.nanmean(R, 0); sd = np.nanstd(R, 0)
    t = mean / (sd / np.sqrt(np.maximum(n - 1, 1)))
    np.savez_compressed(sdir + '_velocity.npz', mean=mean, sd=sd, n=n, t=t, cohmed=np.nanmedian(C, 0))
    results[sdir] = dict(pairs=meta, n_pairs=len(R))
    print(os.path.basename(sdir), len(R), 'pairs')
    for m in meta: print('  ', m)
json.dump(results, open(sys.argv[1] + '_summary.json', 'w'), indent=1)
