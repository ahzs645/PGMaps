"""One pool shared by the area coordinators. Only the main thread publishes status."""
from checked_mosaic import *
from collections import Counter

SMALL = 64
MAX_AREAS = 2
TRANSFERS = 6

class Capacity:
    def __init__(self, groups):
        from return_store import ReturnStore
        self.returns = ReturnStore(RAM_BUDGET)
        self.groups = groups
        self.available = list(reversed(groups))
        self.limit = len(groups)
        self.high = self.low = 0
        self.hold = False
        self.fault = None
        self.lock = threading.RLock()
        self.stats = {}
        self.scratch = {}
        self.per_area = Counter()
        self.transfers = Counter()
        self.views = {}
        self.demand = {False:{},True:{}}
        self.peak = self.peak_io = self.peak_areas = 0
        self.pool = cf.ThreadPoolExecutor(len(groups), thread_name_prefix='chm')
        self.io = cf.ThreadPoolExecutor(TRANSFERS, thread_name_prefix='laz')
        self.mosaic = threading.Lock()

    def close(self):
        self.io.shutdown(wait=True)
        self.pool.shutdown(wait=True)

    def adjust(self,cpu,avail,rss,free):
        with self.lock:
            old = self.limit
            self.stats = dict(cpu=cpu,available_GiB=round(avail,1),rss_GiB=round(rss,1),free_GB=round(free/1e9))
            if rss>96 or free<140e9:
                self.fault = 'job RSS over 96 GiB' if rss>96 else 'less than 140 GB free'
            self.hold = bool(self.fault) or avail<64 or rss>=80 or cpu>96
            self.high = self.high+1 if cpu>90 or avail<100 or rss>76 else 0
            self.low = self.low+1 if cpu<80 and avail>128 and rss<64 else 0
            if self.high>=5:
                self.limit=max(1,self.limit-1)
                self.high=0
            if self.low>=5:
                self.limit=min(len(self.groups),self.limit+1)
                self.low=0
            return old != self.limit

    def sample(self):
        proc = psutil.Process()
        rss = proc.memory_info().rss + self.returns.reserved
        for child in proc.children(recursive=True):
            try: rss+=child.memory_info().rss
            except psutil.NoSuchProcess: pass
        changed=self.adjust(psutil.cpu_percent(),psutil.virtual_memory().available/2**30,
                            rss/2**30,shutil.disk_usage(R).free)
        if changed: event('worker_limit',limit=self.limit,**self.stats)

    def put(self,i,**info):
        with self.lock:
            self.views[i]=dict(id=i,utc=now(),**info)

    def forget(self,i):
        with self.lock:
            assert not self.per_area[i] and not self.transfers[i]
            for demand in self.demand.values(): demand.pop(i,None)
            self.views.pop(i,None)
            self.scratch.pop(i,None)

    def view(self):
        with self.lock:
            items=[dict(v,workers=self.per_area[i],downloading=self.transfers[i]) for i,v in self.views.items()]
            return dict(areas=items,active=sum(self.per_area.values()),limit=self.limit,capacity=len(self.groups),
                        fetching=sum(self.transfers.values()),peak_workers=self.peak,peak_transfers=self.peak_io,transfer_limit=TRANSFERS,
                        peak_compute_areas=self.peak_areas,held=self.hold,fault=self.fault,
                        ram_reserved_GiB=round(self.returns.reserved/2**30,2),
                        scratch_GB=round(sum(self.scratch.values())/1e9,2),**self.stats)

    def allow_next(self,running,large):
        # Admit a second coordinator for downloads only while a large pair is in final assembly.
        with self.lock:
            if not running or not large:return True
            return all(self.views.get(k,{}).get('phase')=='mosaic and readback' for k in running)
    def prefetch_only(self,i):
        return any(k!=i and v['phase']=='mosaic and readback' and
                   max(v['total'],self.views.get(i,{}).get('total',0))>SMALL for k,v in self.views.items())
    def submit(self,i,fn,*args,network=False):
        with self.lock:
            if self.fault: raise RuntimeError(self.fault)
            if self.hold or (not network and self.prefetch_only(i)): return None
            # Make room for a waiting peer. Idle capacity can be borrowed immediately.
            now_s=time.monotonic()
            demand=self.demand[network]
            demand[i]=now_s
            taken=self.transfers if network else self.per_area
            maximum=TRANSFERS if network else self.limit
            if maximum>1 and taken[i]>=(maximum+1)//2 and any(
                j!=i and now_s-t<1.25 and taken[j]<maximum//2 for j,t in demand.items()): return None
            if network:
                if sum(self.transfers.values())>=TRANSFERS or sum(self.scratch.values())>=210e9: return None
                cores=None
                pool,counts=self.io,self.transfers
            else:
                if sum(self.per_area.values())>=self.limit: return None
                cores=self.available.pop()
                args=(*args,cores)
                pool,counts=self.pool,self.per_area
            demand.pop(i,None)
            counts[i]+=1
            self.peak=max(self.peak,sum(self.per_area.values()))
            self.peak_io=max(self.peak_io,sum(self.transfers.values()))
            self.peak_areas=max(self.peak_areas,sum(v>0 for v in self.per_area.values()))
            def release():
                with self.lock:
                    counts[i]-=1
                    if cores is not None: self.available.append(cores)
            def call():
                try: return fn(*args)
                finally: release()
            try: return pool.submit(call)
            except BaseException:
                release()
                raise

def run_tiles(i,by,d,work,cap,progress):
    todo=sorted((s for s,t in by.items() if not valid(d,s,t)),key=lambda s:(-round(by[s]['grid'][1]/500),by[s]['grid'][0]))
    if not todo: return
    needed=list(dict.fromkeys(k for s in todo for k in [s,*by[s]['neighbours']]))
    work.mkdir(parents=True,exist_ok=True)
    for k in needed:
        (work/k).mkdir(exist_ok=True)
        if not (work/k/'source.laz').is_file(): (work/k/'download.ok').unlink(missing_ok=True)
    pending=set(todo)
    left=set(todo)
    detail,net,active,ready,decoded={},{},{},[],set()
    pos=0
    deadline=0
    done=len(by)-len(todo)
    try:
        while left:
            if cap.fault: raise RuntimeError(cap.fault)
            if time.monotonic()>=deadline:
                deadline=time.monotonic()+5
                used=0
                for k in decoded:
                    for name in ('r.ret','edge.border'):
                        try: used+=(work/k/name).stat().st_size
                        except FileNotFoundError: pass
                with cap.lock: cap.scratch[i]=used
                progress(done,downloads=len(detail),decoded=len(decoded))
            with cap.lock: prefetch=cap.prefetch_only(i)
            while pos<len(needed) and len(net)+len(ready)<(TRANSFERS if prefetch else 12):
                k=needed[pos]
                f=cap.submit(i,fetch,by[k],work/k,network=True)
                if f is None: break
                net[f]=k
                pos+=1
            while True:
                s=next((s for s in todo if s in pending and s in decoded and all(k in decoded for k in by[s]['neighbours'])),None)
                if s is not None:
                    f=cap.submit(i,produce,by[s],work,d,detail[s],cap.returns)
                    if f is None: break
                    pending.remove(s)
                    active[f]=('tile',s)
                elif ready:
                    s=ready[0]
                    f=cap.submit(i,decode,by[s],by,work,s in left,cap.returns)
                    if f is None: break
                    ready.pop(0)
                    active[f]=('read',s)
                else: break
            if not active and not net:
                with cap.lock:
                    if not cap.hold and not ready and not sum(cap.per_area.values()) and not sum(cap.transfers.values()):
                        ready_product=any(k in decoded and all(v in decoded for v in by[k]['neighbours']) for k in pending)
                        if not ready_product and pos==len(needed): raise RuntimeError('blocked dependencies')
                        if not ready_product and sum(cap.scratch.values())>=210e9 and cap.scratch.get(i,0)>=105e9: raise RuntimeError('scratch limit')
                time.sleep(.25)
                continue
            complete,_=cf.wait([*active,*net],timeout=.5,return_when=cf.FIRST_COMPLETED)
            for f in complete:
                if f in net:
                    s=net.pop(f)
                    detail[s]=f.result()
                    ready.append(s)
                    continue
                phase,s=active.pop(f)
                try: result=f.result()
                except Exception as e: raise RuntimeError(f'{phase} {s}: {e}') from e
                if phase=='read':
                    detail[s].update(result)
                    decoded.add(s)
                else:
                    left.remove(s)
                    done+=1
                    log(i,'tile',s,done,'/',len(by))
                    for k in [s,*by[s]['neighbours']]:
                        if not any(q in left for q in by[k]['neighbours']): (work/k/'edge.border').unlink(missing_ok=True)
                    progress(done,downloads=len(detail),decoded=len(decoded))
    finally:
        cf.wait([*active,*net])
        cap.returns.release_area(work)
        with cap.lock: cap.scratch.pop(i,None)
