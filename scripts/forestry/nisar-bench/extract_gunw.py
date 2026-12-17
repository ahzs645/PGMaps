"""Cut a UTM box out of each GUNW in a list by range reads.
usage: extract_gunw.py LIST TRACK OUTDIR"""
import sys, os, re, numpy as np, h5py
sys.path.insert(0, os.path.dirname(__file__))
from rangefile import RangeFile
lst, track, out = sys.argv[1:4]
E0, E1, N0, N1 = 485000, 545000, 5950000, 6005000  # Prince George box, UTM 10N
os.makedirs(out, exist_ok=True)
rows = [l.split() for l in open(lst) if l.startswith(track)]
import time
pending = list(rows); waits = 0
while pending and waits < 40:
  r = pending.pop(0)
  url = r[-1]; name = url.rsplit('/', 1)[1]
  if True:
    dst = os.path.join(out, f"{r[1]}_{r[2]}_{name[-8:-3]}.npz")
    if os.path.exists(dst): continue
    try:
        f = RangeFile(url); h = h5py.File(f, 'r')
        g = h['science/LSAR/GUNW/grids/frequencyA']
        res = {}
        for k, step in (('unwrappedInterferogram', 80), ('wrappedInterferogram', 20)):
            x = g[k + '/xCoordinates'][:]; y = g[k + '/yCoordinates'][:]
            ci = np.where((x >= E0) & (x < E1))[0]; ri = np.where((y <= N1) & (y > N0))[0]
            if len(ci) == 0 or len(ri) == 0: raise RuntimeError('box not in frame')
            sl = (slice(ri[0], ri[-1] + 1), slice(ci[0], ci[-1] + 1))
            res[k[:3] + '_x0'] = x[ci[0]]; res[k[:3] + '_y0'] = y[ri[0]]
            if k == 'unwrappedInterferogram':
                for d in ('unwrappedPhase', 'coherenceMagnitude', 'connectedComponents', 'ionospherePhaseScreen'):
                    res[d] = g[k + '/HH/' + d][sl]
            else:
                res['coh20'] = g[k + '/HH/coherenceMagnitude'][sl]
        np.savez_compressed(dst, **res)
        print(dst, 'MB fetched', round(f.fetched / 1e6), flush=True)
    except Exception as e:
        print(time.strftime('%H:%M'), 'FAIL', name[-60:], repr(e)[:80], 'cookies', len(RangeFile.session.cookies), flush=True)
        pending.append(r); waits += 1; time.sleep(180)
