from outlines import *
from unittest.mock import patch
from shapely.geometry import box

def build():
    d=R/'index';done=read(d/'done');fs=[];last=-1
    while len(fs)<done['count']:
        fs.extend(read(d/f'{last}.json'));last=fs[-1]['attributes']['OBJECTID']
    assert len(fs)==done['count'] and last==done['last']
    tree=STRtree([Polygon(f['geometry']['rings'][0]) for f in fs]);print('indexed',len(fs))
    def page(req,timeout):
        assert req.full_url==url
        q=urllib.parse.parse_qs(req.data.decode());offset=int(q['resultOffset'][0]);size=int(q['resultRecordCount'][0])
        ids=sorted(tree.query(box(*map(float,q['geometry'][0].split(','))),predicate='intersects'))
        return io.BytesIO(json.dumps({'features':[fs[k] for k in ids[offset:offset+size]]}).encode())
    shapes=polygons();prior=audit(shapes);todo=[]
    for i,a in records.items():
        if not a['surveys'] or i in prior:continue
        g=shapes[i]
        with patch('urllib.request.urlopen',page):tiles,listed=job.index_tiles(g,125.)
        assert tiles and any(t['inside'] for t in tiles),i
        for t in tiles:
            u=urllib.parse.urlsplit(t['laz']);assert u.scheme=='https' and u.hostname=='nrs.objectstore.gov.bc.ca' and re.fullmatch(r'[\w.-]+',t['sheet']) and t['filename'].lower().endswith('.laz'),(i,t)
        x,y,X,Y=g.buffer(100).bounds
        entry=dict(id=i,name=a['name'],business=a['business_area_code'],area_ha=a['area_ha'],listed_ha=a['pointcloud_ha'],tiles=len(tiles),inside=sum(int(t['inside']) for t in tiles),grid_mpix=round((X-x)*(Y-y)/1e6,1))
        save(R/'plans'/f'{i}.json',dict(spec=entry,listed=listed,tiles=tiles,geometry_digest=hashlib.sha256(g.wkb).hexdigest()))
        todo.append(entry);print(i,a['name'],len(tiles),entry['grid_mpix'])
    todo.sort(key=lambda a:(a['tiles']+a['grid_mpix']/75,a['id']))
    assert len(todo)+len(prior)==sum(bool(a['surveys']) for a in records.values())==433
    save(R/'queue.json',todo);print('queue',len(todo),'tiles',sum(a['tiles'] for a in todo))
if __name__=='__main__':build()
