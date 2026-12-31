from sources import *
from shapely.geometry import shape, Polygon
from shapely import make_valid,union_all,STRtree
from shapely.ops import transform
from pyproj import Transformer
import collections, math, re, io
import numpy as np
import rasterio,geopandas as gpd
import area_products_job as job

def polygons():
    info=source['operatingAreas']
    data=get(info['url'],service='WFS',version='2.0.0',request='GetFeature',typeNames=info['layer'],outputFormat='application/json',srsName='EPSG:3005',propertyName='BCTS_OA_SYSID,OPERATING_AREA_NAME,FEATURE_AREA_SQM,SHAPE')
    fs=data['features'];assert len(fs)==len(records)==data.get('numberMatched',len(fs))
    output={}; project=Transformer.from_crs(3005,3153,always_xy=True).transform
    for f in fs:
        p=f['properties'];i=p['BCTS_OA_SYSID'];a=records[i]
        assert i not in output and (p['OPERATING_AREA_NAME'] or '').strip()==a['name'].strip(),(i,p['OPERATING_AREA_NAME'],a['name'])
        g=make_valid(shape(f['geometry']));assert abs(g.area/10000-a['area_ha'])<0.11,(i,g.area,a['area_ha'])
        output[i]=transform(project,g)
    print('full detail IDs, names and areas verified',len(output));return output

def audit(shapes):
    old=gpd.read_file(O/'operating_areas.gpkg').to_crs(3153)
    prev={};byname=collections.defaultdict(list)
    for i,a in records.items():
        if a['field_team']=='Prince George': byname[a['name']].append(i)
    assert sum(map(len,byname.values()))==64 and len(byname)==41
    assert set(byname)-set(old.OPERATING_)=={'McLeod','Penny','Firth','Eaglet','Saxton','Summit Lake','Renolds'}
    assert len(old)==sum(len(byname[n]) for n in set(old.OPERATING_))
    for name,ids in byname.items():
        if name not in set(old.OPERATING_):continue
        g=old[old.OPERATING_==name].geometry.union_all();p=union_all([shapes[i] for i in ids]);delta=p.symmetric_difference(g).area/p.area
        if delta>0.00001:print('difference',name,round(delta,6))
        assert g.buffer(10).covers(p) and p.buffer(10).covers(g),(name,delta,g.hausdorff_distance(p))
    for f in sorted((O/'status').glob('*/status.json')):
        s=read(f)
        if s['phase']!='complete':continue
        path=O/'products'/s['folder']; j=read(path/'run.json');name=s['area'];assert not j['missing'] and j['tiles']==j['tiles_made']==s['expected_tiles']
        with rasterio.open(path/'chm.tif') as ds:
            assert ds.crs.to_epsg()==3153 and ds.res==(1,1) and np.isnan(ds.nodata) and j['mosaic']['chm_filled']>0
            assert ds.shape==(j['mosaic']['height'],j['mosaic']['width'])
            if not np.isfinite(ds.read(1,out_shape=(500,500))).any():print('sparse',name)
        prev[name]={'kind':'PAVICS','path':str(path/'chm.tif'),'tiles':j['tiles_made']}
    assert len(prev)==25,len(prev)
    for name,folder,n in [('Eaglet','eaglet-lidar/mosaic/eaglet_chm_1m.tif',122),('Renolds','Renolds_LiDAR_2025_1m/chm.tif',61),('Saxton','Saxton_LiDAR_2024_1m/chm.tif',262),('Summit Lake','Summit_Lake_LiDAR_2025_1m/chm.tif',203)]:
        prev[name]={'kind':'Drive','path':folder,'tiles':n}
    prior={i:dict(v,name=name) for name,v in prev.items() for i in byname[name] if records[i]['surveys']}
    print('previous',len(prev),len(prior));save(R/'prior.json',prior);return prior
if __name__=='__main__':audit(polygons())
