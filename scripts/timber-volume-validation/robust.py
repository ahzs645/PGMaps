import os
import json, math, numpy as np
S = os.environ.get('WORK', 'work')
d = json.load(open(f'{S}/vexp/analysis.json')); rows = d['rows']
P = {p['site']: p for p in json.load(open(f'{S}/vexp/plots_all.json'))}
COAST = {'Arrowsmith TSA', 'North Island TSA', 'Sunshine Coast TSA', 'Pacific TSA', 'GBR South TSA'}
def run(rows, feat, label, groups=None):
    A = np.array([feat(r) for r in rows]); y = np.array([r['obs125'] for r in rows])
    g = groups or [r['tsa'] for r in rows]; pred = np.zeros(len(rows))
    for k in set(g):
        t = np.array([x == k for x in g]); b, *_ = np.linalg.lstsq(A[~t], y[~t], rcond=None); pred[t] = np.maximum(0, A[t] @ b)
    e = pred - y; b, *_ = np.linalg.lstsq(A, y, rcond=None)
    print(f"{label:58s} n={len(y):3d} bias {e.mean():+6.1f} RMSE {math.sqrt((e**2).mean()):6.1f} ({math.sqrt((e**2).mean())/y.mean()*100:3.0f}%) R² {1-(e**2).sum()/((y-y.mean())**2).sum():.2f}  coef {[round(x,2) for x in b]}")
def vri(rows, label):
    # A treed stand without a published value is missing, never zero (as in analyse.py).
    rows = [r for r in rows if not (r['treed'] and r['vri125'] is None)]
    y = np.array([r['obs125'] for r in rows]); v = np.array([r['vri125'] if r['treed'] else 0 for r in rows]); e = v - y
    print(f"{label:58s} n={len(y):3d} bias {e.mean():+6.1f} RMSE {math.sqrt((e**2).mean()):6.1f} ({math.sqrt((e**2).mean())/y.mean()*100:3.0f}%) R² {1-(e**2).sum()/((y-y.mean())**2).sum():.2f}")
simple = lambda r: [r['p95'] * r['cover']]
simple2 = lambda r: [1, r['p95'] * r['cover']]
full = lambda r: [1, r['p95'], r['p95']*r['cover'], r['cover'], r['std']]
print('All plots, leave-one-TSA-out:'); run(rows, simple, 'LiDAR: b·p95·cover'); run(rows, simple2, 'LiDAR: a + b·p95·cover'); run(rows, full, 'LiDAR: full'); vri(rows, 'VRI 12.5')
inl = [r for r in rows if r['tsa'] not in COAST]
print('Interior plots only:'); run(inl, simple, 'LiDAR: b·p95·cover'); run(inl, full, 'LiDAR: full'); vri(inl, 'VRI 12.5')
rec = [r for r in rows if r['gap'] >= -6]
print('Measured within 6 years before to 2 after the flight:'); run(rec, simple, 'LiDAR: b·p95·cover'); run(rec, full, 'LiDAR: full'); vri(rec, 'VRI 12.5')
# single cell
one = []
for r in rows:
    m = P[r['site']]['csm1']
    if m.get('chm_p95') is None or math.isnan(m['chm_p95']): continue
    one.append(dict(r, p95=m['chm_p95'], cover=1-m['cov_gap'], std=m['chm_std']))
print('Single 20 m cell instead of 3×3:'); run(one, simple, 'LiDAR: b·p95·cover'); run(one, full, 'LiDAR: full')
