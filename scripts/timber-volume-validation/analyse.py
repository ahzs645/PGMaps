import os
import json, math, collections
import numpy as np
S = os.environ.get('WORK', 'work')
P = json.load(open(f'{S}/vexp/plots_all.json'))
def num(v):
    try: return float(v) if v is not None else None
    except: return None
rows, dropped = [], collections.Counter()
for p in P:
    v = p['vri'] or {}
    hy = str(v.get('HARVEST_DATE') or '')[:4]
    if hy and int(hy) >= p['meas_yr'] - 1: dropped['VRI harvest year at or after the year before measurement'] += 1; continue
    m = p['csm9'] if not math.isnan(p['csm9'].get('chm_p95', float('nan'))) else p['csm1']
    if m.get('chm_p95') is None or math.isnan(m['chm_p95']): dropped['no LiDAR metrics'] += 1; continue
    rows.append(dict(site=p['site'], tsa=p['tsa'], est=p['est'], gap=p['gap'], meas=p['meas_yr'],
        obs125=p['ntwb125'], obs175=p['ntwb175'] or 0, dead175=p['dead_ntwb175'] or 0, wsv125=p['wsv125'],
        vri125=num(v.get('LIVE_STAND_VOLUME_125')), vri175=num(v.get('LIVE_STAND_VOLUME_175')), vdead175=num(v.get('DEAD_STAND_VOLUME_175')) or 0,
        vage=num(v.get('PROJ_AGE_1')), treed=v.get('BCLCS_LEVEL_2') == 'T', proj=str(v.get('PROJECTED_DATE'))[:4], spp=v.get('SPECIES_CD_1'),
        cci=p['cci'], p95=m['chm_p95'], p75=m['chm_p75'], avg=m['chm_avg'], std=m['chm_std'], ske=m['chm_ske'],
        cover=1 - m['cov_gap'], dcover=1 - m['dns_gap'], qav=m['chm_qav']))
print('plots used', len(rows), dict(dropped), collections.Counter(r['est'] for r in rows))
print('measured within 6 years before to 2 after the flight:', sum(1 for r in rows if r['gap'] >= -6))
def stats(name, pred, obs, note=''):
    pr = np.array(pred, float); ob = np.array(obs, float); ok = ~np.isnan(pr) & ~np.isnan(ob)
    pr, ob = pr[ok], ob[ok]; e = pr - ob
    r2 = 1 - np.sum(e**2) / np.sum((ob - ob.mean())**2)
    print(f"{name:52s} n={ok.sum():3d}  mean obs {ob.mean():6.1f}  mean est {pr.mean():6.1f}  bias {e.mean():+7.1f} ({e.mean()/ob.mean()*100:+5.0f}%)  RMSE {math.sqrt(np.mean(e**2)):6.1f} ({math.sqrt(np.mean(e**2))/ob.mean()*100:4.0f}%)  R² {r2:5.2f} {note}")
    return e
obs125 = [r['obs125'] for r in rows]
print('\n--- Net merchantable live volume at 12.5 cm, m³/ha (plot compiled VHA_NTWB) ---')
stats('VRI LIVE_STAND_VOLUME_125 (projected 2025)', [r['vri125'] if r['treed'] else 0 for r in rows], obs125)
print('\n--- AVAST rules: 17.5 cm, live + dead, stands 60+ years, against plot live+dead 17.5 ---')
stats('VRI under AVAST rules', [((r['vri175'] or 0) + r['vdead175']) if r['treed'] and (r['vage'] or 0) >= 60 else 0 for r in rows], [r['obs175'] + r['dead175'] for r in rows])
print('\n--- ESA CCI biomass scenario (×0.7 ÷ 0.4) ---')
stats('CCI scenario vs plot net merch 12.5', [r['cci'] * 0.7 / 0.4 for r in rows], obs125)
stats('CCI scenario vs plot whole stem 12.5', [r['cci'] * 0.7 / 0.4 for r in rows], [r['wsv125'] for r in rows])
print('\n--- LiDAR (provincial 20 m metrics stack, 3×3 cells round the plot) ---')
mont = [-137.09059959573977, 16.26584701404303, 19.719226379437398, 1.1581300316891714]
stats('Transferred Montmorency (Québec) model, uncalibrated', [max(0, mont[0] + mont[1]*r['p95'] + mont[2]*r['ske'] + mont[3]*r['dcover']*100) for r in rows], obs125)
X = lambda r: [1, r['p95'], r['p95']*r['cover'], r['cover'], r['std']]
A = np.array([X(r) for r in rows]); y = np.array(obs125)
groups = [r['tsa'] for r in rows]
def cv(groupfn, label):
    pred = np.zeros(len(rows))
    keys = sorted(set(groupfn(i) for i in range(len(rows))))
    for k in keys:
        test = np.array([groupfn(i) == k for i in range(len(rows))])
        b, *_ = np.linalg.lstsq(A[~test], y[~test], rcond=None)
        pred[test] = np.maximum(0, A[test] @ b)
    return stats(label, pred, y)
rng = np.random.default_rng(1); folds = rng.integers(0, 5, len(rows))
cv(lambda i: folds[i], 'LiDAR model calibrated on plots, 5-fold CV')
cv(lambda i: groups[i], 'LiDAR model calibrated on plots, leave-one-TSA-out')
b, *_ = np.linalg.lstsq(A, y, rcond=None)
print('coefficients (1, p95, p95×cover, cover, std):', [round(x, 3) for x in b])
print('\nBy TSA (VRI bias, plot mean):')
for t in sorted(set(groups)):
    rs = [r for r in rows if r['tsa'] == t]
    if len(rs) < 8: continue
    e = np.array([(r['vri125'] if r['treed'] else 0) or 0 for r in rs]) - np.array([r['obs125'] for r in rs])
    print(f"  {t:22s} n={len(rs):3d} plot mean {np.mean([r['obs125'] for r in rs]):6.1f}  VRI bias {e.mean():+6.1f}")
json.dump(dict(rows=rows, coef=list(b)), open(f'{S}/vexp/analysis.json', 'w'))
