"""Download the BC layers the NISAR bench compares against, for the Prince
George box, into WORK/truth/ (UTM 10N GeoJSON).
usage: fetch_truth.py WORK"""
import sys, os, json, requests
W = sys.argv[1]; os.makedirs(f'{W}/truth', exist_ok=True)
BOX = '1180271,969537,1242417,1027193'  # the box in BC Albers
def wfs(layer, geom, out, extra=None, props=None, page=10000):
    feats, start = [], 0
    while True:
        p = dict(service='WFS', version='2.0.0', request='GetFeature', typeName=layer, outputFormat='json',
                 srsName='EPSG:32610', count=page, startIndex=start, sortBy='OBJECTID')
        p['cql_filter'] = f"BBOX({geom},{extra or BOX},'EPSG:3005')" + (f' AND {props}' if props else '')
        fs = requests.get('https://openmaps.gov.bc.ca/geo/pub/wfs', params=p, timeout=300).json()['features']
        feats += fs; start += page
        if len(fs) < page: break
    json.dump(dict(type='FeatureCollection', features=feats), open(f'{W}/truth/{out}', 'w'))
    print(out, len(feats))
wfs('WHSE_TERRESTRIAL_ECOLOGY.STE_TER_BIOTERRAIN_POLYS_SVW', 'GEOMETRY', 'bioterrain.json')
wfs('WHSE_BASEMAPPING.FWA_WETLANDS_POLY', 'GEOMETRY', 'wetlands.json')
wfs('WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP', 'SHAPE', 'ccb.json', props='HARVEST_START_YEAR_CALENDAR>=2015')
wfs('WHSE_FOREST_TENURE.FTEN_CUT_BLOCK_POLY_SVW', 'GEOMETRY', 'ften.json', props="DISTURBANCE_START_DATE>='2024-01-01'")
# cutblocks across the descending frame (-124.0..-120.5, 53.0..55.3) for the clearing test
wfs('WHSE_FOREST_VEGETATION.VEG_CONSOLIDATED_CUT_BLOCKS_SP', 'SHAPE', 'ccb_wide.json', extra='1126679,889917,1367988,1158244', props='HARVEST_START_YEAR_CALENDAR>=2025')
wfs('WHSE_FOREST_TENURE.FTEN_CUT_BLOCK_POLY_SVW', 'GEOMETRY', 'ften_wide.json', extra='1126679,889917,1367988,1158244', props="DISTURBANCE_START_DATE>='2025-06-01'")
