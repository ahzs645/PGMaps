from pathlib import Path
import json, urllib.parse, urllib.request, time, hashlib, sys, os
R=Path(__file__).resolve().parent
O=R.parent/'bcts-pg-lidar-2026-12-10'
C=O/'production/scripts/lidar/speed/fieldwork'
B=O/'.engine/rs_tile'
sys.path[:0]=[str(C),str(O)]
def read(p): return json.loads(p.read_bytes())
def save(p,obj):
    p.parent.mkdir(exist_ok=True,parents=True)
    t=p.with_suffix(p.suffix+'.tmp');t.write_text(json.dumps(obj,ensure_ascii=False,indent=1));t.replace(p)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(R/'coverage.json')=='3b560e27308ac82fc1df67a8341265706e071bcfcb992946b9dd96f432e374f2'
cover=read(R/'coverage.json'); records={a['oa_id']:a for a in cover['records']}; assert len(records)==700
source=cover['sources']; url=source['lidarIndex']['url']+'/4/query'
def get(u,**q):
    for i in range(6):
        try:
            with urllib.request.urlopen(u+'?'+urllib.parse.urlencode(q),timeout=150) as resp: x=json.load(resp)
            if 'error' in x:raise ValueError(str(x['error'])[:350])
            return x
        except Exception as e:
            if i==5:raise
            print('retry',i,str(e)[:220],flush=True);time.sleep(3*2**i)
def index():
    d=R/'index';d.mkdir(exist_ok=True)
    n=get(url,where='1=1',returnCountOnly='true',f='json')['count']; print('count',n)
    last=-1; total=0
    while total<n:
        p=d/f'{last}.json'
        if p.is_file():fs=read(p)
        else:
            fs=get(url,f='json',where=f'OBJECTID>{last}',outFields='OBJECTID,filename,maptile,year,s3Url',orderByFields='OBJECTID',resultRecordCount=2000,returnGeometry='true',outSR=4326)['features']
            assert fs and all(f['geometry']['rings'] for f in fs)
            save(p,fs)
        ids=[a['attributes']['OBJECTID'] for a in fs];assert ids[0]>last and ids==sorted(set(ids));last=ids[-1];total+=len(fs);print(total,last)
    assert total==n==get(url,where='1=1',returnCountOnly='true',f='json')['count'];save(d/'done',{'count':n,'last':last})
if __name__=='__main__':index()
