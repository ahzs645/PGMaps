"""Cumulative displacement over a chain of consecutive 12-day pairs, with a
per-pair fit of (quadratic ramp + height) removed, then a 2 km local anomaly.
usage: NISAR_WORK=DIR stack2.py STACKDIR END_DATE(yyyymmdd, last secondary date to include)"""
import sys, glob, os, json, numpy as np
from scipy import ndimage
LAM = 299792458 / 1239e6
N = os.environ['NISAR_WORK']  # folder holding lc/ and truth/ (see README)
d80 = np.load(f'{N}/lc/dem80.npz'); h80, slope80 = d80['dem'], d80['slope']
H, W = slope80.shape; E0, N1 = 485000, 6005000
yy, xx = np.mgrid[0:H, 0:W].astype(np.float64) / 100
def on80(a, x0, y0):
    out = np.full((H, W), np.nan, np.float64)
    c0 = int(round((x0 - (E0 + 40)) / 80)); r0 = int(round(((N1 - 40) - y0) / 80)); h, w = a.shape
    rs, cs = max(0, r0), max(0, c0); re, ce = min(H, r0 + h), min(W, c0 + w)
    out[rs:re, cs:ce] = a[rs - r0:re - r0, cs - c0:ce - c0]; return out
sdir, end = sys.argv[1], sys.argv[2]
files = [f for f in sorted(glob.glob(sdir + '/*.npz')) if os.path.basename(f).split('_')[1] <= end]
# one file per pair (drop reprocessed duplicates: keep the last name)
bypair = {}
for f in files: bypair[tuple(os.path.basename(f).split('_')[:2])] = f
pairs = sorted(bypair)
chain_ok = all(pairs[i][1] == pairs[i + 1][0] for i in range(len(pairs) - 1))
cum = np.zeros((H, W)); valid = np.ones((H, W), bool); log = []
for p in pairs:
    z = np.load(bypair[p])
    ph = z['unwrappedPhase'].astype(np.float64) - np.nan_to_num(z['ionospherePhaseScreen'])
    coh = z['coherenceMagnitude']; cc = z['connectedComponents']
    vals, cnt = np.unique(cc[cc > 0], return_counts=True); big = vals[np.argmax(cnt)]
    ok = (cc == big) & (coh >= 0.3) & np.isfinite(ph)
    d = on80(np.where(ok, ph, np.nan), z['unw_x0'], z['unw_y0']) * LAM / (4 * np.pi) * 1000
    fit = np.isfinite(d) & (slope80 < 8)
    A = np.stack([np.ones(fit.sum()), xx[fit], yy[fit], xx[fit] ** 2, yy[fit] ** 2, xx[fit] * yy[fit], h80[fit] / 1000], 1)
    c, *_ = np.linalg.lstsq(A, d[fit], rcond=None)
    model = c[0] + c[1] * xx + c[2] * yy + c[3] * xx ** 2 + c[4] * yy ** 2 + c[5] * xx * yy + c[6] * h80 / 1000
    d = d - model
    log.append(dict(pair=p, valid=float(np.isfinite(d).mean()), height_mm_per_km=float(c[6]), resid_flat_mm=float(np.nanstd(d[fit]))))
    valid &= np.isfinite(d); cum = cum + np.nan_to_num(d)
cum[~valid] = np.nan
days = (np.datetime64(f'{pairs[-1][1][:4]}-{pairs[-1][1][4:6]}-{pairs[-1][1][6:]}') - np.datetime64(f'{pairs[0][0][:4]}-{pairs[0][0][4:6]}-{pairs[0][0][6:]}')).astype(int)
# local anomaly: minus the 2 km median of the surroundings
filled = np.where(valid, cum, np.nanmedian(cum))
bg = ndimage.median_filter(filled, size=25)
anom = np.where(valid, cum - bg, np.nan)
np.savez_compressed(f'{sdir}_cum_{end}.npz', cum=cum, anom=anom, valid=valid, days=days)
print(json.dumps(dict(stack=os.path.basename(sdir), pairs=len(pairs), chain=chain_ok, span=f'{pairs[0][0]}..{pairs[-1][1]}', days=int(days), valid=float(valid.mean()), anom_sd_flat=float(np.nanstd(anom[slope80 < 3])), log=log), default=str, indent=0))
