import concurrent.futures, hashlib, json, pathlib, time, urllib.request, zipfile

ROOT = pathlib.Path(__file__).parent
(ROOT/'vexp').mkdir(parents=True, exist_ok=True)
BASE = 'https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/'
tasks = []
for kind, folder in [('np', 'non_psp/publish_province/'), ('psp', 'psp/')]:
    for name in ['faib_header.csv', 'faib_sample_byvisit.csv', 'faib_compiled_smries.csv', 'faib_plot_header.csv']:
        tasks.append((BASE + folder + name, ROOT / 'plots' / f'{kind}_{name}'))
tasks += [
    (BASE + 'non_psp/non_PSP_data_dictionary_2026Apr20.xlsx', ROOT / 'plots' / 'non_PSP_data_dictionary_2026Apr20.xlsx'),
    (BASE + 'psp/PSP_data_dictionary_2026Apr20.xlsx', ROOT / 'plots' / 'PSP_data_dictionary_2026Apr20.xlsx'),
]

def fetch(task):
    url, path = task
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=60) as response, path.with_suffix(path.suffix+'.part').open('wb') as out:
                    while chunk := response.read(1024*1024): out.write(chunk)
                path.with_suffix(path.suffix+'.part').replace(path)
                break
            except Exception:
                if attempt == 2: raise
    record = dict(url=url, path=str(path), bytes=path.stat().st_size, sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    print(json.dumps(record), flush=True)
    return record

with concurrent.futures.ThreadPoolExecutor(4) as pool:
    records = list(pool.map(fetch, tasks))
index = ROOT/'faib-product-index.zip'
records.append(fetch(('https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip', index)))
(ROOT/'input-manifest.json').write_text(json.dumps(records, indent=2))
with zipfile.ZipFile(index) as z:
    out = ROOT/'faib'/'index'
    out.mkdir(parents=True, exist_ok=True)
    for name in z.namelist():
        if name.lower().endswith(('.shp','.shx','.dbf','.prj','.cpg')):
            (out/pathlib.Path(name).name).write_bytes(z.read(name))
print('done', flush=True)
