import sys, json, numpy as np
N = sys.argv[1]; z = np.load(sys.argv[2]); t = np.load(f'{N}/truth/truth80.npz'); d = np.load(f'{N}/lc/dem80.npz')
anom, valid = z['anom'], z['valid']; days = int(z['days']); slope = d['slope']
wc = np.load(f'{N}/lc/wc20.npy')[:slope.shape[0]*4, :slope.shape[1]*4]
forest = (wc == 10).reshape(slope.shape[0], 4, slope.shape[1], 4).mean((1, 3))
rate = anom / days * 365.25  # mm/yr local anomaly
def q(m, name):
    v = np.abs(rate[m & valid]); 
    if len(v) == 0: print(name, 'none'); return
    print(f'{name:38s} n={len(v):6d}  |rate| median {np.median(v):5.1f}  p90 {np.percentile(v,90):5.1f} mm/yr   share >30 mm/yr {np.mean(v>30):.3f}  valid {valid[m].mean():.2f}')
mapped = t['mapped'] > 0
q(np.ones_like(valid), 'all')
q(mapped & (slope < 3), 'flat (<3 deg)')
q(mapped & (slope >= 15), 'steep (>=15 deg)')
q(mapped & (t['F'] > 0), 'mapped slow mass movement (F)')
q(mapped & (t['R'] > 0), 'mapped rapid mass movement (R)')
q(mapped & (t['V'] > 0), 'mapped gullying (V)')
q(mapped & (t['F'] == 0) & (t['R'] == 0) & (slope >= 15), 'steep, no F/R mapped')
q((forest > 0.9) & (slope >= 15), 'steep forest')
# how many F/R polygons hold a coherent anomaly: polygon median |rate| vs a slope-matched control
info = json.load(open(f'{N}/truth/fr_polys.json')); ids = t['ids']
hits = []
for p in info:
    m = (ids == p['id']) & valid
    if m.sum() < 3: continue
    hits.append((p['proc'], p['slope'], round(p['area_ha'], 1), int(m.sum()), round(float(np.median(rate[m])), 1), round(float(np.median(slope[ids == p['id']])), 1)))
hits.sort(key=lambda h: -abs(h[4]))
print('F/R polygons with >=3 valid cells:', len(hits)); [print('  ', h) for h in hits[:15]]
# top anomalies: where are they?
v = np.where(valid, np.abs(rate), 0); thr = np.percentile(v[valid], 99.5)
top = (v > thr)
print(f'top 0.5% cells (|rate| > {thr:.0f} mm/yr): {top.sum()}  share on slope>=15: {np.mean(slope[top]>=15):.2f} (all: {np.mean(slope[valid]>=15):.2f})  in F/R: {np.mean((t["F"][top]>0)|(t["R"][top]>0)):.3f} (all {np.mean((t["F"][valid]>0)|(t["R"][valid]>0)):.4f})  in V: {np.mean(t["V"][top]>0):.3f} (all {np.mean(t["V"][valid]>0):.3f})')
