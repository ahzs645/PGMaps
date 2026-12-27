"""Retrieve only the required Sentinel-2 windows and the pinned SEN2SRLite files."""

import hashlib
import io
import json
import os
import re
import time
import urllib.request
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

import numpy as np
# Rasterio defaults to its bundled certificates on import. Honour the host trust store.
if os.getenv("SSL_CERT_FILE"):
    os.environ.setdefault("CURL_CA_BUNDLE", os.environ["SSL_CERT_FILE"])
    os.environ.setdefault("GDAL_CURL_CA_BUNDLE", os.environ["SSL_CERT_FILE"])

import rasterio
from rasterio.windows import Window

BANDS = ('blue', 'green', 'red', 'rededge1', 'rededge2', 'rededge3', 'nir', 'nir08', 'swir16', 'swir22')
TEN_METRE = {'blue', 'green', 'red', 'nir', 'visual'}
CATALOG = 'https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a/items/'
COGS = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/'
REVISION = '469e9b3a049f9320ba66b3a39b9655dbd31480b3'
MODEL = f'https://huggingface.co/tacofoundation/SEN2SR/resolve/{REVISION}/SEN2SRLite/main/'


def validate(study):
    """Two adjacent BC squares. The 140 m patch halo must also align to the SWIR grid."""
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]*', study['slug']):
        raise ValueError('Use a lowercase slug with letters, digits and hyphens')
    for label in (study['place'], study['labels']['east'], study['labels']['west']):
        if not isinstance(label, str) or not label.strip():
            raise ValueError('Supply a place and two location labels')
    if not isinstance(study['note'], str):
        raise ValueError('Supply an observation note or an empty string')
    if study['epsg'] not in range(32607, 32612):
        raise ValueError('Use a WGS 84 UTM zone in BC (EPSG 32607 to 32611)')
    if any(type(study[k]) is not int or study[k] % 20 for k in ('west', 'north')):
        raise ValueError('West and north must be whole multiples of 20 metres')
    dates = []
    for item in (study['before'], study['after']):
        match = re.fullmatch(r'S2[ABC]_(\d{2}[A-Z]{3})_(\d{8})_\d+_L2A', item)
        if not match or int(match[1][:2]) != study['epsg'] % 100:
            raise ValueError(f'Invalid Earth Search L2A item or zone mismatch: {item}')
        dates.append(datetime.strptime(match[2], '%Y%m%d').date())
    if dates[0] >= dates[1] or study['before'].split('_')[1] != study['after'].split('_')[1]:
        raise ValueError('Use the same tile and put the earlier observation first')
    return dates


def download(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as response:
                return response.read()
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def save(path, data):
    """Publish a complete cache entry only after its read or computation succeeded."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    Path(f.name).replace(path)


def model_files(cache, offline):
    directory = cache / 'model' / REVISION
    for line in Path(__file__).with_name('model-files.sha256').read_text().splitlines():
        expected, name = line.split()
        path = directory / name
        if not path.exists() and offline:
            raise FileNotFoundError(f'Offline cache missing {path}')
        data = path.read_bytes() if path.exists() else download(MODEL + name)
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError(f'Checksum mismatch for {name}. Review the model source before retrying.')
        if not path.exists():
            save(path, data)
    return directory


def crop(item, band, study):
    asset = item['assets'][band]
    url = asset['href']
    if not url.startswith(COGS) or '/' + item['id'] + '/' not in url:
        raise ValueError(f'Unexpected Earth Search source for {band}')
    step = 10 if band in TEN_METRE else 20
    if band in BANDS and asset['raster:bands'][0]['scale'] != 0.0001:
        raise ValueError(f'Unexpected reflectance scale for {band}')
    if band == 'visual':
        pad_x, pad_y, width, height = 3000, 2000, 10000, 6000
    else:
        pad_x, pad_y, width, height = 140, 140, 4280, 2280
    origin = study['west'] - pad_x, study['north'] + pad_y
    with rasterio.open(url) as src:
        col, row = ~src.transform * origin
        window = Window(round(col), round(row), width // step, height // step)
        expected = rasterio.Affine(step, 0, origin[0], 0, -step, origin[1])
        if src.crs.to_epsg() != study['epsg'] or src.window_transform(window) != expected:
            raise ValueError(f'{band} is not aligned with the requested grid')
        if (window.col_off < 0 or window.row_off < 0 or
                window.col_off + window.width > src.width or window.row_off + window.height > src.height):
            raise ValueError(f'Study or context outside {item["id"]}')
        return src.read([1, 2, 3] if band == 'visual' else 1, window=window)


def scene(study, item_id, cache, offline):
    directory = cache / item_id
    metadata = directory / 'item.json'
    if not metadata.exists():
        if offline:
            raise FileNotFoundError(f'Offline cache missing {metadata}')
        save(metadata, download(CATALOG + item_id))
    item = json.loads(metadata.read_bytes())
    props = item['properties']
    # Earth Search has already applied the BOA offset to these COGs.
    if item['id'] != item_id or props.get('earthsearch:boa_offset_applied') is not True:
        raise ValueError(f'Expected harmonized Earth Search data for {item_id}')
    path = directory / '{epsg}-{west}-{north}.npz'.format(**study)
    if not path.exists():
        if offline:
            raise FileNotFoundError(f'Offline cache missing {path}')
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT=45,
                          GDAL_HTTP_MAX_RETRY=2, GDAL_HTTP_RETRY_DELAY=1):
            arrays = {}
            for band in (*BANDS, 'scl', 'visual'):
                print('Reading', item_id, band, flush=True)
                arrays[band] = crop(item, band, study)
        out = io.BytesIO()
        np.savez_compressed(out, **arrays)
        save(path, out.getvalue())
    with np.load(path, allow_pickle=False) as archive:
        arrays = dict(archive)
    for name in (*BANDS, 'scl', 'visual'):
        shape = (228, 428) if name in TEN_METRE else (114, 214)
        if arrays[name].shape != ((3, 600, 1000) if name == 'visual' else shape):
            raise ValueError(f'Wrong shape for {item_id} {name}')
        if name in BANDS and np.any(arrays[name] == 0):
            raise ValueError(f'Missing {name} pixels inside the model input. Choose a fully covered window.')
    return arrays
