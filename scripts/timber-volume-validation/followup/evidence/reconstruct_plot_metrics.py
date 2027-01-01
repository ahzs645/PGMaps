"""Reconstruct published study inputs; download CSM ZIP members only, never raw LiDAR."""
from __future__ import annotations
import collections, concurrent.futures, csv, hashlib, io, json, math, pathlib, time, urllib.parse, urllib.request, warnings
import numpy as np
import rasterio
from rasterio.windows import Window
from remotezip import RemoteZip
from pyproj import Transformer

ROOT = pathlib.Path(__file__).parent
OUT = ROOT/'vexp'
CSM = OUT/'csm'
CSM.mkdir(parents=True, exist_ok=True)
P = [p for p in json.loads((OUT/'plot_volumes.json').read_text()) if -10 <= p['gap'] <= 2 and p['ntwb125'] is not None]
TILES = {p['tile']:p for p in P}

def archive(p):
    tile = p['tile']; path=CSM/f'{tile}.tif'; meta_path=CSM/f'{tile}.metadata.json'; names_path=CSM/f'{tile}.names.csv'
    if not (path.exists() and meta_path.exists() and names_path.exists()):
        for attempt in range(3):
            try:
                with RemoteZip(p['url'], timeout=45) as z:
                    candidates=[n for n in z.namelist() if n.endswith('.tif') and '_csm_' in n]
                    names=[n for n in z.namelist() if n.endswith('_names.csv')]
                    if len(candidates)!=1 or len(names)!=1: raise ValueError(f'{tile}: ambiguous CSM/name members')
                    payload=z.read(candidates[0]); names_bytes=z.read(names[0])
                    path.write_bytes(payload); names_path.write_bytes(names_bytes)
                    meta=dict(tile=tile,url=p['url'],csm_member=candidates[0],names_member=names[0],bytes=len(payload),sha256=hashlib.sha256(payload).hexdigest(),names_sha256=hashlib.sha256(names_bytes).hexdigest())
                    meta_path.write_text(json.dumps(meta,indent=2))
                break
            except Exception as e:
                if attempt==2: return tile,{'error':str(e)}
    meta=json.loads(meta_path.read_text())
    band_rows=list(csv.DictReader(io.StringIO(names_path.read_text(encoding='utf-8-sig'))))
    band_rows.sort(key=lambda r:int(r['bandno']))
    with rasterio.open(path) as ds:
        if ds.count!=len(band_rows): raise ValueError(f'{tile}: {ds.count} raster bands but {len(band_rows)} names')
        if [int(r['bandno']) for r in band_rows] != list(range(1,ds.count+1)): raise ValueError('nonsequential bands')
        meta.update(bands=band_rows,crs=str(ds.crs),epsg=ds.crs.to_epsg(),width=ds.width,height=ds.height,transform=list(ds.transform),nodata=ds.nodata)
    meta_path.write_text(json.dumps(meta,indent=2))
    return tile,meta

FIELD_NAMES=['FEATURE_ID','BCLCS_LEVEL_2','PROJ_AGE_1','PROJ_HEIGHT_1','PROJ_HEIGHT_2','SPECIES_CD_1','SPECIES_PCT_1','PROJECTED_DATE','REFERENCE_YEAR','INTERPRETATION_DATE','HARVEST_DATE','LIVE_STAND_VOLUME_125','LIVE_STAND_VOLUME_175','LIVE_STAND_VOLUME_225','DEAD_STAND_VOLUME_125','DEAD_STAND_VOLUME_175','CROWN_CLOSURE','BASAL_AREA','VRI_LIVE_STEMS_PER_HA','EARLIEST_NONLOGGING_DIST_TYPE','EARLIEST_NONLOGGING_DIST_DATE']
VRI=OUT/'vri';VRI.mkdir(exist_ok=True)
def vri(p):
    path=VRI/f"{p['site']}.json"
    if path.exists():return p['site'],json.loads(path.read_text())
    q=urllib.parse.urlencode(dict(service='WFS',version='2.0.0',request='GetFeature',typeName='pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY',outputFormat='application/json',srsName='EPSG:3005',propertyName=','.join(FIELD_NAMES),CQL_FILTER=f"INTERSECTS(GEOMETRY,SRID=3005;POINT({p['x']} {p['y']}))"))
    url='https://openmaps.gov.bc.ca/geo/pub/wfs?'+q
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url,timeout=45) as response:payload=json.load(response)
            if 'features' not in payload:raise ValueError(str(payload)[:200])
            out=dict(properties=payload['features'][0]['properties'] if payload['features'] else None,feature_count=len(payload['features']),request_url=url,retrieved_utc=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()))
            path.write_text(json.dumps(out,indent=2));return p['site'],out
        except Exception as e:
            if attempt==2:return p['site'],dict(properties=None,error=str(e),request_url=url)

tile_meta={};vri_meta={}
with concurrent.futures.ThreadPoolExecutor(8) as pool:
    futures={pool.submit(archive,p):('tile',tile) for tile,p in TILES.items()}
    futures.update({pool.submit(vri,p):('vri',p['site']) for p in P})
    done=collections.Counter()
    for f in concurrent.futures.as_completed(futures):
        kind,key=futures[f]
        try:
            key,record=f.result()
        except Exception as e:record={'error':str(e)}
        (tile_meta if kind=='tile' else vri_meta)[key]=record
        done[kind]+=1
        if done[kind]%10==0 or 'error' in record:print(kind,done[kind],key,record.get('error','OK'),flush=True)

visits={};headers={};plot_headers=collections.defaultdict(list);compiled=collections.defaultdict(dict)
for kind in ['np','psp']:
    for row in csv.DictReader((ROOT/'plots'/f'{kind}_faib_header.csv').open(encoding='utf-8-sig')):headers[(kind,row['SITE_IDENTIFIER'])]=row
    for row in csv.DictReader((ROOT/'plots'/f'{kind}_faib_sample_byvisit.csv').open(encoding='utf-8-sig')):visits[(kind,row['CLSTR_ID'])]=row
    for row in csv.DictReader((ROOT/'plots'/f'{kind}_faib_plot_header.csv').open(encoding='utf-8-sig')):plot_headers[(kind,row['CLSTR_ID'])].append(row)
    for row in csv.DictReader((ROOT/'plots'/f'{kind}_faib_compiled_smries.csv').open(encoding='utf-8-sig')):compiled[(kind,row['CLSTR_ID'])][row['UTIL']]=row

def finite_or_none(x):return float(x) if np.isfinite(x) else None
def enrich(p):
    key=(p['kind'],p['clstr'])
    p['plot_header']=headers[(p['kind'],p['site'])];p['visit']=visits[key];p['subplots']=plot_headers[key];p['compiled_by_util']=compiled[key]
    p['vri']=vri_meta[p['site']].get('properties');p['vri_read_metadata']={k:v for k,v in vri_meta[p['site']].items() if k!='properties'}
    p['cci']=None;p['cci_note']='Not requested in this rerun; focus is direct volume and calibrated models.'
    meta=tile_meta[p['tile']];p['csm_archive']=meta
    if 'error' in meta:p['csm1']={};p['csm9']={};return p
    names=[b['bandname'] for b in meta['bands']]
    with rasterio.open(CSM/f"{p['tile']}.tif") as ds:
        # The original scripts treated Albers coordinates as interchangeable. Record both native
        # row/column positions; use the published BC Albers coordinate transformed to the raster CRS.
        x,y=Transformer.from_crs(3005,ds.crs,always_xy=True).transform(p['x'],p['y'])
        r,c=ds.index(x,y);legacy_r,legacy_c=ds.index(p['x'],p['y'])
        arr=ds.read(window=Window(c-1,r-1,3,3),boundless=True,masked=True).astype(float).filled(np.nan)
        with warnings.catch_warnings():
            warnings.simplefilter('ignore',RuntimeWarning)
            mean=np.nanmean(arr,axis=(1,2))
        p['csm1']={names[i]:finite_or_none(arr[i,1,1]) for i in range(ds.count)}
        p['csm9']={names[i]:finite_or_none(mean[i]) for i in range(ds.count)}
        if (r,c)==(legacy_r,legacy_c):
            p['csm1_legacy']=dict(p['csm1']);p['csm9_legacy']=dict(p['csm9'])
        else:
            legacy=ds.read(window=Window(legacy_c-1,legacy_r-1,3,3),boundless=True,masked=True).astype(float).filled(np.nan)
            with warnings.catch_warnings():
                warnings.simplefilter('ignore',RuntimeWarning)
                legacy_mean=np.nanmean(legacy,axis=(1,2))
            p['csm1_legacy']={names[i]:finite_or_none(legacy[i,1,1]) for i in range(ds.count)}
            p['csm9_legacy']={names[i]:finite_or_none(legacy_mean[i]) for i in range(ds.count)}
        p['csm9_valid_counts']={names[i]:int(np.isfinite(arr[i]).sum()) for i in range(ds.count)}
        p['csm_cell']=list(ds.res);p['csm_support']=dict(crs=str(ds.crs),source_crs='EPSG:3005',x=x,y=y,row=r,col=c,legacy_row=legacy_r,legacy_col=legacy_c,centre_in_raster=0<=r<ds.height and 0<=c<ds.width,single_cell_area_ha=abs(ds.res[0]*ds.res[1])/10000,nominal_9cell_area_ha=9*abs(ds.res[0]*ds.res[1])/10000)
    p['lon'],p['lat']=Transformer.from_crs(3005,4326,always_xy=True).transform(p['x'],p['y'])
    return p

with concurrent.futures.ThreadPoolExecutor(8) as pool:
    P=list(pool.map(enrich,P))
def clean(value):
    if isinstance(value,dict):return {k:clean(v) for k,v in value.items()}
    if isinstance(value,(list,tuple)):return [clean(v) for v in value]
    if isinstance(value,float) and not math.isfinite(value):return None
    return value
P=clean(P);tile_meta=clean(tile_meta)
(OUT/'plots_all.json').write_text(json.dumps(P,indent=2,allow_nan=False))
(OUT/'tile-manifest.json').write_text(json.dumps(tile_meta,indent=2,allow_nan=False))
summary=dict(rows=len(P),unique_sites=len(set(p['site'] for p in P)),unique_tiles=len(TILES),tiles_failed=sum('error' in m for m in tile_meta.values()),vri_failed=sum('error' in m for m in vri_meta.values()),coordinate_cell_changes=sum(p.get('csm_support',{}).get('row')!=p.get('csm_support',{}).get('legacy_row') or p.get('csm_support',{}).get('col')!=p.get('csm_support',{}).get('legacy_col') for p in P),est=dict(collections.Counter(p['est'] for p in P)),bands=dict(collections.Counter(len(m.get('bands',[])) for m in tile_meta.values())),notes=['Fresh retrieval; original work-directory files/hashes were not committed, so exact archival input identity cannot be verified.','CCI intentionally not fetched.','Metrics use boundless 3x3 extraction and per-archive band names; retain per-band valid-cell counts.'])
(OUT/'reconstruction-summary.json').write_text(json.dumps(summary,indent=2))
print(json.dumps(summary,indent=2),flush=True)
