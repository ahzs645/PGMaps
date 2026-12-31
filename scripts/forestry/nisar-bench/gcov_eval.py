"""Clearing test: HV contrast (block minus forest ring) through time.
usage: gcov_eval.py RESULT_JSON [DROP_DB] [FTEN_WIDE CCB_WIDE]"""
import sys, json, numpy as np, datetime as dt
res = json.load(open(sys.argv[1])); blocks = {b['i']: b for b in json.load(open(sys.argv[1] + '.blocks.json'))['blocks']}
dates = sorted(res)
D = lambda s: dt.date.fromisoformat(s[:4] + '-' + s[4:6] + '-' + s[6:]) if '-' not in s else dt.date.fromisoformat(s)
def series(i, key='hv'):
    return np.array([res[d][str(i)][key + '_in'] - res[d][str(i)][key + '_ring'] if str(i) in res[d] else np.nan for d in dates])
DROP = float(sys.argv[2]) if len(sys.argv) > 2 else 2.0
rows = []
for i, b in blocks.items():
    s = series(i)
    if np.isfinite(s).sum() < len(dates) - 2: continue
    base = np.nanmedian(s[:2])
    ch = s - base
    # first date from which the drop holds on the next valid date too
    det = None
    for k in range(2, len(dates)):
        if ch[k] <= -DROP and (k == len(dates) - 1 or np.nan_to_num(ch[k + 1], nan=-99) <= -DROP):
            det = dates[k]; break
    rows.append(dict(i=i, test=b['test'], start=b['start'], end=b['end'], ha=round(b['area_ha'], 1), base=round(float(base), 2), last=round(float(np.nanmedian(ch[-2:])), 2), det=det,
                     hh_change=round(float(np.nanmedian(series(i, 'hh')[-2:]) - np.nanmedian(series(i, 'hh')[:2])), 2)))
T = [r for r in rows if r['test']]; C = [r for r in rows if not r['test']]
print(f'dates {dates[0]}..{dates[-1]} ({len(dates)}), drop threshold {DROP} dB')
print(f'baseline HV contrast (block minus ring): test blocks median {np.median([r["base"] for r in T]):.2f} dB, already-cut controls {np.median([r["base"] for r in C]):.2f} dB')
print(f'test blocks (harvest started Jun-Nov 2026): {len(T)}, with a sustained drop: {sum(r["det"] is not None for r in T)}')
print(f'controls (harvest started Jun 2025-Mar 2026): {len(C)}, with a sustained drop: {sum(r["det"] is not None for r in C)}')
lag = [(D(r['det']) - D(r['start'])).days for r in T if r['det']]
print('detection date minus reported disturbance start (days): median', np.median(lag) if lag else None, 'quartiles', np.percentile(lag, [25, 75]) if lag else None)
# blocks whose start is before the 3rd date (so a drop is possible within the series)
early = [r for r in T if r['start'] <= '2026-10-01']
print(f'test blocks started by Oct 1: {len(early)}, detected {sum(r["det"] is not None for r in early)}')
late = [r for r in T if r['start'] > '2026-10-01']
print(f'test blocks started after Oct 1: {len(late)}, detected {sum(r["det"] is not None for r in late)}')
print('final change distribution, test:', np.percentile([r['last'] for r in T], [10, 25, 50, 75, 90]).round(1), 'controls:', np.percentile([r['last'] for r in C], [10, 25, 50, 75, 90]).round(1))
json.dump(rows, open(sys.argv[1] + '.eval.json', 'w'), indent=0)

# contrast by date for the detected, the undetected early starts and the controls
det = [r for r in T if r['det']]; und = [r for r in T if not r['det'] and r['start'] <= '2026-10-01']
print('median HV contrast by date (dB): detected | undetected, started by Oct 1 | controls')
for k, d in enumerate(dates):
    f = lambda rs: np.nanmedian([series(r['i'])[k] for r in rs]) if rs else np.nan
    print(f'  {d} {f(det):6.2f} {f(und):6.2f} {f(C):6.2f}')
print('detection months:', sorted(r['det'][:6] for r in det))
# which blocks the consolidated cutblock layer already holds
if len(sys.argv) > 4:
    from shapely.geometry import shape
    from shapely.strtree import STRtree
    ften = json.load(open(sys.argv[3]))['features']; cg = [shape(f['geometry']) for f in json.load(open(sys.argv[4]))['features']]
    tree = STRtree(cg)
    def held(i):
        g = shape(ften[i]['geometry']); return any(cg[j].intersection(g).area > 0.3 * g.area for j in tree.query(g))
    print(f'in the consolidated layer: detected {sum(held(r["i"]) for r in det)} of {len(det)}, test blocks {sum(held(r["i"]) for r in T)} of {len(T)}, controls {sum(held(r["i"]) for r in C)} of {len(C)}')
