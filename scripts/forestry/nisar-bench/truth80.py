import json, numpy as np, sys
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely.geometry import shape
N = sys.argv[1]
fs = json.load(open(f'{N}/truth/bioterrain.json'))['features']
H, W = int(55000 / 80), int(60000 / 80); tr = from_origin(485000, 6005000, 80, 80)
def ras(pred):
    g = [(f['geometry'], 1) for f in fs if f['geometry'] and pred(f['properties'])]
    return rasterize(g, out_shape=(H, W), transform=tr, fill=0, dtype='uint8', all_touched=False) if g else np.zeros((H, W), np.uint8)
gp = lambda p: p.get('GEOMORPH_PROCESS_LBL') or ''
out = dict(mapped=ras(lambda p: True), F=ras(lambda p: 'F' in gp(p)), R=ras(lambda p: 'R' in gp(p)), V=ras(lambda p: 'V' in gp(p)))
# polygon ids for per-polygon summaries of F and R
ids = np.zeros((H, W), np.int32); info = []
for i, f in enumerate([f for f in fs if f['geometry'] and any(c in gp(f['properties']) for c in 'FR')]):
    m = rasterize([(f['geometry'], 1)], out_shape=(H, W), transform=tr, fill=0, dtype='uint8', all_touched=True)
    ids[m > 0] = i + 1
    info.append(dict(id=i + 1, proc=gp(f['properties']), label=f['properties'].get('TERRAIN_POLYGON_LBL'), slope=f['properties'].get('SLOPE_RANGE_LBL'), area_ha=shape(f['geometry']).area / 1e4, project=f['properties'].get('PROJECT_NAME')))
np.savez_compressed(f'{N}/truth/truth80.npz', ids=ids, **out)
json.dump(info, open(f'{N}/truth/fr_polys.json', 'w'), indent=0)
print({k: int(v.sum()) for k, v in out.items()}, len(info))
