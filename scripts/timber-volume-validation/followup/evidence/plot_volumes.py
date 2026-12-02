import os
import csv, json, collections
S = os.environ.get('WORK', 'work')
plots = json.load(open(f'{S}/vexp/plots_in_tiles.json'))
want = {v[0] for p in plots for v in p['visits']}
vol = collections.defaultdict(dict)
for kind in ('np', 'psp'):
    for r in csv.DictReader(open(f'{S}/plots/{kind}_faib_compiled_smries.csv', encoding='utf-8-sig')):
        if r['CLSTR_ID'] in want:
            vol[r['CLSTR_ID']][r['UTIL']] = r
print('utils', collections.Counter(u for d in vol.values() for u in d))
keep = []
for p in plots:
    ly = int(p['lidar'][:4])
    best = None
    for c, yr, typ, dbh, age in p['visits']:
        if not yr or c not in vol: continue
        d = abs(int(yr) - ly)
        if best is None or d < best[0]: best = (d, c, int(yr), typ, age)
    if not best: continue
    d, c, yr, typ, age = best
    v = vol[c]
    ALIAS = {'VHA_NTWB_LS': 'VHA_DWB_LIV', 'VHA_WSV_LS': 'VHA_WSV_LIV', 'VHA_MER_LS': 'VHA_MER_LIV', 'VHA_NTWB_DS': 'VHA_DWB_D', 'BA_HA_LS': 'BA_HA_LIV'}
    def g(util, f):
        r = v.get(util)
        if not r: return None
        if f not in r: f = ALIAS[f]
        return float(r[f]) if r[f] not in ('', 'NA') else None
    keep.append(dict(p, visits=None, clstr=c, meas_yr=yr, gap=yr - ly, samp_typ=typ, age=age,
        ntwb125=g('12.5', 'VHA_NTWB_LS'), ntwb175=g('17.5', 'VHA_NTWB_LS'), wsv125=g('12.5','VHA_WSV_LS'), wsv4=g('4','VHA_WSV_LS'),
        mer175=g('17.5','VHA_MER_LS'), dead_ntwb175=g('17.5','VHA_NTWB_DS'), ba=g('7.5','BA_HA_LS') or g('4','BA_HA_LS')))
print(len(keep), 'gap distribution', collections.Counter(min(max(k['gap'], -12), 6) for k in keep).most_common())
close = [k for k in keep if -6 <= k['gap'] <= 2 and k['ntwb125'] is not None]
print('within -6..+2 years of the flight', len(close), collections.Counter(k['est'] for k in close))
json.dump(keep, open(f'{S}/vexp/plot_volumes.json', 'w'))
