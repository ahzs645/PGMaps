"""Resume provincial BCTS CHMs using the PAVICS production rs_tile and writer."""
from sources import *
APP=Path(__file__).resolve().parent
B=APP.parent/'rust'/'rs_tile'
import concurrent.futures as cf, threading, subprocess, re, struct, shutil, time, csv, traceback
import area_products_job as job, area_rs_job as ar
import rasterio, psutil, numpy as np
from rasterio.transform import from_origin
from pyproj import Transformer
from datetime import datetime, timezone

def now(): return datetime.now(timezone.utc).isoformat(timespec='seconds')
def log(*v): print(now(),*v,flush=True)
def event(kind,**data):
    with (R/'events.jsonl').open('a') as f: f.write(json.dumps(dict(utc=now(),event=kind,**data))+'\n')
def plan(i):return read(R/'plans'/f'{i}.json')
def dest(i):return R/'products'/f'OA-{i:04d}'
def tilefile(d,s):return d/'tiles'/f'{s}_bem_chm.tif'
def receipt(d,s):return d/'receipts'/f'{s}.json'
def checktile(path,t):
    x,y,w,h=t['grid']
    with rasterio.open(path) as ds:
        assert ds.count==2 and ds.crs.to_epsg()==3153 and ds.shape==(h,w) and ds.transform==from_origin(x,y,1,1),path
        assert ds.dtypes==('float32','float32') and np.isnan(ds.nodata)
        z=ds.read(2);v=z[np.isfinite(z)];assert not np.isinf(z).any() and (v.size==0 or (v.min()>=0 and v.max()<=80.01)),path
        return int(v.size)
def metadata(ts):
    by={t['sheet']:t for t in ts}
    assert len(by)==len(ts)
    for s,t in by.items():
        t['neighbours']=[k for k,u in by.items() if k!=s and ar.touches(t['grid'],u['grid'])]
        t['signature']=hashlib.sha256(json.dumps([(by[k]['filename'],by[k]['grid']) for k in [s,*t['neighbours']]]).encode()).hexdigest()
    return by
def valid(d,s,t):
    p=tilefile(d,s);m=receipt(d,s)
    if not (p.is_file() and m.is_file()):return False
    a=read(m)
    return a['signature']==t['signature'] and a['bytes']==p.stat().st_size and sha(p)==a['sha256']
def record(d,t,source,**kwargs):
    s=t['sheet'];p=tilefile(d,s)
    cells=checktile(p,t)
    save(receipt(d,s),dict(sheet=s,file=t['filename'],signature=t['signature'],year=t['year'],neighbours=t['neighbours'],sha256=sha(p),bytes=p.stat().st_size,cells=cells,source=source,utc=now(),**kwargs))
# The release checks select each setting independently before a new queue starts.
CACHE_UTM = True
DIRECT_RETURNS = True
RAM_BUDGET = 0
FUSE_LAZ = False
SKIP_UNUSED_EDGES = False

READ_BATCH_POINTS = 2000000

def engine(args,cores,fds=()):
    threads=str(len(cores.split(',')))
    p=subprocess.run(['taskset','-c',cores,B,*args,'--threads',threads],pass_fds=fds,capture_output=True,text=True,timeout=1800,env=dict(os.environ,RAYON_NUM_THREADS=threads,READ_BATCH_POINTS=str(READ_BATCH_POINTS)))
    if p.returncode:raise RuntimeError(str(p.returncode)+' '+p.stderr[-950:])
    return json.loads(p.stdout.strip().splitlines()[-1])
def download_url(url):
    # Some LidarBC object names end in a literal " (2).laz". Preserve the
    # catalogue key, plan signature and any escapes already in the URL.
    assert urllib.parse.urlsplit(url).hostname=='nrs.objectstore.gov.bc.ca' and url.startswith('https://')
    return url.replace(' ', '%20')

def response_info(path):
    """Only a single, strong validator and an unencoded byte stream are resumable."""
    from email.parser import BytesHeaderParser
    if not path.is_file():
        return None
    raw = path.read_bytes().replace(b'\r\n', b'\n').strip().split(b'\n\n')[-1]
    status, _, data = raw.partition(b'\n')
    if not status.startswith(b'HTTP/'):
        return None
    fields = BytesHeaderParser().parsebytes(data)
    if fields.defects or fields.get('Content-Encoding', 'identity').lower() != 'identity':
        return None
    if 'Transfer-Encoding' in fields or any(len(fields.get_all(k, ())) != 1 for k in ('ETag', 'Content-Length')):
        return None
    tag, size = fields['ETag'], fields['Content-Length']
    if not re.fullmatch(r'"[!#-~]+"', tag) or not re.fullmatch(r'[0-9]{1,16}', size):
        return None
    return tag, int(size), fields.get_all('Content-Range', [])

def transfer(t, local, url):
    # Retain a prefix only within this invocation. Stale scratch cannot be
    # associated unambiguously with the current request after a restart.
    part = local/'source.laz.part'
    tail = local/'range.tmp'
    headers = local/'response.tmp'
    resume = None
    part.unlink(missing_ok=True)
    try:
        for attempt in range(4):
            headers.unlink(missing_ok=True)
            tail.unlink(missing_ok=True)
            cmd = ['curl','-fsS','--connect-timeout','30','--max-time','1200',
                   '--dump-header',headers,'--write-out','%{http_code} %{size_download}']
            if resume:
                offset, total, tag = resume
                cmd += ['--range',f'{offset}-','--header','If-Match: '+tag]
            else:
                part.unlink(missing_ok=True)
            dest = tail if resume else part
            try:
                result = subprocess.run([*cmd,'-o',dest,url],capture_output=True,text=True,timeout=1220)
            except subprocess.TimeoutExpired:
                result = subprocess.CompletedProcess(cmd,28,'','transfer timeout')
            code = result.returncode
            tokens = result.stdout.split()
            http = int(tokens[0]) if tokens and tokens[0].isdigit() else 0
            size = dest.stat().st_size if dest.exists() else 0
            counted = len(tokens)==2 and tokens[1].isdigit() and int(tokens[1])==size
            transient = code in (5,6,7,16,18,28,35,52,55,56,92) or http in (408,429,500,502,503,504)
            reason = f'curl {code}, HTTP {http} '+result.stderr[-240:]
            if resume:
                # A changed object, ignored Range, short body or different
                # validator must never be appended, even on a successful curl.
                expected = (tag,total-offset,[f'bytes {offset}-{total-1}/{total}'])
                if (code==0 and http==206 and counted and size==total-offset
                        and response_info(headers)==expected and part.stat().st_size==offset):
                    with part.open('ab') as out, tail.open('rb') as src:
                        shutil.copyfileobj(src,out,1024**2)
                    if part.stat().st_size==total:
                        event('download_resumed',sheet=t['sheet'],saved=offset,total=total)
                        return part
                resume = None
                transient = True
            elif http==200:
                if code==0 and counted and size>=227:
                    return part
                info = response_info(headers)
                if (transient and attempt<2 and counted and info and not info[2]
                        and 227<=size<info[1]):
                    resume = (size,info[1],info[0])
                transient = True
            if not transient or attempt==3:
                raise OSError(t['sheet']+' '+reason)
            delay = (2,6,18)[attempt]
            event('download_retry',sheet=t['sheet'],attempt=attempt+2,delay_s=delay,reason=reason)
            time.sleep(delay)
    except BaseException:
        part.unlink(missing_ok=True)
        raise
    finally:
        headers.unlink(missing_ok=True)
        tail.unlink(missing_ok=True)

def fetch(t,local):
    target=local/'source.laz';mark=local/'download.ok'
    url=download_url(t['laz']); start=time.monotonic()
    if mark.exists():
        assert mark.read_text()==t['filename']
        try:
            return validate_source(t,target,time.time())
        except (OSError,AssertionError,ValueError,struct.error):
            mark.unlink(missing_ok=True)
    part=transfer(t,local,url)
    try:
        details=validate_source(t,part,time.time()-(time.monotonic()-start))
        part.replace(target); temp=local/'download.ok.tmp';temp.write_text(t['filename']);temp.replace(mark)
        return details
    finally:
        part.unlink(missing_ok=True)

def validate_source(t,target,start):
    tagged=False
    with target.open('r+b') as f:
        head=f.read(375);assert head[:4]==b'LASF'
        h=struct.unpack_from('<H',head,94)[0];offset=struct.unpack_from('<I',head,96)[0]
        f.seek(h);vlr=f.read(min(200000,offset-h));z=re.search(rb'UTM zone (\d+)',vlr)
        zone=int(z[1]) if z else 10
        match=re.search(r'utm(\d+)',t['filename'],re.I)
        xmax,xmin,ymax,ymin=struct.unpack_from('<4d',head,179)
        x,y,w,hh=t['grid']
        # The deployed reader takes the first "UTM zone N" in the VLRs, else zone 10.
        # A listed flight sometimes has no WKT. Require a unique zone by footprint.
        if '_bcalb_' in t['filename'].lower():
            assert z is None and match is None and xmin<=xmax and ymin<=ymax
            if not (x-100 <= xmin <= xmax <= x+w+100 and y-hh-100 <= ymin <= ymax <= y+100):
                raise ValueError('Albers bounds differ from tile '+t['filename'])
            return dict(download_s=round(time.time()-start,2),download_bytes=target.stat().st_size,zone='BC Albers',scratch_zone_tag=False)
        def projects(n):
            proj=Transformer.from_crs(32600+n,3153,always_xy=True)
            xx,yy=proj.transform((xmax+xmin)/2,(ymax+ymin)/2)
            return x-100<xx<x+w+100 and y-hh-100<yy<y+100
        guess=int(match[1]) if match else zone
        if not projects(guess):raise ValueError(f"Footprint mismatch {t['filename']} zone={guess} grid={t['grid']}")
        if z and zone!=guess:raise ValueError(f"Conflicting UTM metadata {t['filename']}")
        if zone!=guess:
            assert match and not z and 7<=guess<=11
            assert [n for n in range(7,12) if projects(n)]==[guess]
            assert len(vlr)>=54 and struct.unpack_from('<I',head,100)[0]>0
            # Scratch copy only. Replace only the 32-byte, free-text description
            # of VLR 1, leaving LAS point data, VLR payloads and offsets unchanged.
            f.seek(h+22);f.write(f'UTM zone {guess}N'.encode().ljust(32,bytes(1)))
            tagged=True;zone=guess
    return dict(download_s=round(time.time()-start,2),download_bytes=target.stat().st_size,zone=zone,scratch_zone_tag=tagged)
def decode(t,by,work,need_ret,store,cores):
    from return_store import return_size
    s=t['sheet'];local=work/s;grid=','.join(map(str,t['grid']))
    args=[local/'source.laz',local/'read','--albers','--grid',grid,'--border-out',local/'edge.border','--border-boxes',ar.border_boxes(t,by).strip('"')]
    if '_bcalb_' in t['filename'].lower():args.remove('--albers')
    elif CACHE_UTM:args.append('--cache-utm')
    if FUSE_LAZ:args.append('--fuse-laz')
    ram=False
    fds=()
    if need_ret:
        key=local/'r.ret'
        if store.budget:
            ram=store.allocate(key,return_size(local/'source.laz'))
        target,fds=store.handle(key)
        args+=['--dump-returns',target]
    v=engine([*args,'--read-only'],cores,fds)
    if need_ret:
        assert Path(target).stat().st_size==32+13*v['returns_kept']
    (local/'download.ok').unlink(missing_ok=True)
    (local/'source.laz').unlink()
    return dict(returns=v['returns_kept'],read_s=v['timings_s']['total_s'],
                scratch='ram' if ram else 'disk' if need_ret else 'border',
                utm_cache='utm_table_s' in v['timings_s'],dump_s=v['timings_s'].get('dump_returns_s',0))
def produce(t,work,d,details,store,cores):
    start=time.time();s=t['sheet'];local=work/s;grid=','.join(map(str,t['grid']))
    target,fds=store.handle(local/'r.ret')
    args=['x',local/'out','--returns',target,'--grid',grid]
    if SKIP_UNUSED_EDGES:args.append('--skip-unused-edges')
    if DIRECT_RETURNS:args.append('--direct-returns')
    edge=[work/k/'edge.border' for k in t['neighbours']]
    assert all(p.is_file() for p in edge)
    if edge:args+=['--neighbours',','.join(map(str,edge))]
    v=engine(args,cores,fds)
    p=tilefile(d,s);tmp=p.with_suffix('.part.tif')
    job.write_tile_tif(local/'out',tmp);tmp.replace(p)
    record(d,t,'rs_tile',engine_release=APP.parent.name,**details,products_s=round(time.time()-start,2),neighbour_returns=v['neighbour_returns'],load_s=v['timings_s']['load_returns_s'])
    store.discard(local/'r.ret')
    return s
