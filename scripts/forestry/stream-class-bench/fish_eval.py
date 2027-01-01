"""Fish-stream rules against fish records. Presence: observations of FPPR-listed species in streams.
Absence proxy: stream sample sites with no fish record of any species within 200 m (a weak proxy: the
observation layer has no 'no fish caught' records, so a site may have been sampled with fish never entered).
Peace-side groups are left out: the province's barrier set and access model do not cover them."""
import collections, math, random, sqlite3
from common import NO_SALMON_MODEL, load, ltree, path, save, xy_m

# FPPR s.1 "fish stream" (a)(i)-(ii) species, as FISS codes (species at risk and regionally important wildlife
# are not listed here).
LISTED = {'CH', 'CO', 'SK', 'PK', 'CM', 'ST', 'RB', 'CT', 'CCT', 'WCT', 'BT', 'DV', 'LT', 'EB', 'BNT', 'KO', 'MW',
          'LW', 'GR', 'AGR', 'BB', 'WSG', 'NP', 'WP', 'YP', 'SMB', 'LMB', 'BCR'}
GRADE = {'GRADIENT_15': 15, 'GRADIENT_20': 20, 'GRADIENT_25': 25, 'GRADIENT_30': 30, 'FALLS': 999,
         'SUBSURFACEFLOW': 999}

barriers = collections.defaultdict(list)            # wscode -> barriers on that stream
for t, blk, drm, ws, lc, _ in load('model', 'barriers.json'):
    if t in GRADE:
        barriers[ws].append((GRADE[t], blk, drm, ltree(lc), t))


def below(p):
    """Barriers downstream of a segment, by FWA watershed codes (fwapg's rule): on the same blue line with a
    smaller measure, or on a stream whose code is an ancestor of this one's, below this one's local code."""
    ws, lc, out = ltree(p['wscode']), ltree(p['localcode']), []
    for k in range(1, len(ws) + 1):
        for b in barriers.get('.'.join(map(str, ws[:k])), ()):
            if (b[1] == p['blue_line_key'] and b[2] < p['downstream_route_measure']) or \
                    (b[1] != p['blue_line_key'] and b[3] < lc):
                out.append(b)
    return out


obs = {f['properties']['OBJECTID']: f for f in load('data', 'fish_obs.json')['features']}
snapped = load('snap', 'obs.json')
pres = []
for k, s in snapped.items():
    sp = obs[int(k)]['properties']['SPECIES_CODE']
    stream = obs[int(k)]['properties']['WATERBODY_TYPE'] == 'Stream'
    if s and stream and s['watershed_group_code'] not in NO_SALMON_MODEL and sp in LISTED:
        pres.append(dict(s, sp=sp, fold=random.Random(int(k)).random() < 0.5))
grid = collections.defaultdict(list)
for f in obs.values():
    x, y = xy_m(*f['geometry']['coordinates'])
    grid[(int(x // 200), int(y // 200))].append((x, y))
absn, fs = [], load('snap', 'fiss_all.json')
for f in load('data', 'fiss_sites.json')['features']:
    s = fs.get(str(f['properties']['OBJECTID']))
    if not s or s['watershed_group_code'] in NO_SALMON_MODEL:
        continue
    x, y = xy_m(*f['geometry']['coordinates'])
    if not any(math.hypot(ox - x, oy - y) < 200 for i in (-1, 0, 1) for j in (-1, 0, 1)
               for ox, oy in grid[(int(x // 200) + i, int(y // 200) + j)]):
        absn.append(dict(s))
for p in pres + absn:
    p['below'] = below(p)

# The province's model, by segment (its lowest piece).
db = sqlite3.connect(f"file:{path('gpkg', 'freshwater_fish_habitat_accessibility_MODEL.gpkg')}?mode=ro", uri=True)
ids, prov = sorted({p['linear_feature_id'] for p in pres + absn}), {}
for i in range(0, len(ids), 500):
    for lid, drm, v in db.execute('select linear_feature_id, downstream_route_measure, model_access_salmon from '
                                  f"model_access where linear_feature_id in ({','.join(map(str, ids[i:i + 500]))})"):
        if lid not in prov or drm < prov[lid][0]:
            prov[lid] = (drm, v)

# bcfishpass's resident-species step: a barrier with a fish record upstream is not a barrier. Records split in two
# random halves; each half is scored with barriers cleared by the other half only.
cleared = {f: {(b[1], b[2]) for p in pres if p['fold'] != f for b in p['below']} for f in (True, False)}
both = cleared[True] | cleared[False]


def no_barrier(T, kinds=('GRADIENT', 'FALLS', 'SUBSURFACEFLOW'), clear=False):
    def rule(p):
        c = (cleared[p['fold']] if 'fold' in p else both) if clear else set()
        return not any(b[0] >= T and b[4].startswith(kinds) and (b[1], b[2]) not in c for b in p['below'])
    return rule


RULES = [('FPPR presumption: reach gradient < 20%', lambda p: (p['gradient'] or 0) < 0.20)]
RULES += [(f'no gradient barrier >= {T}% below', no_barrier(T, ('GRADIENT',))) for T in (15, 20, 25, 30)]
RULES += [(f'no barrier >= {T}% or falls/subsurface below', no_barrier(T)) for T in (15, 20, 30)]
RULES += [(f'as above at {T}%, barriers below fish cleared', no_barrier(T, clear=True)) for T in (20, 30)]
RULES += [('provincial model: salmon access', lambda p: prov.get(p['linear_feature_id'], (0, None))[1]
           in ('INFERRED', 'OBSERVED'))]
results = {}
for label, sel in (('all streams', lambda p: True), ('stream order <= 3', lambda p: (p['stream_order'] or 9) <= 3)):
    P, A = [p for p in pres if sel(p)], [p for p in absn if sel(p)]
    print(f'\n{label}: {len(P)} listed-species records, {len(A)} proxy-absence sites')
    print(f"  {'rule':48s} fish records called fish   proxy sites called non-fish")
    for name, f in RULES:
        a, b = sum(map(f, P)), sum(map(f, A))
        print(f'  {name:48s} {a / len(P):6.1%} (missed {len(P) - a:4d})     {1 - b / len(A):6.1%}')
        results[f'{label}: {name}'] = dict(fish=len(P), called_fish=a, proxy=len(A), proxy_called_fish=b)
miss = [p for p in pres if not no_barrier(20)(p)]
falls = collections.Counter((b[1], b[2]) for p in miss for b in p['below'] if b[4] == 'FALLS')
print(f'\nrecords above a >= 20% barrier or falls: {len(miss)}; species {collections.Counter(p["sp"] for p in miss).most_common(5)}')
print(f'  {sum(falls.values())} of them above {len(falls)} falls; largest groups {[n for _, n in falls.most_common(3)]}')
g = collections.Counter(min(int((p['gradient'] or 0) * 20) * 5, 30) for p in pres)
h = collections.Counter(min(int((p['gradient'] or 0) * 20) * 5, 30) for p in absn)
print('reach gradient % (FWA segment): fish records / proxy sites', [(k, g[k], h[k]) for k in sorted(set(g) | set(h))])
print('species', collections.Counter(p['sp'] for p in pres).most_common(8))
save(results, 'results', 'fish.json')
