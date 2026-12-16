"""Live console for BCTS CHM in this workspace. It never launches a run."""
import csv,fcntl,json,sys,time
from datetime import datetime,timezone
from pathlib import Path
R=Path(__file__).resolve().parent

def read(f):
    return json.loads((R/f).read_text())
def active():
    with (R/'queue.lock').open('r') as f:
        try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:return True
        return False
def display():
    s=read('summary.json');v=read('live.json');running=active()
    print('BCTS    /    1 m canopy height    /    '+datetime.now(timezone.utc).strftime('%d %b %Y   %H:%M UTC'))
    print('─'*78)
    phase=s['phase'] if running or s['phase'] in ('finished','paused','review failures','repeated errors') else 'stopped since last update'
    print(f"Queue   {phase.upper()}    |    {s['verified']} of {s['planned']} new IDs verified    |    {s['failures']} failed")
    print(f"Map     {s['verified']+s['previous_ids']} of {s['candidates']} IDs with a CHM    |    {s['no_points_inside']} with no cells inside")
    if s.get('priority_pending_ids'):
        print(f"First   Stuart - Nechako  |  {len(s['priority_pending_ids'])} pending including active work")
    for i in s.get('deferred_faib_ids', []):
        print(f"FAIB    OA-{i:04d} deferred with full published coverage")
    print(f"Tiles   {s['checked_tile_entries']:,} of {s['planned_tile_entries']:,} in checked area mosaics")
    if running and phase not in ('paused', 'finished', 'review failures') and 'areas' in v:
        print()
        print(f"Pool    {v['active']} computing  |  limit {v['limit']}/{v['capacity']} x {v.get('threads_per_worker',4)} threads  |  {v['fetching']}/{v.get('transfer_limit',6)} downloads  |  peak {v['peak_workers']} workers")
        if 'account_cores' in v:
            print(f"        Estimated account use {v['account_cores']:.2f} cores  |  queue ceiling {v['cpu_ceiling']} logical CPUs")
        print(f"        Host CPU {v['cpu']}%  |  job memory {v['rss_GiB']} GiB  |  {v['utc'][11:19]} UTC")
        if v['held']: print('        Admissions held for resource pressure', v.get('fault') or '')
        for a in v['areas']:
            print(f"OA-{a['id']:04d} {a['name']:<25.25} {a['phase']:<21} {a['made']:>4}/{a['total']:<4} tiles  {a['workers']} workers  {a['downloading']} fetching")
    elif running and s.get('active') is not None and s.get('active')==v.get('id'):
        print(f"\nNow     OA-{v['id']:04d}   {v['name']}   /   {v['phase']}    {v['made']}/{v['total']} tiles")
        print(f"        Last worker update {v['utc'][:19].replace('T',' ')} UTC")
        if 'decoded' in v:print(f"        Downloaded {v['downloads']}    Decoded {v['decoded']}    Active workers {v['active']} of {v['limit']}")
    print('\nRecent results                                  Valid CHM inside area (ha)')
    for i,name,state,ha in s['most_recent'][::-1]:
        print(f"  {i:>4}  {name[:33]:33}   {state:10}    {ha:>13,.4f}")
    if s.get('issues'):
        print('\nReview')
        for i,err in list(s['issues'].items())[-3:]:print(' ',i,str(err)[:95])
    print('\nOpen areas.csv for all 700 IDs and output locations. See README.md for restart.')
    if '--watch' in sys.argv and running:print('Refreshes every 30 seconds. Ctrl+C closes this view and leaves the queue running.')
    return running
if __name__=='__main__':
    try:
        while True:
            if '--watch' in sys.argv:print(chr(27)+'[2J'+chr(27)+'[H',end='')
            if not display() or '--watch' not in sys.argv:break
            time.sleep(30)
    except KeyboardInterrupt:pass
