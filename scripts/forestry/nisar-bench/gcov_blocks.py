"""Per-date HV backscatter inside cutblocks and in a forest ring round each.
usage: gcov_blocks.py GCOV_LIST TRACK BLOCKS_GEOJSON OUT_JSON"""
import sys, os, json, time, numpy as np, h5py, random
sys.path.insert(0, os.path.dirname(__file__))
from rangefile import RangeFile
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely.geometry import shape, mapping
lst, track, bj, out = sys.argv[1:5]
rows = [l.split() for l in open(lst) if l.startswith(track) and not l.split()[-1] == '-']
# keep one granule per date (the highest CRID/product counter)
bydate = {}
for r in rows: bydate[r[1]] = r
fs = json.load(open(bj))['features']
blocks = []
for i, f in enumerate(fs):
    p = f['properties']; s = (p['DISTURBANCE_START_DATE'] or '')[:10]
    g = shape(f['geometry'])
    if g.area < 2e4: continue  # under 2 ha
    test = '2026-06-01' <= s <= '2026-11-30'; ctrl = '2025-06-01' <= s <= '2026-03-31'
    if test or ctrl: blocks.append(dict(i=i, start=s, end=(p['DISTURBANCE_END_DATE'] or '')[:10], test=test, geom=g, area_ha=g.area / 1e4))
random.seed(1)
ctrl = [b for b in blocks if not b['test']]; test = [b for b in blocks if b['test']]
blocks = test + random.sample(ctrl, min(120, len(ctrl)))
json.dump(dict(blocks=[dict(i=b['i'], start=b['start'], end=b['end'], test=b['test'], area_ha=b['area_ha']) for b in blocks]), open(out + '.blocks.json', 'w'))
allg = [shape(f['geometry']) for f in fs]
res = json.load(open(out)) if os.path.exists(out) else {}
for date in sorted(bydate):
    if date in res: continue
    url = bydate[date][-1]
    for attempt in range(30):
        try:
            f = RangeFile(url); h = h5py.File(f, 'r'); break
        except Exception as e:
            print(time.strftime('%H:%M'), 'wait', date, repr(e)[:60], flush=True); time.sleep(180)
    else: continue
    g = h['science/LSAR/GCOV/grids/frequencyA']
    x = g['xCoordinates'][:]; y = g['yCoordinates'][:]; dx = x[1] - x[0]; dy = y[0] - y[1]
    hv = g['HVHV']; hh = g['HHHH']
    per = {}
    for b in blocks:
        inner = b['geom'].buffer(-20); ring = b['geom'].buffer(300).difference(b['geom'].buffer(100))
        for o in allg:
            if o.intersects(ring): ring = ring.difference(o.buffer(30))
        if inner.is_empty or ring.is_empty: continue
        x0, y0, x1, y1 = ring.union(b['geom']).bounds
        c0 = int((x0 - x[0]) / dx); c1 = int((x1 - x[0]) / dx) + 1; r0 = int((y[0] - y1) / dy); r1 = int((y[0] - y0) / dy) + 1
        if c0 < 0 or r0 < 0 or c1 > len(x) or r1 > len(y): continue
        tr = from_origin(x[c0] - dx / 2, y[r0] + dy / 2, dx, dy); shp = (r1 - r0, c1 - c0)
        mi = rasterize([(mapping(inner), 1)], out_shape=shp, transform=tr, fill=0, dtype='uint8') > 0
        mr = rasterize([(mapping(ring), 1)], out_shape=shp, transform=tr, fill=0, dtype='uint8') > 0
        a = hv[r0:r1, c0:c1]; bh = hh[r0:r1, c0:c1]
        vi = a[mi & np.isfinite(a) & (a > 0)]; vr = a[mr & np.isfinite(a) & (a > 0)]
        hi = bh[mi & np.isfinite(bh) & (bh > 0)]; hr = bh[mr & np.isfinite(bh) & (bh > 0)]
        if len(vi) < 50 or len(vr) < 50: continue
        db = lambda v: float(10 * np.log10(np.median(v)))
        per[b['i']] = dict(hv_in=db(vi), hv_ring=db(vr), hh_in=db(hi), hh_ring=db(hr), n=int(len(vi)))
    res[date] = per
    json.dump(res, open(out, 'w'))
    print(time.strftime('%H:%M'), date, len(per), 'blocks', round(f.fetched / 1e6), 'MB', flush=True)
