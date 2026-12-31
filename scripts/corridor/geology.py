"""Build the provincial bedrock overview from BC Geological Survey polygons.

Run /usr/bin/python3 scripts/corridor/geology.py /tmp/pgmaps-bedrock with
GDAL 3.10 and NumPy. Use a fresh cache for a fresh WFS snapshot. The drawing
is a cell-centre overview. Keep the exact point lookups in resources.py.

Contains information licensed under the Open Government Licence – British
Columbia. https://catalogue.data.gov.bc.ca/dataset/ef8476ed-b02d-4f5c-b778-0d44c9126144
"""

import argparse
import base64
import json
import math
import urllib.request
import zlib
from pathlib import Path

import numpy as np
from osgeo import gdal

gdal.UseExceptions()
DEST = Path(__file__).resolve().parents[2] / 'vendor/bcdatamapper/datascrapers/corridor/output/resources/geology/bedrock.json'
WFS = ('https://openmaps.gov.bc.ca/geo/pub/ows?service=WFS&version=2.0.0&request=GetFeature'
       '&outputFormat={fmt}&srsName=EPSG:3005&typeNames=pub:WHSE_MINERAL_TENURE.GEOL_BEDROCK_UNIT_POLY_SVW'
       '&count=3000&sortBy=OBJECTID&propertyName=OBJECTID,')
CLASSES = {'sedimentary rocks', 'intrusive rocks', 'volcanic rocks', 'metamorphic rocks', 'ultramafic rocks'}

# All corners on integer MapLibre tile coordinates. The grid and the map
# use the same normalised Web Mercator coordinates, growing south and east.
X, Y, SIZE = 928 / 8192, 2376 / 8192, 9 / 262144
WIDTH, HEIGHT = 2048, 1664
WORLD = math.tau * 6378137


def read(cache, file, fmt, fields, mib):
    path = cache / file
    limit = mib * 1024**2
    if not path.exists():
        with urllib.request.urlopen(WFS.format(fmt=fmt) + fields, timeout=120) as response:
            payload = response.read(limit + 1)
        if len(payload) > limit or not payload.startswith(b'PK' if fmt == 'SHAPE-ZIP' else b'{'):
            raise ValueError(f'Unexpected or oversized response for {file}')
        pending = path.with_suffix('.partial')
        pending.write_bytes(payload)
        pending.replace(path)
    if path.stat().st_size > limit:
        raise ValueError(f'Cache too large for {file}')
    return path


def overview(cache):
    fields = 'UNIT,ROCK_CLASS,ROCK_TYPE_DESCRIPTION,STRATIGRAPHIC_AGE_NAME'
    source = json.loads(read(cache, 'labels.json', 'json', fields, 4).read_bytes())
    records = {item['properties']['OBJECTID']: item['properties'] for item in source['features']}
    if len(records) != len(source['features']) or len(records) != int(source['numberMatched']) or len(records) < 2500:
        raise ValueError('Incomplete or duplicate bedrock unit metadata')
    if min(records) < 1 or max(records) > 65535:
        raise ValueError('Bedrock IDs no longer fit a 16-bit cell')
    if {p['ROCK_CLASS'] for p in records.values() if p['ROCK_CLASS']} != CLASSES:
        raise ValueError('Review the bedrock legend before replacing the map')

    path = read(cache, 'shapes.zip', 'SHAPE-ZIP', 'GEOMETRY', 32)
    shapes = gdal.VectorTranslate('', '/vsizip/' + str(path), format='Memory', srcSRS='EPSG:3005', dstSRS='EPSG:3857')
    layer = shapes.GetLayer()
    keys = {int(f.GetField('OBJECTID')): int(f.GetField('BEDROCK_UN')) for f in layer}
    if layer.GetFeatureCount() != len(keys) or keys != {k: p['BEDROCK_UNIT_ID'] for k, p in records.items()}:
        raise ValueError('Geometry and labels do not refer to the same bedrock units')

    left, top, step = WORLD * (X - 0.5), WORLD * (0.5 - Y), WORLD * SIZE
    west, east, south, north = layer.GetExtent()
    if not (left <= west < east <= left + WIDTH * step and top >= north > south >= top - HEIGHT * step):
        raise ValueError('Bedrock bounds have changed')
    grid = gdal.GetDriverByName('MEM').Create('', WIDTH, HEIGHT, 1, gdal.GDT_UInt16)
    grid.SetGeoTransform([left, step, 0, top, 0, -step])
    grid.SetSpatialRef(layer.GetSpatialRef())
    layer.ResetReading()
    gdal.RasterizeLayer(grid, [1], layer, options=['ATTRIBUTE=OBJECTID'])
    cells = grid.ReadAsArray()

    # Keep unclassified records transparent along with gaps. Retain the full
    # published unit label for every classified cell, including its age.
    units = [None] * (max(records) + 1)
    for i in np.unique(cells):
        if i and records[i]['ROCK_CLASS']:
            units[i] = [records[i]['ROCK_CLASS'], records[i]['UNIT'].strip()]
    cells[np.array([unit is None for unit in units])[cells]] = 0
    mapped = int(np.count_nonzero(cells))
    if not 1_500_000 < mapped < 1_650_000:
        raise ValueError('Review the change in coverage before replacing the map')
    print(len(records), 'source records,', sum(bool(u) for u in units), 'sampled units,', mapped, 'classified cells')
    packed = zlib.compress(cells.astype('<u2').tobytes(), level=9)
    return dict(asOf=source['timeStamp'][:10], x=X, y=Y, size=SIZE, width=WIDTH, height=HEIGHT,
                units=units, cells=base64.b64encode(packed).decode('ascii'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    cache = parser.parse_args().cache.resolve()
    cache.mkdir(parents=True, exist_ok=True)
    data = overview(cache)
    payload = (json.dumps(data, separators=(',', ':'), ensure_ascii=False, allow_nan=False) + '\n').encode()
    if len(payload) > 800_000:
        raise ValueError('Review the overview size before publishing')
    if not DEST.exists() or DEST.read_bytes() != payload:
        pending = DEST.with_suffix('.partial')
        pending.write_bytes(payload)
        pending.replace(DEST)
    print(DEST.name, len(payload), 'bytes', data['asOf'])


if __name__ == '__main__':
    main()
