"""One pool shared by the area coordinators. Only the main thread publishes status."""
from checked_mosaic import *
from collections import Counter

SMALL = 64
MAX_AREAS = 2
TRANSFERS = 6
WINDOW = 24
LEAD_SECONDS = 240
MOSAIC_DECODES = 2
# Stop speculative work at this many bytes. Transfers already started can finish.
BUFFER_BYTES = 30_000_000_000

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
        self.started = {}
        self.buffered = Counter()
        self.peak_window = 0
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
            self.started.setdefault(i, time.monotonic())
            self.views[i]=dict(id=i,utc=now(),**info)

    def forget(self,i):
        with self.lock:
            assert not self.per_area[i] and not self.transfers[i]
            for demand in self.demand.values(): demand.pop(i,None)
            self.views.pop(i,None)
            self.started.pop(i,None)
            self.buffered.pop(i,None)
            self.scratch.pop(i,None)

    def view(self):
        with self.lock:
            items=[dict(v,workers=self.per_area[i],downloading=self.transfers[i]) for i,v in self.views.items()]
            return dict(areas=items,active=sum(self.per_area.values()),limit=self.limit,capacity=len(self.groups),
                        buffered_GB=round(sum(self.buffered.values())/1e9,2),
                        downloading_window=WINDOW,peak_window=self.peak_window,threads_per_worker=len(self.groups[0].split(',')) if self.groups and isinstance(self.groups[0],str) else 4,
                        fetching=sum(self.transfers.values()),peak_workers=self.peak,peak_transfers=self.peak_io,transfer_limit=TRANSFERS,
                        peak_compute_areas=self.peak_areas,held=self.hold,fault=self.fault,
                        ram_reserved_GiB=round(self.returns.reserved/2**30,2),
                        scratch_GB=round(sum(self.scratch.values())/1e9,2),**self.stats)

    def allow_next(self,running,large):
        with self.lock:
            if not running or not large:return True
            if len(running)!=1:return False
            lead=next(iter(running))
            v=self.views.get(lead,{})
            if v.get('phase')=='mosaic and readback':return True
            if not LEAD_SECONDS or v.get('phase')!='tiles':return False
            elapsed=time.monotonic()-self.started[lead]
            total, made, downloads=v['total'],v.get('made',0),v.get('downloads',0)
            # Products wait for neighbours and often finish in bursts. Estimate the
            # transfer tail separately, allowing half a wave for in-flight work.
            # A full backlog means processing, not the network, determines the tail.
            if downloads and downloads-made<WINDOW:
                transfer_tail=elapsed*(total-downloads+TRANSFERS/2)/downloads
                if transfer_tail<=LEAD_SECONDS:return True
            if not made:return False
            done=(made+max(made,v.get('decoded',0)))/2
            return elapsed*(total-done)/done <= LEAD_SECONDS

    def leader(self,i):
        # Coordinators register in admission order. Updating progress preserves that order.
        first=next(iter(self.views),i)
        if first!=i and max(self.views[first]['total'],self.views.get(i,{}).get('total',0))>SMALL:
            return self.views[first]
        return None

    def prefetch_only(self,i):
        return self.leader(i) is not None

    def window(self,i,ready_bytes):
        with self.lock:
            self.buffered[i]=ready_bytes
            lead=self.leader(i)
            if sum(self.buffered.values())>=BUFFER_BYTES:
                return 0 if lead else 12
            if lead and not LEAD_SECONDS:return TRANSFERS
            return WINDOW

    def submit(self,i,fn,*args,network=False,decoding=False):
        with self.lock:
            if self.fault: raise RuntimeError(self.fault)
            if self.hold:return None
            lead=self.leader(i)
            if lead:
                assembling=lead['phase']=='mosaic and readback'
                if network:
                    # Give an unfinished leader first use of the shared six connections.
                    if not assembling and lead.get('downloads',0)<lead['total'] and self.transfers[i]>=2:
                        return None
                elif (not assembling or not decoding or self.per_area[i]>=MOSAIC_DECODES
                      or self.stats.get('rss_GiB',0)>=64 or sum(self.scratch.values())>=160e9):
                    return None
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
            window=cap.window(i,sum(detail[k]['download_bytes'] for k in ready))
            while pos<len(needed) and len(net)+len(ready)<window:
                k=needed[pos]
                f=cap.submit(i,fetch,by[k],work/k,network=True)
                if f is None: break
                net[f]=k
                with cap.lock:cap.peak_window=max(cap.peak_window,len(net)+len(ready))
                pos+=1
            while True:
                s=next((s for s in todo if s in pending and s in decoded and all(k in decoded for k in by[s]['neighbours'])),None)
                # A prefetched tile may already be computable. Continue decoding
                # until the previous mosaic exits and allows product writes.
                with cap.lock:prefetch=cap.prefetch_only(i)
                if s is not None and not prefetch:
                    f=cap.submit(i,produce,by[s],work,d,detail[s],cap.returns)
                    if f is None: break
                    pending.remove(s)
                    active[f]=('tile',s)
                elif ready:
                    s=ready[0]
                    f=cap.submit(i,decode,by[s],by,work,s in left,cap.returns,decoding=True)
                    if f is None: break
                    ready.pop(0)
                    active[f]=('read',s)
                else: break
            if not active and not net:
                with cap.lock:
                    if not cap.hold and not cap.prefetch_only(i) and not ready and not sum(cap.per_area.values()) and not sum(cap.transfers.values()):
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
