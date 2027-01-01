"""Plots with real coordinates, their latest visit's volume, and the published LiDAR tile they fall in."""
import os
import csv, collections, json, sys
import shapefile
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
S = os.environ.get('WORK', 'work')
def rows(p): return list(csv.DictReader(open(p, encoding='utf-8-sig')))
plots = {}
for kind in ('np', 'psp'):
    for h in rows(f'{S}/plots/{kind}_faib_header.csv'):
        if h['UTM_SOURCE'] == 'GENERALIZED' or not h['BC_ALBERS_X']: continue
        plots[h['SITE_IDENTIFIER']] = dict(kind=kind, x=float(h['BC_ALBERS_X']), y=float(h['BC_ALBERS_Y']), tsa=h['TSA_DESC'], bec=h['BEC_ZONE'], est=h['SAMPLE_ESTABLISHMENT_TYPE'], utm_source=h['UTM_SOURCE'])
print('plots with real coordinates', len(plots), collections.Counter(p['est'] for p in plots.values()).most_common(8), collections.Counter(p['utm_source'] for p in plots.values()).most_common(6))
# visits
visits = collections.defaultdict(list)
for kind in ('np', 'psp'):
    for v in rows(f'{S}/plots/{kind}_faib_sample_byvisit.csv'):
        if v['SITE_IDENTIFIER'] in plots: visits[v['SITE_IDENTIFIER']].append(v)
# tiles
import glob
r = shapefile.Reader(glob.glob(f'{S}/faib/index/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX_*.shp')[0][:-4])
tiles = []
for sr in r.iterShapeRecords():
    rec = sr.record
    if rec['status'] == 'faib_complete' and rec['objstore']:
        tiles.append((shape(sr.shape.__geo_interface__), rec['map_tile'], rec['startdate'], rec['objstore']))
tree = STRtree([t[0] for t in tiles])
out = []
for sid, p in plots.items():
    pt = Point(p['x'], p['y'])
    for i in tree.query(pt):
        if tiles[i][0].contains(pt):
            vs = sorted(visits[sid], key=lambda v: v['MEAS_YR'])
            out.append(dict(site=sid, **p, tile=tiles[i][1], lidar=tiles[i][2], url=tiles[i][3],
                            visits=[(v['CLSTR_ID'], v['MEAS_YR'], v['SAMP_TYP'], v['DBH_LIMIT_TAG'], v['PROJ_AGE_1']) for v in vs]))
print('plots inside published LiDAR tiles', len(out))
print(collections.Counter(o['tsa'] for o in out).most_common(15))
print(collections.Counter(o['est'] for o in out).most_common())
json.dump(out, open(f'{S}/vexp/plots_in_tiles.json', 'w'))
