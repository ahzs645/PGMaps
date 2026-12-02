import json, os, csv
import numpy as np, rasterio
from remotezip import RemoteZip
S = os.environ.get('WORK', 'work')
plots = [p for p in json.load(open(f'{S}/vexp/plot_volumes.json')) if -10 <= p['gap'] <= 2 and p['ntwb125'] is not None]
os.makedirs(f'{S}/vexp/csm', exist_ok=True)
names = None
for p in plots:
    path = f"{S}/vexp/csm/{p['tile']}.tif"
    if not os.path.exists(path):
        with RemoteZip(p['url']) as z:
            for n in z.namelist():
                if n.endswith('.tif') and '_csm_' in n:
                    open(path, 'wb').write(z.read(n))
                if n.endswith('_names.csv') and names is None:
                    names = [r['bandname'] for r in csv.DictReader(z.read(n).decode('utf-8-sig').splitlines())]
    with rasterio.open(path) as ds:
        if names is None or len(names) != ds.count: names = names or [f'b{i}' for i in range(1, ds.count + 1)]
        r, c = ds.index(p['x'], p['y'])
        a = ds.read(window=((r - 1, r + 2), (c - 1, c + 2))).astype(float)
        nod = ds.nodata
        if nod is not None: a[a == nod] = np.nan
        p['csm1'] = {names[i]: float(a[i, 1, 1]) for i in range(ds.count)}
        p['csm9'] = {names[i]: float(np.nanmean(a[i])) for i in range(ds.count)}
        p['csm_cell'] = ds.res
json.dump(names, open(f'{S}/vexp/csm/names.json', 'w'))
print(len(plots), 'plots; bands', len(names), names[:5], 'cell', plots[0]['csm_cell'])
json.dump(plots, open(f'{S}/vexp/plots_csm.json', 'w'))
