"""Cache the three dense areas outside products after the current controller drains."""
import concurrent.futures as futures
import fcntl
from pathlib import Path
import shutil
import sys
import time

trial = Path(__file__).resolve().parent
root = trial.parents[1]
base = root / 'releases/pipeline-qo7Klnu4'
assert __debug__ and root == Path.cwd() and trial.parent == root/'releases'
sys.path[:0] = [str(base/'app'), str(root)]
import parallel as queue
import production_tiles as pt

ids = (543, 364, 402)


def guard():
    assert (root/'PAUSE').read_text() == trial.name
    assert pt.read(root/'engine.json')['release'] == base.name
    assert pt.read(root/'engine.json')['sha256'] == queue.release_hashes()
    assert not (trial/'activated.json').exists()
    assert shutil.disk_usage(root).free > 650e9


def download():
    guard()
    items = []
    for i in ids:
        assert pt.read(pt.dest(i)/'run.json')['state'] == 'complete'
        for k,t in pt.metadata(pt.plan(i)['tiles']).items():
            ref = pt.read(pt.receipt(pt.dest(i),k))
            assert ref['source']=='rs_tile' and ref['returns']>100000000 and pt.valid(pt.dest(i),k,t)
            items.append((i,k,t,ref['download_bytes'],ref['returns']))
    assert len({t['filename'] for _,_,t,_,_ in items}) == len(items) == 59
    print(pt.now(), 'confirmed', len(items),sum(x[3] for x in items),sum(x[4] for x in items),flush=True)
    pt.event = lambda *a,**kw: print(pt.now(),a,kw,flush=True)
    def copy(row):
        i,k,t,size,n = row
        d = trial/'inputs'/str(i)/k
        d.mkdir(parents=True,exist_ok=True)
        assert (root/'PAUSE').read_text()==trial.name and shutil.disk_usage(root).free > 500e9
        info = pt.fetch(t,d)
        assert info['download_bytes'] == size and (d/'download.ok').read_text() == t['filename']
        return dict(i=i,key=k,returns=n,**info)
    with (root/'queue.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        guard()
        assert pt.read(root/'summary.json')['phase']=='paused'
        print(pt.now(),'controller paused',flush=True)
        with futures.ThreadPoolExecutor(max_workers=6) as pool:
            todo=[pool.submit(copy,row) for row in items]
            rows=[]
            for job in futures.as_completed(todo):
                rows.append(job.result())
                print(pt.now(),'cached',len(rows),rows[-1]['i'],rows[-1]['key'],flush=True)
        pt.save(trial/'inputs.json',rows)
        print(pt.now(),'all inputs ready',flush=True)


if __name__ == '__main__':
    download()
