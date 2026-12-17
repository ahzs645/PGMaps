"""Snap field points to the nearest FWA stream segment within 60 m (public FWA API), keeping its attributes.
Usage: snap.py data/<file>.json snap/<out>.json [PROPERTY]  (only points with PROPERTY set; omit for all)."""
import math, sys
from concurrent.futures import ThreadPoolExecutor
from common import FWA_API, SEG_PROPS, load, save, get_json

TOL = 60


def seg_dist(a, b):
    (ax, ay), (bx, by) = a, b
    dx, dy = bx - ax, by - ay
    t = 0 if dx == dy == 0 else max(0, min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
    return math.hypot(ax + t * dx, ay + t * dy)


def snap(lon, lat):
    kx, ky = 111320 * math.cos(math.radians(lat)), 110574
    d = get_json(FWA_API, {'bbox': f'{lon - TOL / kx},{lat - TOL / ky},{lon + TOL / kx},{lat + TOL / ky}',
                           'limit': 100, 'properties': SEG_PROPS})
    best = None
    for f in d['features']:
        cs = [((c[0] - lon) * kx, (c[1] - lat) * ky) for c in f['geometry']['coordinates']]
        dist = min(seg_dist(cs[i], cs[i + 1]) for i in range(len(cs) - 1))
        if best is None or dist < best[0]:
            best = (dist, f['properties'])
    if best is None or best[0] > TOL:
        return None
    return dict(best[1], snap_m=round(best[0], 1))


src, out = sys.argv[1], sys.argv[2]
key = sys.argv[3] if len(sys.argv) > 3 else None
feats = [f for f in load(src)['features'] if key is None or f['properties'].get(key) is not None]
with ThreadPoolExecutor(6) as ex:
    res = dict(zip((f['properties']['OBJECTID'] for f in feats),
                   ex.map(lambda f: snap(*f['geometry']['coordinates']), feats)))
save(res, out)
print(src, len(res), 'points,', sum(v is not None for v in res.values()), 'snapped')
