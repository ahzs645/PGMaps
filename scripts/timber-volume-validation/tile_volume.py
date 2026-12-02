import json, collections, csv, os, numpy as np, rasterio
from pyproj import Transformer
S = os.environ.get('WORK', 'work')
d = json.load(open(f'{S}/vexp/analysis.json')); rows = d['rows']
COAST = {'Arrowsmith TSA', 'North Island TSA', 'Sunshine Coast TSA', 'Pacific TSA', 'GBR South TSA'}
inl = [r for r in rows if r['tsa'] not in COAST]
A = np.array([[1, r['p95'], r['p95']*r['cover'], r['cover'], r['std']] for r in inl]); y = np.array([r['obs125'] for r in inl])
b, *_ = np.linalg.lstsq(A, y, rcond=None)
P = {p['site']: p for p in json.load(open(f'{S}/vexp/plots_all.json'))}
cnt = collections.Counter(P[r['site']]['tile'] for r in inl)
print('tiles with most interior plots', cnt.most_common(5))
names = None
for tile, n in cnt.most_common(3):
    path = f'{S}/vexp/csm/{tile}.tif'
    with rasterio.open(path) as ds:
        desc = ds.descriptions
        a = ds.read().astype(float); prof = ds.profile
        if ds.nodata is not None: a[a == ds.nodata] = np.nan
    # band order from the names csv in the first tile zip (same 60-band stack)
    if names is None:
        names = json.load(open(f'{S}/vexp/csm/names.json'))
    B = {nm: a[i] for i, nm in enumerate(names)}
    cover = 1 - B['cov_gap']
    vol = np.maximum(0, b[0] + b[1]*B['chm_p95'] + b[2]*B['chm_p95']*cover + b[3]*cover + b[4]*B['chm_std'])
    vol[np.isnan(B['chm_p95'])] = np.nan
    prof.update(count=1, dtype='float32', nodata=-9999, compress='deflate')
    out = f'{S}/vexp/lidar_volume_{tile}.tif'
    with rasterio.open(out, 'w', **prof) as o:
        o.write(np.where(np.isnan(vol), -9999, vol).astype('float32'), 1)
    cellha = abs(prof['transform'].a * prof['transform'].e) / 1e4
    ok = ~np.isnan(vol)
    tb = rasterio.transform.array_bounds(prof['height'], prof['width'], prof['transform'])
    t = Transformer.from_crs(3005, 4326, always_xy=True)
    print(tile, 'plots', n, 'cells', ok.sum(), 'ha', round(ok.sum()*cellha, 1), 'LiDAR m³', round(np.nansum(vol)*cellha), 'm³/ha', round(np.nanmean(vol), 1),
          'bounds 3005', [round(x) for x in tb], 'lonlat', [round(x, 5) for x in t.transform(tb[0], tb[1]) + t.transform(tb[2], tb[3])])
print('coef', list(b))
