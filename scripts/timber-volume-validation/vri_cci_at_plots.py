import os
import json, math, urllib.request, urllib.parse
import rasterio
from pyproj import Transformer
from concurrent.futures import ThreadPoolExecutor
S = os.environ.get('WORK', 'work')
plots = json.load(open(f'{S}/vexp/plots_csm.json'))
FIELDS = 'FEATURE_ID,BCLCS_LEVEL_2,PROJ_AGE_1,PROJ_HEIGHT_1,SPECIES_CD_1,PROJECTED_DATE,REFERENCE_YEAR,HARVEST_DATE,LIVE_STAND_VOLUME_125,LIVE_STAND_VOLUME_175,DEAD_STAND_VOLUME_125,DEAD_STAND_VOLUME_175,CROWN_CLOSURE,EARLIEST_NONLOGGING_DIST_TYPE'
def vri(p):
    q = urllib.parse.urlencode({'service': 'WFS', 'version': '2.0.0', 'request': 'GetFeature', 'typeName': 'pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY',
        'outputFormat': 'application/json', 'srsName': 'EPSG:3005', 'propertyName': FIELDS,
        'CQL_FILTER': f"INTERSECTS(GEOMETRY,SRID=3005;POINT({p['x']} {p['y']}))"})
    for attempt in range(3):
        try:
            d = json.load(urllib.request.urlopen('https://openmaps.gov.bc.ca/geo/pub/wfs?' + q, timeout=60))
            return d['features'][0]['properties'] if d['features'] else None
        except Exception as e:
            err = e
    return {'error': str(err)}
with ThreadPoolExecutor(6) as ex:
    for p, v in zip(plots, ex.map(vri, plots)): p['vri'] = v
t = Transformer.from_crs(3005, 4326, always_xy=True)
for p in plots:
    lon, lat = t.transform(p['x'], p['y'])
    p['lon'], p['lat'] = lon, lat
    year = min(max(int(p['lidar'][:4]), 2015), 2024)
    tlat = math.ceil(lat / 10) * 10; tlon = math.floor(lon / 10) * 10
    url = f"https://dap.ceda.ac.uk/neodc/esacci/biomass/data/agb/maps/v7.0/geotiff/{year}/N{tlat:02d}W{abs(tlon):03d}_ESACCI-BIOMASS-L4-AGB-MERGED-100m-{year}-fv7.0.tif"
    try:
        with rasterio.open('/vsicurl/' + url) as ds:
            p['cci'] = float(next(ds.sample([(lon, lat)]))[0]); p['cci_year'] = year
    except Exception as e:
        p['cci'] = None; p['cci_err'] = str(e)[:100]
print(sum(1 for p in plots if p['vri'] and 'error' not in p['vri']), 'with VRI;', sum(1 for p in plots if p.get('cci') is not None), 'with CCI')
json.dump(plots, open(f'{S}/vexp/plots_all.json', 'w'))
