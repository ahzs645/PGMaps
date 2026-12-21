"""Produce an executed, read-only view of the private workspace for JupyterLab."""
import nbformat as nb
from nbclient import NotebookClient
from pathlib import Path
R=Path(__file__).resolve().parent
md=nb.v4.new_markdown_cell
code=nb.v4.new_code_cell
book=nb.v4.new_notebook(metadata={'kernelspec':{'display_name':'Python 3 (ipykernel)','language':'python','name':'python3'}})
book.cells=[
md("""# BCTS canopy height | British Columbia

Use **Run → Run All Cells** to refresh this view. The batch runs separately. Two areas can share a pool of ten single-thread Rust workers. The queue can use at most ten logical CPUs, including downloads and mosaic assembly. The rolling estimate covers processes visible under your account. Host CPU is the total for the shared machine. This notebook only reads results. Open [the full register](areas.csv) to look up an operating area ID and its CHM, or [the run guide](README.md) for restart instructions.

The [PGMaps LiDAR inventory](https://pgmaps.ahmadjalil.com/projects/bcts-operating-areas-lidar/) lists point-cloud footprints for 433 of 700 IDs, including two very small overlaps. A footprint can extend beyond the actual returns. Only a verified height inside the boundary counts as a new result. Earlier mosaics can cover multiple IDs."""),
code("""from pathlib import Path
from datetime import datetime, timezone
from IPython.display import display, Markdown
import json, csv, fcntl
import pandas as pd

root = Path('/notebook_dir/writable-workspace/bcts-bc-chm-2026-12-15')
def load(name):
    return json.loads((root / name).read_text())
def running():
    with (root / 'queue.lock').open('r') as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
        return False

summary, live = load('summary.json'), load('live.json')
areas = pd.read_csv(root / 'areas.csv', keep_default_na=False)
assert areas.oa_id.nunique() == len(areas) == 700
active = running() and summary['phase'] not in ('paused', 'finished', 'review failures')
stamp = datetime.now(timezone.utc).strftime('%d %B %Y · %H:%M UTC')
display(Markdown(f"### {'Running' if active else 'Stopped'} · {stamp}"))
print(f"{summary['verified']+summary['previous_ids']} of {summary['candidates']} operating areas have a CHM")
print(f"{summary['verified']} new CHMs verified  |  {summary['no_points_inside']} without cells inside  |  {summary['failures']} failed")
print(f"{summary['checked_tile_entries']:,} of {summary['planned_tile_entries']:,} tile entries in checked mosaics")
print(f"{summary['previous_ids']} IDs covered by earlier mosaics  |  {summary['pending']} pending, including active work")
if summary.get('priority_pending_ids'):
    print(f"Stuart - Nechako first  |  {len(summary['priority_pending_ids'])} pending including active work")
for i in summary.get('deferred_faib_ids', []):
    name = areas.loc[areas.oa_id == i, 'name'].item()
    print(f"OA-{i:04d} {name} deferred for full FAIB coverage")
if active and 'areas' in live:
    print(f"{live['active']} workers busy  |  limit {live['limit']} of {live['capacity']}  |  {live['threads_per_worker']} thread(s) per worker  |  {live['fetching']} downloads")
    if 'account_cores' in live:
        print(f"Estimated account use {live['account_cores']:.2f} cores  |  queue ceiling {live['cpu_ceiling']} logical CPUs")
    print(f"Host CPU {live['cpu']}%  |  job memory {live['rss_GiB']} GiB  |  peak {live['peak_workers']} workers")
    if live['held']:
        print('Waiting for resources', live.get('fault') or '')
    for a in live['areas']:
        print(f"OA-{a['id']:04d}  {a['name']}  /  {a['phase']}  /  {a['made']} of {a['total']} tiles  /  {a['workers']} workers  /  {a['downloading']} downloads")
elif active and live.get('id') is not None and live.get('id')==summary.get('active'):
    print(f"OA-{live['id']:04d}  {live['name']}  /  {live['phase']}  /  {live['made']} of {live['total']} tiles")
if summary['issues']:
    print(summary['issues'])"""),
md("""## Progress by business area

The counts refer to map IDs. **No cells** means the surveyed tile entries were processed and no valid canopy height fell inside the operating area. **FAIB** means all planned sheets have a published canopy product and the area is deferred. **Unlisted** means the map had no published overlap."""),
code("""labels = {'previous_Drive':'Earlier', 'previous_PAVICS':'Earlier', 'complete':'New CHM',
          'queued':'Waiting', 'ready_to_mosaic':'Waiting', 'active':'Active', 'failed':'Failed',
          'deferred_faib':'FAIB', 'no_data':'No cells', 'no_listed_point_cloud':'Unlisted'}
counts = pd.crosstab(areas.business_area, areas.status.map(labels))
counts = counts.reindex(columns=['Earlier','New CHM','Active','Waiting','FAIB','No cells','Failed','Unlisted'], fill_value=0)
counts['Total'] = counts.sum(axis=1)
counts.loc['All areas'] = counts.sum()
assert counts.at['All areas','Total'] == 700
display(counts.rename_axis(index='Business area', columns=None))"""),
md("""## Find an operating area

Enter a name, business area, field team or ID in **search**. A blank search shows the new results, active work and any exceptions. The CSV includes all 700 records. Valid hectares exclude the 100 m buffer."""),
code("""search = ''
if search.strip():
    matches = areas[['name','business_area','field_team']].apply(
        lambda column: column.str.contains(search.strip(), case=False, regex=False, na=False))
    chosen = areas[matches.any(axis=1) | (areas.oa_id.astype(str) == search.strip())]
else:
    chosen = areas[areas.status.isin(['complete','no_data','deferred_faib','active','failed','ready_to_mosaic'])]
display(chosen[['oa_id','name','field_team','status','listed_ha','valid_CHM_ha','valid_pct','location']].head(40).set_index('oa_id'))"""),
md("""## Preview a verified CHM

Set **oa_id** to a completed ID from this run. The image uses the PGMaps canopy ramp and a reduced resolution. Pale grey is no-data. Values above 40 m share the darkest colour. The GeoTIFF retains the original 1 m cells and heights in metres."""),
code("""oa_id = 469
from IPython.display import Image
import io, rasterio, numpy as np
from rasterio.enums import Resampling
from matplotlib.figure import Figure
from matplotlib.colors import LinearSegmentedColormap

def preview(i):
    folder = root / 'products' / f'OA-{int(i):04d}'
    record = folder / 'run.json'
    if not record.exists():
        print('See areas.csv for this ID’s current status or earlier location.')
        return
    job = json.loads(record.read_text())
    if job['state'] != 'complete':
        print('No valid CHM cells inside this area.')
        return
    with rasterio.open(folder / 'chm.tif') as ds:
        factor = min(1, 1150 / max(ds.shape))
        grid = ds.read(1, out_shape=tuple(max(1,round(x*factor)) for x in ds.shape), masked=True, resampling=Resampling.average)
        extent = [ds.bounds.left/1000, ds.bounds.right/1000, ds.bounds.bottom/1000, ds.bounds.top/1000]
    stops = [(0,(239,233,216)),(.06,(220,228,170)),(.2,(150,196,108)),(.42,(66,145,80)),(.68,(29,94,69)),(1,(10,40,46))]
    ramp = LinearSegmentedColormap.from_list('canopy', [(v,np.array(rgb)/255) for v,rgb in stops])
    ramp.set_bad('#eef1f4')
    fig = Figure(figsize=(8,5.3), layout='constrained')
    ax = fig.subplots()
    im = ax.imshow(grid, vmin=0, vmax=40, cmap=ramp, extent=extent, origin='upper', interpolation='nearest')
    ax.set_title(f"{job['spec']['name']}   ·   OA-{int(i):04d}   ·   {job['verification']['inside_valid_ha']:,.1f} ha with heights")
    ax.set_xlabel('BC Albers easting (km)')
    ax.set_ylabel('Northing (km)')
    fig.colorbar(im, ax=ax, label='Canopy height (m)', shrink=.85, extend='max')
    buf = io.BytesIO()
    fig.savefig(buf, format='png', dpi=115)
    display(Image(data=buf.getvalue()))
    print((folder / 'chm.tif').relative_to(root))
preview(oa_id)""")]
from textwrap import indent
nl = chr(10)
search_code = book.cells[-3].source.split(nl,1)[1]
plot_code = book.cells[-1].source.split(nl,1)[1].rsplit(nl+'preview(oa_id)',1)[0]
book.cells[1].source += nl*2 + 'def find_area(search):' + nl + indent(search_code, '    ') + nl*2 + plot_code
book.cells[-3].source = "search = ''  # Enter a name or ID and run this cell" + nl + 'find_area(str(search))'
book.cells[-1].source = 'oa_id = 469  # Enter a completed ID and run this cell' + nl + 'preview(oa_id)'
for c in book.cells:
    if c.cell_type=='code':c.metadata['jupyter']={'source_hidden':True}
book.cells[-1].metadata['jupyter']['source_hidden']=False
book.cells[-3].metadata['jupyter']['source_hidden']=False
NotebookClient(book,timeout=120,kernel_name='python3',resources={'metadata':{'path':str(R)}}).execute()
nb.validate(book)
assert any('image/png' in o.get('data',{}) for o in book.cells[-1].outputs)
tmp=R/'overview.tmp.ipynb'
nb.write(book,tmp)
tmp.replace(R/'BCTS-CHM.ipynb')
print('OK', len(book.cells), (R/'BCTS-CHM.ipynb').stat().st_size)
