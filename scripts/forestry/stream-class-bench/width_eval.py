"""Modelled channel width against crew-measured widths, and the FPPR width class each gives.
Models: bcfishpass's (upstream area + mean annual precipitation, recovered from its MODELLED segments), the same
form refitted locally (cross-validated by watershed group), area alone, and the median width by stream order."""
import collections, math, random
import numpy as np
from common import load, save

FISH_BANDS = (1.5, 5, 20)          # S4 | S3 | S2 | S1 (S1-A, 100 m average, not tested)
LABELS = ['<1.5 (S4)', '1.5-5 (S3)', '5-20 (S2)', '>20 (S1)']


def band(w):
    return sum(w >= b for b in FISH_BANDS)


def points():
    """FISS sites snapped to the network; PSCIS by the model's crossing index (snapping road points hit rivers)."""
    snapped = load('snap', 'fiss.json')
    fiss = []
    for f in load('data', 'fiss_sites.json')['features']:
        p, s = f['properties'], snapped.get(str(f['properties']['OBJECTID']))
        if s and p['CHANNEL_WIDTH'] and s['upstream_area_ha'] and s['map_upstream']:
            fiss.append(dict(s, obs=p['CHANNEL_WIDTH']))
    xing, seg = load('model', 'pscis_segment.json'), load('snap', 'pscis_seg.json')
    pscis = []
    for f in load('data', 'pscis.json')['features']:
        p = f['properties']
        lid = xing.get(str(p['STREAM_CROSSING_ID']))
        s = seg.get(str(lid)) if lid else None
        if s and p['DOWNSTREAM_CHANNEL_WIDTH'] and p['LOCATION_CONFIDENCE_IND'] == 'Y' \
                and s['upstream_area_ha'] and s['map_upstream']:
            pscis.append(dict(s, obs=p['DOWNSTREAM_CHANNEL_WIDTH']))
    return fiss, pscis


def design(D, cols):
    return np.array([[1] + [math.log(d[c]) for c in cols] for d in D])


def fit(D, cols, y=lambda d: d['obs']):
    return np.linalg.lstsq(design(D, cols), np.array([math.log(y(d)) for d in D]), rcond=None)[0]


def apply(c, cols):
    return lambda d: math.exp(c[0] + sum(k * math.log(d[col]) for k, col in zip(c[1:], cols)))


def cv(D, make):
    """5-fold, holding out whole watershed groups."""
    g = sorted({d['watershed_group_code'] for d in D})
    random.Random(1).shuffle(g)
    out = {}
    for k in range(5):
        test = set(g[k::5])
        f = make([d for d in D if d['watershed_group_code'] not in test])
        out.update({id(d): f(d) for d in D if d['watershed_group_code'] in test})
    return lambda d: out.get(id(d))


def by_order(train):
    m = collections.defaultdict(list)
    for d in train:
        m[d['stream_order']].append(d['obs'])
    med = {k: sorted(v)[len(v) // 2] for k, v in m.items()}
    return lambda d: med.get(d['stream_order'])


def score(D, pred, label):
    D = [(d, pred(d)) for d in D]
    D = [(d, w) for d, w in D if w]
    e = sorted(math.log(w / d['obs']) for d, w in D)
    lo = [math.log(d['obs']) for d, _ in D]
    mo = sum(lo) / len(lo)
    r2 = 1 - sum((math.log(w) - math.log(d['obs'])) ** 2 for d, w in D) / sum((x - mo) ** 2 for x in lo)
    cls = sum(band(w) == band(d['obs']) for d, w in D) / len(D)
    ns = sum((w > 3) == (d['obs'] > 3) for d, w in D) / len(D)
    print(f'  {label:40s} n={len(D):5d} bias x{math.exp(e[len(e) // 2]):.2f}  median error x'
          f'{math.exp(sorted(map(abs, e))[len(e) // 2]):.2f}  within 1.5x {sum(abs(x) < math.log(1.5) for x in e) / len(e):4.0%}'
          f'  R2 {r2:5.2f}  S1-S4 class {cls:4.0%}  S5/S6 {ns:4.0%}')
    return collections.Counter((band(d['obs']), band(w)) for d, w in D)


fiss, pscis = points()
cols = ['upstream_area_ha', 'map_upstream']
modelled = [d for d in fiss + pscis if d['channel_width_source'] == 'MODELLED']
bcfp = fit(modelled, cols, y=lambda d: d['channel_width'])
resid = np.array([math.log(d['channel_width']) for d in modelled]) - design(modelled, cols) @ bcfp
print(f'bcfishpass width recovered from {len(modelled)} modelled segments: ln w = {bcfp[0]:.3f} '
      f'+ {bcfp[1]:.3f} ln(area ha) + {bcfp[2]:.3f} ln(MAP mm); residual sd {resid.std():.3f}')
results = {'coef': list(bcfp)}
for name, D in (('FISS stream sample sites', fiss), ('PSCIS crossings (downstream width)', pscis)):
    print(f'\n{name}: {len(D)} crew widths; segment width source {dict(collections.Counter(d["channel_width_source"] for d in D))}')
    common = collections.Counter(band(d['obs']) for d in D).most_common(1)[0]
    print(f'  calling every stream {LABELS[common[0]]} (no model) gives the class for {common[1] / len(D):.0%}')
    cm = score(D, apply(bcfp, cols), 'bcfishpass formula')
    local = cv(D, lambda T: apply(fit(T, cols), cols))
    score(D, local, 'same form, local fit (CV by group)')
    for name_, pred in (('bcfishpass', apply(bcfp, cols)), ('local fit', local)):
        under = [d for d in D if band(d['obs']) >= 1]
        print(f'  {name_}: crew S3 or wider called S4 (under-protected) {sum(band(pred(d)) == 0 for d in under) / len(under):.0%};', end='')
        for k in (1.3, 1.5):
            sure = [d for d in D if all(abs(math.log(pred(d) / b)) > math.log(k) for b in FISH_BANDS)]
            print(f' outside x{k} of a class edge: {len(sure) / len(D):.0%} of sites, class right {sum(band(pred(d)) == band(d["obs"]) for d in sure) / len(sure):.0%};', end='')
        print()
    score(D, cv(D, lambda T: apply(fit(T, cols[:1]), cols[:1])), 'area only, local fit (CV)')
    score(D, cv(D, by_order), 'median by stream order (CV)')
    print('   crew \\ bcfishpass', LABELS)
    for i in range(4):
        print('   ', LABELS[i].ljust(12), [cm[(i, j)] for j in range(4)])
    for lo, hi in ((0, 100), (100, 500), (500, 2000), (2000, 1e12)):
        S = [d for d in D if lo <= d['upstream_area_ha'] < hi]
        if len(S) > 15:
            score(S, apply(bcfp, cols), f'  bcfishpass, {lo}-{hi:.0f} ha' if hi < 1e12 else f'  bcfishpass, over {lo} ha')
    results[name] = {f'{i}->{j}': cm[(i, j)] for i in range(4) for j in range(4)}
# Two crews on the same FWA segment: the ceiling any model can reach.
seg = collections.defaultdict(list)
for d in fiss:
    seg[d['linear_feature_id']].append(d['obs'])
pairs = [(sum(seg[d['linear_feature_id']]) / len(seg[d['linear_feature_id']]), d['obs'])
         for d in pscis if d['linear_feature_id'] in seg]
e = sorted(abs(math.log(a / b)) for a, b in pairs)
print(f'\nFISS crew vs PSCIS crew on the same segment: n {len(pairs)}, median error x{math.exp(e[len(e) // 2]):.2f}, '
      f'same S1-S4 class {sum(band(a) == band(b) for a, b in pairs) / len(pairs):.0%}')
save(results, 'results', 'width.json')
