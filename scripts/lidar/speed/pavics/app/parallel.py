"""One resumable BCTS queue. Run with sh start.sh. No old production writes."""
from shared_workers import *
reuse_lock=threading.Lock()
from outlines import polygons
from collections import Counter
import fcntl
import tempfile

fmt='lerc-deflate'
queue=read(R/'queue.json')
prior={int(k):v for k,v in read(R/'prior.json').items()}
specs={a['id']:a for a in queue}
assert not prior.keys() & specs.keys() and len(prior)==48 and len(specs)==385
assert prior.keys() | specs.keys()=={i for i,r in records.items() if r['surveys']}
assert sum(a['tiles'] for a in queue)==30209 and __debug__
# TSN covers the DJA and DVA field teams of Stuart - Nechako.
PRIORITY_BUSINESS = 'TSN'
deferred=set()
finished={};problems={};match={};workroot=R/'scratch'
def snapshot(phase,active=()):
    counts=Counter(j['state'] for j in finished.values())
    summary=dict(phase=phase,updated_utc=now(),pid=os.getpid(),previous_ids=len(prior),previous_mosaics=29,
        no_published_overlap=267,candidates=433,planned=len(queue),verified=counts['complete'],no_points_inside=counts['no_data'],
        failures=len(problems),pending=len(queue)-len(finished)-len(problems)-len(deferred),
        deferred_faib_ids=sorted(deferred),planned_tile_entries=30209,
        priority_business=PRIORITY_BUSINESS,priority_pending_ids=[i for i in remaining(True) if i not in problems],
        checked_tile_entries=sum(j['spec']['tiles'] for j in finished.values()),active=active[0] if active else None,active_ids=list(active),
        issues=problems,most_recent=[(i,j['spec']['name'],j['state'],j['verification']['inside_valid_ha']) for i,j in list(finished.items())[-8:]])
    save(R/'summary.json',summary)
    p=R/'areas.csv';temp=p.with_suffix('.tmp')
    with temp.open('w',newline='',encoding='utf-8-sig') as f:
        w=csv.writer(f);w.writerow(['oa_id','business_area','field_team','name','area_ha','listed_ha','status','tiles','valid_CHM_ha','valid_pct','location','issue'])
        for i,r in records.items():
            status='queued' if i in specs else 'no_listed_point_cloud';n=specs.get(i,{}).get('tiles','');ha=pct=loc=err=''
            if i in prior:
                old=prior[i];status='previous_'+old['kind'];loc=old['path']
            elif i in finished:
                j=finished[i];status=j['state'];v=j['verification'];ha=v['inside_valid_ha'];pct=v['percent'];loc=str((dest(i)/'chm.tif').relative_to(R))
            elif i in problems:status='failed';err=problems[i]
            elif i in deferred:status='deferred_faib'
            elif i in active:status='active'
            elif i in (427,469) and (dest(i)/'restored.json').exists():status='ready_to_mosaic'
            w.writerow([i,r['business_area'],r['field_team'],r['name'],r['area_ha'],r['pointcloud_ha'],status,n,ha,pct,loc,err])
    temp.replace(p)
def reuse(by,d):
    for s,t in by.items():
        if valid(d,s,t):continue
        key=t['signature'];old=match.get(key)
        if old is None:continue
        source=tilefile(old,s);p=tilefile(d,s);tmp=p.with_suffix('.part.tif')
        if not source.is_file():continue
        shutil.copyfile(source,tmp);tmp.replace(p);record(d,t,'same grid, flight and borders',original_path=str(source))
def register(d,by):
    for s,t in by.items():match[t['signature']]=d
def area(i,shapes,cap,build):
    start=time.time();a=plan(i);g=shapes[i];spec=specs[i]
    assert hashlib.sha256(g.wkb).hexdigest()==a['geometry_digest'],f'boundary change OA {i}'
    d=dest(i);(d/'tiles').mkdir(exist_ok=True,parents=True)
    by=metadata(a['tiles']);assert len(by)==spec['tiles']
    work=workroot/str(i)
    def status(done,phase='tiles',**kw):
        cap.put(i,name=spec['name'],phase=phase,made=done,total=len(by),**kw)
    status(0,'checking')
    if i in (469,427) and (d/'restored.json').exists():assert all(valid(d,s,t) for s,t in by.items())
    with reuse_lock: reuse(by,d)
    if spec['grid_mpix']>80000:raise ValueError('Review very large raster envelope')
    run_tiles(i,by,d,work,cap,status)
    assert all(valid(d,s,t) for s,t in by.items())
    status(len(by),'waiting for mosaic')
    with cap.mosaic:
        status(len(by),'mosaic and readback')
        # Adopt a previously verified pilot only when its grid, file hash and receipts still match.
        if (d/'pilot.json').exists() and (d/'chm.tif').exists() and sha(d/'chm.tif')==read(d/'pilot.json')['sha256']:
            result=read(d/'pilot.json')
            result['verification']=verify(g,d/'chm.tif',len(by),result['mosaic'])
        else:
            result=assemble(i,g,by,d,work,fmt)
    with (d/'tiles.csv').open('w',newline='') as f:
        fields=['sheet','file','year','source','cells','bytes','sha256','zone','scratch_zone_tag','download_s','read_s','products_s']
        w=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');w.writeheader()
        for s in by:w.writerow(read(receipt(d,s)))
    state='complete' if result['verification']['inside_valid'] else 'no_data'
    j=dict(state=state,utc=now(),spec=spec,build=build,seconds=round(time.time()-start,2),buffer_m=100,border_m=20,
           format=fmt,plan_sha256=sha(R/'plans'/f'{i}.json'),**result)
    save(d/'run.json',j)
    if work.exists(): shutil.rmtree(work,ignore_errors=True)
    return j,d,by

def faib_deferrals(manifest):
    """Only defer whole untouched plans with verified FAIB canopy listings."""
    evidence = APP.parent / 'faib.json'
    if (R / 'INCLUDE_FAIB').exists() or not evidence.is_file():
        return set()
    if sha(evidence) != manifest['validation'].get('faib.json'):
        log('Ignoring unverified FAIB evidence')
        return set()
    result = set()
    for key, record in read(evidence)['areas'].items():
        i = int(key)
        if i not in specs or i in finished or dest(i).exists():
            continue
        if (record['name'] != specs[i]['name']
                or sha(R / 'plans' / f'{i}.json') != record['plan_sha256']):
            continue
        sheets = [t['sheet'] for t in plan(i)['tiles']]
        products = record['products']
        if (sheets and len(sheets) == len(products) == specs[i]['tiles']
                and set(sheets) == set(products)
                and all(p['bytes'] > 0 and '_bem_chm_' in p['member']
                        and p['member'].lower().endswith('.tif') for p in products.values())):
            result.add(i)
    return result


# Both areas share one set of CPUs, including downloads and GDAL.
WORKERS = 10
THREADS = 1
CPU_CEILING = 10


def bind_cpus(preferred=()):
    """Restrict this process and its descendants before starting any pools."""
    allowed = os.sched_getaffinity(0)
    if len(allowed) > CPU_CEILING:
        usage = psutil.cpu_percent(interval=1, percpu=True)
        physical = {}
        for c in sorted(allowed):
            p = Path(f'/sys/devices/system/cpu/cpu{c}/topology')
            key = tuple((p / n).read_text().strip() for n in ('physical_package_id', 'core_id'))
            physical.setdefault(key, []).append(c)
        ranked = sorted(physical.values(), key=lambda g: sum(usage[c] for c in g) / len(g))
        first = [min(g, key=lambda c: usage[c]) for g in ranked]
        preferred = list(preferred)
        if not set(preferred).issubset(allowed) or len(preferred) > WORKERS * THREADS:
            raise ValueError('Invalid paired CPU placement')
        allowed = set(list(dict.fromkeys(preferred + first))[:CPU_CEILING])
    if len(allowed) < WORKERS * THREADS or not set(preferred).issubset(allowed):
        raise RuntimeError('Insufficient CPUs for the paired worker groups')
    # Imported libraries may already have helper threads. Linux affinity is
    # per thread, so setting only the main thread would miss those helpers.
    for thread in psutil.Process().threads():
        try:
            os.sched_setaffinity(thread.id, allowed)
        except ProcessLookupError:
            continue
    if os.sched_getaffinity(0) != allowed or len(allowed) > CPU_CEILING:
        raise RuntimeError('Failed to apply PAVICS CPU budget')
    return sorted(allowed)


def cpus():
    ids = bind_cpus()
    return [','.join(map(str, ids[i:i+THREADS])) for i in range(0, WORKERS * THREADS, THREADS)]


class BudgetedCapacity(Capacity):
    """Retain host throttling and back off when other notebook work is busy."""

    def __init__(self, groups):
        from collections import deque

        ids = [int(c) for group in groups for c in group.split(',')]
        allowed = os.sched_getaffinity(0)
        if (len(groups) != WORKERS or any(len(g.split(',')) != THREADS for g in groups)
                or len(set(ids)) != WORKERS * THREADS or not set(ids).issubset(allowed)
                or len(allowed) > CPU_CEILING):
            raise ValueError('Worker groups exceed the PAVICS CPU budget')
        super().__init__(groups)
        self.history = deque()
        self.last_times = {}
        self.seconds = 0.0
        self.account_cores = 0.0

    def observe_account(self, clock, times):
        # Sample CPU-seconds of processes visible under this notebook UID.
        # A PID reuse or an exiting helper cannot make the counter go backwards.
        self.seconds += sum(max(0.0, v - self.last_times.get(k, v)) for k, v in times.items())
        self.last_times = times
        self.history.append((clock, self.seconds))
        while len(self.history) > 1 and self.history[1][0] <= clock - 60:
            self.history.popleft()
        start, initial = self.history[0]
        if clock - start >= 10:
            self.account_cores = (self.seconds - initial) / (clock - start)
        with self.lock:
            if self.account_cores >= 9.8:
                self.limit = min(self.limit, WORKERS - 1)
                self.low = 0
            if self.account_cores >= CPU_CEILING:
                self.hold = True
            self.stats.update(cpu_ceiling=CPU_CEILING, account_cores=round(self.account_cores, 2))

    def sample(self):
        super().sample()
        # Include CPU charged to exited Rust children. Retry a sample if a
        # child was reaped while enumerating processes to avoid counting it twice.
        parent = psutil.Process()
        for _ in range(3):
            before = parent.cpu_times()
            children = {}
            for child in parent.children():
                try:
                    used = child.cpu_times()
                    children[child.pid] = used.user + used.system
                except psutil.NoSuchProcess:
                    pass
            after = parent.cpu_times()
            if before[2:4] == after[2:4]:
                break
        else:
            return
        times = {'queue': sum(after[:4]) + sum(children.values())}
        for p in psutil.process_iter(['pid', 'create_time', 'uids', 'cpu_times']):
            if p.pid == parent.pid or p.pid in children:
                continue
            info = p.info
            if info['uids'] and info['uids'].real == os.getuid() and info['cpu_times']:
                used = info['cpu_times']
                times[(info['pid'], info['create_time'])] = used.user + used.system
        self.observe_account(time.monotonic(), times)


def remaining(priority):
    return [i for i, spec in specs.items()
            if (spec['business'] == PRIORITY_BUSINESS) == priority
            and i not in finished and i not in deferred]


def area_passes():
    # Finish both attempts in the priority group before opening other areas.
    # Rebuild the list after each pass so verified complete and no_data both drop out.
    for priority in (True, False):
        for attempt in range(2):
            pending = remaining(priority)
            if not pending:
                break
            yield attempt, pending


def batch(shapes,slots,build):
    cap=BudgetedCapacity(slots)
    cap.sample()
    running={}
    consecutive=0
    last=sampled=0
    last_metrics=0
    stop=None
    dirty=True
    def publish(phase):
        snapshot(phase,tuple(running))
    def tick():
        nonlocal last,last_metrics
        data=cap.view()
        first=data['areas'][0] if data['areas'] else {}
        status={**first,**data,'utc':now()}
        save(R/'live.json',status)
        last=time.monotonic()
        if last-last_metrics>=30:
            last_metrics=last
            event('pool',**{k:v for k,v in data.items() if k!='areas'},
                  areas={a['id']:[a['made'],a['total'],a['workers'],a['phase']] for a in data['areas']})
    try:
        with cf.ThreadPoolExecutor(MAX_AREAS,thread_name_prefix='area') as coordinators:
            for attempt, pending in area_passes():
                while pending or running:
                    clock=time.monotonic()
                    if clock-sampled>=2:
                        cap.sample()
                        sampled=clock
                    if (R/'PAUSE').exists(): stop='paused'
                    if cap.fault: stop='resource guard: '+cap.fault
                    space=cap.stats['free_GB']>=500
                    while pending and not stop and space and not cap.hold and len(running)<MAX_AREAS:
                        i=pending[0]
                        large=specs[i]['tiles']>SMALL or any(specs[k]['tiles']>SMALL for k in running)
                        if not cap.allow_next(running,large):break
                        if running and large:event('prefetch',id=i,assembling=list(running))
                        pending.pop(0)
                        problems.pop(i,None)
                        cap.put(i,name=specs[i]['name'],total=specs[i]['tiles'],made=0,phase='checking')
                        event('start',id=i)
                        log('area',i,specs[i])
                        running[i]=coordinators.submit(area,i,shapes,cap,build)
                        dirty=True
                    if dirty:
                        publish('draining' if stop else 'processing' if running or space else 'waiting for 500 GB free')
                    if dirty or clock-last>=5: tick()
                    dirty=False
                    if not running:
                        if stop: break
                        time.sleep(2)
                        dirty=True
                        continue
                    complete,_=cf.wait(list(running.values()),timeout=2,return_when=cf.FIRST_COMPLETED)
                    for i,f in list(running.items()):
                        if f not in complete: continue
                        running.pop(i)
                        dirty=True
                        cap.forget(i)
                        try:
                            j,d,by=f.result()
                        except Exception as exc:
                            traceback.print_exc()
                            problems[i]=str(exc)[:500] or type(exc).__name__
                            event('failed',id=i,error=problems[i],attempt=attempt+1)
                            consecutive+=1
                            if consecutive>=5: stop='repeated errors'
                        else:
                            consecutive=0
                            finished[i]=j
                            with reuse_lock: register(d,by)
                            event(j['state'],id=i,seconds=j['seconds'],ha=j['verification']['inside_valid_ha'])
                            log(j['state'],i,j['verification'])
                    if complete: publish('draining' if stop else 'processing')
                if stop: break
    finally:
        cap.close()
    tick()
    phase=stop or ('review failures' if problems else 'finished')
    publish(phase)
    log('queue',phase,len(finished),len(problems))

def release_hashes():
    paths=[B,C/'area_products_job.py',C/'area_rs_job.py',R/'sources.py',R/'outlines.py',
           APP/'canopy_only.py',APP/'production_tiles.py',APP/'checked_mosaic.py',APP/'shared_workers.py',APP/'parallel.py',APP/'return_store.py']
    return {p.name:sha(p) for p in paths}

def main():
    runlock=open(R/'queue.lock','a')
    try:fcntl.flock(runlock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    except BlockingIOError:raise SystemExit('Another run owns queue.lock')
    (R/'controller.pid').write_text(str(os.getpid()))
    start=now();log('start',start)
    assert not any(os.getenv(k) for k in ['QUANTIZE','DROP_OVERLAP','CELL_EDGE','NEIGHBOUR_CHM','EXACT','KILL_M','BEM_KILL_M','ALBERS_SHIFT','TM'])
    build=release_hashes()
    manifest=read(R/'engine.json')
    assert manifest['sha256']==build and manifest['release']==APP.parent.name,'Release manifest mismatch'
    assert manifest['format']==job.check_format(fmt),'Mosaic format mismatch'
    slots=cpus();assert slots
    event('queue_start',workers=slots,build=build)
    for f in (O/'status').glob('*/status.json'):
        prev=read(f)
        if prev['phase']=='complete':
            register(O/'products'/prev['folder'],metadata(read(f.parent/'plan.json')['tiles']))
    for i in specs:
        d=dest(i);f=d/'run.json';z=d/'chm.tif'
        if f.is_file() and z.is_file():
            j=read(f)
            if j['spec']==specs[i] and j['plan_sha256']==sha(R/'plans'/f'{i}.json') and z.stat().st_size==j['bytes'] and sha(z)==j['sha256']:
                finished[i]=j;register(d,metadata(plan(i)['tiles']))
    deferred.update(faib_deferrals(manifest))
    # A saved failure stays visible until that area's next attempt starts.
    if (R / 'summary.json').is_file():
        for key, issue in read(R / 'summary.json').get('issues', {}).items():
            i = int(key)
            if i in specs and i not in finished and i not in deferred:
                problems[i] = issue
    snapshot('checking boundaries')
    log('resumed',len(finished),'verified area records, worker groups',slots)
    batch(polygons(),slots,build)
if __name__=='__main__': main()
