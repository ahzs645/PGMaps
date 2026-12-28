from production_tiles import *
from canopy_only import mosaic_in_windows
from rasterio.features import geometry_mask
from rasterio.windows import bounds
from shapely import box
from shapely.prepared import prep
from shapely.geometry import mapping

def verify(g,path,n,expected):
    start=time.time();valid=0;inside=0;area=0;lo=100.;hi=-1.;gs=mapping(g);prepared=prep(g)
    with rasterio.open(path) as ds:
        assert ds.count==1 and ds.crs.to_epsg()==3153 and np.isnan(ds.nodata)
        assert ds.dtypes==('float32',) and ds.transform==from_origin(expected['x0'],expected['y1'],1,1)
        assert ds.shape==(expected['height'],expected['width'])
        assert 'LERC' in ds.compression.name.upper(),ds.compression
        assert ds.tags(ns='IMAGE_STRUCTURE').get('LAYOUT')=='COG'
        for _,window in ds.block_windows(1):
            ab=box(*bounds(window,ds.transform));z=ds.read(1,window=window)
            assert not np.isinf(z).any();finite=np.isfinite(z);valid+=int(finite.sum())
            if not prepared.intersects(ab):continue
            if not prepared.contains(ab):
                mask=geometry_mask([gs],out_shape=z.shape,transform=ds.window_transform(window),invert=True)
                finite &= mask;area+=int(mask.sum())
            else:area+=z.size
            if finite.any():
                vals=z[finite];inside+=int(vals.size);lo=min(lo,float(vals.min()));hi=max(hi,float(vals.max()))
        assert valid==expected['chm_filled'],(valid,expected)
        assert abs(area-g.area)<max(500.,g.area*.002),(area,g.area)
        if inside:assert lo>=-0.006 and hi<=80.01,(lo,hi)
        return dict(filled_with_buffer=valid,inside_cells=area,inside_valid=inside,inside_valid_ha=round(inside/10000,4),
            percent=round(100*inside/max(1,area),5),min_m=lo if inside else None,max_m=hi if inside else None,
            compression=ds.compression.name,shape=ds.shape,checked_tiles=n,seconds=round(time.time()-start,2))
def assemble(i,g,by,d,work,fmt):
    ordered=sorted(by.values(),key=lambda t:(-round(t['grid'][1]/500),t['grid'][0]))
    assert all(valid(d,s,t) for s,t in by.items())
    out=work/'mosaic';out.mkdir(parents=True,exist_ok=True)
    params={k.lower():v for k,v in (o.split('=') for o in job.format_options(fmt))}
    start=time.time()
    with rasterio.Env(GDAL_CACHEMAX=512*1024**2,GDAL_NUM_THREADS='1'):
        stats=mosaic_in_windows(ordered,d/'tiles',g,100.,out,params)
        elapsed=round(time.time()-start,2)
        z=out/'chm.tif';v=verify(g,z,len(by),stats)
    result=dict(mosaic=stats,mosaic_seconds=elapsed,verification=v,sha256=sha(z),bytes=z.stat().st_size)
    z.replace(d/'chm.tif')
    return result
