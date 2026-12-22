"""How bright closed, near-pure BC stands are in summer Sentinel-2 images, by species (README.md).

    pip install rasterio shapely requests numpy
    python3 scripts/forestry/tree-tone/satellite.py tones.json

Reads the BC Vegetation Resources Inventory (DataBC, OGL-BC) and Copernicus Sentinel-2 L2A (Earth Search) live and
writes one row a stand: area, species, and the median red, green and blue surface reflectance. About a minute.
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
import requests
from affine import Affine
from rasterio.features import geometry_mask
from rasterio.warp import transform_bounds, transform_geom
from rasterio.windows import Window, from_bounds
from shapely.geometry import mapping, shape

AREAS = {
    'Prince George': (-122.9, 53.75, -122.3, 54.05),
    'Revelstoke': (-118.45, 50.85, -117.95, 51.2),
    'Kamloops': (-120.9, 50.55, -120.3, 50.9),
    'Cranbrook': (-116.3, 49.3, -115.7, 49.65),
    'Fort Nelson': (-123.2, 58.6, -122.4, 58.95),
    'Fraser Valley': (-122.3, 49.15, -121.7, 49.45),
    'Vancouver Island': (-124.9, 49.2, -124.3, 49.6),
    'Terrace': (-128.8, 54.35, -128.2, 54.65),
}
# The road view's species (`TREE_SPECIES_IDS`) by inventory code.
SPECIES = {
    'spruce': ('SX', 'SE', 'SW'),
    'pine': ('PL', 'PLI'),
    'douglasFir': ('FD', 'FDI'),
    'fir': ('BL',),
    'westernRedcedar': ('CW',),
    'hemlock': ('HW',),
    'aspen': ('AT',),
    'birch': ('EP',),
    'blackSpruce': ('SB',),
    'cottonwood': ('ACT', 'AC', 'ACB'),
    'westernLarch': ('LW',),
    'ponderosaPine': ('PY',),
    'sitkaSpruce': ('SS',),
    'yellowCedar': ('YC',),
    'redAlder': ('DR',),
    'bigleafMaple': ('MB',),
}
# Naturally short or open: held to a lower height and closure, or none would be left.
OPEN = {'blackSpruce', 'ponderosaPine'}
PER_AREA = 25
# Metres taken off a stand's edge, and the fewest vegetated 10 m pixels left inside.
EDGE, LEAST_PIXELS = 20, 150
VEGETATION = 4


def stands(box, species):
    """Stands at least 80% one species, closed and tall enough that little ground shows."""
    closure, height = (35, 9) if species in OPEN else (50, 14)
    codes = ','.join(f"'{code}'" for code in SPECIES[species])
    answer = requests.get(
        'https://openmaps.gov.bc.ca/geo/pub/wfs',
        timeout=90,
        params={
            'service': 'WFS',
            'version': '2.0.0',
            'request': 'GetFeature',
            'typeNames': 'pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY',
            'outputFormat': 'json',
            'srsName': 'EPSG:4326',
            'count': 400,
            'CQL_FILTER': "BBOX(GEOMETRY,%f,%f,%f,%f,'EPSG:4326')" % box
            + f' AND SPECIES_CD_1 IN ({codes}) AND SPECIES_PCT_1>=80 AND CROWN_CLOSURE>={closure}'
            + f' AND PROJ_HEIGHT_1>={height} AND FEATURE_AREA_SQM>30000 AND FEATURE_AREA_SQM<900000',
        },
    )
    answer.raise_for_status()
    found = sorted(answer.json()['features'], key=lambda f: f['properties']['FEATURE_ID'])
    return found[:: max(1, len(found) // PER_AREA)][:PER_AREA]


def summer_scene(box):
    """The clearest July or August scene of 2023 to 2025 that covers the most of the box."""
    answer = requests.post(
        'https://earth-search.aws.element84.com/v1/search',
        timeout=60,
        json={
            'collections': ['sentinel-2-l2a'],
            'bbox': box,
            'datetime': '2023-07-01T00:00:00Z/2025-08-31T00:00:00Z',
            'limit': 100,
            'query': {'eo:cloud_cover': {'lt': 12}},
        },
    )
    answer.raise_for_status()
    items = [i for i in answer.json()['features'] if i['properties']['datetime'][5:7] in ('07', '08')]

    def overlap(item):
        w, s, e, n = item['bbox']
        return max(0, min(box[2], e) - max(box[0], w)) * max(0, min(box[3], n) - max(box[1], s))

    return min(items, key=lambda i: (-round(overlap(i), 3), i['properties']['eo:cloud_cover']))


def read(scene, name, box):
    asset = scene['assets'][name]
    with rasterio.open('/vsicurl/' + asset['href']) as source:
        window = from_bounds(*transform_bounds('EPSG:4326', source.crs, *box), source.transform)
        window = window.round_offsets().round_lengths().intersection(Window(0, 0, source.width, source.height))
        if name == 'scl':
            # Classes come at 20 m: doubled onto the 10 m bands.
            shape_10m = (int(window.height) * 2, int(window.width) * 2)
            return source.read(1, window=window, out_shape=shape_10m), None, source.crs
        scale = asset['raster:bands'][0]
        # Earth Search lists the -0.1 offset even where it has already taken it off the pixels.
        applied = scene['properties'].get('earthsearch:boa_offset_applied')
        values = source.read(1, window=window).astype('f4') * scale['scale'] + (0 if applied else scale['offset'])
        return values, source.window_transform(window), source.crs


def measure(job):
    area, box = job
    scene = summer_scene(box)
    with ThreadPoolExecutor(8) as pool:
        found = dict(zip(SPECIES, pool.map(lambda species: stands(box, species), SPECIES)))
        (red, transform, crs), (green, *_), (blue, *_), (classes, *_) = pool.map(
            lambda name: read(scene, name, box), ('red', 'green', 'blue', 'scl')
        )
    height = min(band.shape[0] for band in (red, classes))
    width = min(band.shape[1] for band in (red, classes))
    rows = []
    for species, features in found.items():
        for feature in features:
            inner = shape(transform_geom('EPSG:4326', crs, feature['geometry'])).buffer(-EDGE)
            if inner.is_empty:
                continue
            left, top = ~transform * (inner.bounds[0], inner.bounds[3])
            right, bottom = ~transform * (inner.bounds[2], inner.bounds[1])
            c0, r0, c1, r1 = max(0, int(left)), max(0, int(top)), min(width, int(right) + 1), min(height, int(bottom) + 1)
            if c1 - c0 < 3 or r1 - r0 < 3:
                continue
            here = np.s_[r0:r1, c0:c1]
            inside = ~geometry_mask([mapping(inner)], (r1 - r0, c1 - c0), transform * Affine.translation(c0, r0))
            inside &= classes[here] == VEGETATION
            if inside.sum() < LEAST_PIXELS:
                continue
            rgb = [round(float(np.median(band[here][inside])), 5) for band in (red, green, blue)]
            rows.append({'area': area, 'species': species, 'id': feature['properties']['FEATURE_ID'], 'rgb': rgb})
    print(area, scene['id'], len(rows), 'stands', file=sys.stderr)
    return rows


if __name__ == '__main__':
    with (
        rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='3'),
        ThreadPoolExecutor(4) as areas,
    ):
        measured = sum(areas.map(measure, AREAS.items()), [])
    with open(sys.argv[1] if len(sys.argv) > 1 else 'tones.json', 'w') as out:
        json.dump(measured, out)
