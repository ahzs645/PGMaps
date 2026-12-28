"""Build the shrub finder's examples (`/dev/forestry/shrub-finder`, docs/forestry-shrub-finder.md).

    pip install rasterio shapely requests
    python3 scripts/forestry/shrub-examples.py

Reads three open sources live and writes `public/data/forestry-shrubs/`:

- `plots.json`: every inventory polygon that could be measured, as height counts, so the page can score any rule.
- `<id>.png`: a few of those polygons, 1 m cells: red is height above ground (0.1 m steps, 255 = no reading),
  green is Sentinel-2 NDVI (0 to 1 as 0 to 250, in steps of 0.02), blue is 255 inside the polygon.

Sources: BC Vegetation Resources Inventory (DataBC, OGL-BC), HRDEM mosaic 1 m surface and ground models (NRCan,
OGL-Canada), Copernicus Sentinel-2 L2A (Earth Search). About two minutes.
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
import requests
from rasterio.enums import Resampling
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform_bounds, transform_geom
from rasterio.windows import from_bounds
from shapely.geometry import shape

OUT = Path(__file__).resolve().parents[2] / 'public' / 'data' / 'forestry-shrubs'
HRDEM = '/vsicurl/https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/{}-mosaic-1m-{}.tif'
# HRDEM's 500 km sheets by column and row, metres in EPSG:3979.
SHEET = 500_000
AREAS = {
    'Revelstoke': (-118.45, 50.8, -117.95, 51.2),
    'Golden': (-117.35, 51.2, -116.85, 51.5),
    'Squamish': (-123.2, 49.95, -122.8, 50.25),
}
PER_AREA = 130
LEAST_AREA, MOST_AREA = 30_000, 700_000
STEP, TOP = 0.25, 15
EDGES = np.r_[-1e9, np.arange(STEP, TOP + 0.01, STEP), 1e9]
GREEN = (0.4, 0.5, 0.6, 0.7, 0.8)
# Drawn on the page: some the rule gets right, some it does not, all from the held-out half (odd ids).
SHOWN = (18194209, 6309353, 8453457, 6309277, 9317029, 9316971, 18403565)


def inventory(box):
    """Polygons the inventory calls low (SL) or tall (ST) shrub with a recorded shrub cover."""
    answer = requests.get(
        'https://openmaps.gov.bc.ca/geo/pub/wfs',
        timeout=90,
        params={
            'service': 'WFS',
            'version': '2.0.0',
            'request': 'GetFeature',
            'typeNames': 'pub:WHSE_FOREST_VEGETATION.VEG_COMP_LYR_R1_POLY',
            'outputFormat': 'json',
            'srsName': 'EPSG:3005',
            'count': 3000,
            'CQL_FILTER': "BBOX(GEOMETRY,%f,%f,%f,%f,'EPSG:4326') AND SHRUB_CROWN_CLOSURE>=5 "
            "AND BCLCS_LEVEL_4 IN ('SL','ST')" % box,
        },
    )
    answer.raise_for_status()
    found = [f for f in answer.json()['features'] if LEAST_AREA < f['properties']['FEATURE_AREA_SQM'] < MOST_AREA]
    found.sort(key=lambda f: f['properties']['FEATURE_ID'])
    # An even step through the ids, so no one valley fills the sample; what the page shows is always in.
    kept = found[:: max(1, len(found) // PER_AREA)][:PER_AREA]
    ids = {f['properties']['FEATURE_ID'] for f in kept}
    return kept + [f for f in found if f['properties']['FEATURE_ID'] in SHOWN and f['properties']['FEATURE_ID'] not in ids]


def summer_scene(box):
    """The clearest July to September scene of 2019 to 2021 that covers the most of the box."""
    answer = requests.post(
        'https://earth-search.aws.element84.com/v1/search',
        timeout=60,
        json={
            'collections': ['sentinel-2-l2a'],
            'bbox': box,
            'datetime': '2019-07-15T00:00:00Z/2021-09-10T00:00:00Z',
            'limit': 100,
            'query': {'eo:cloud_cover': {'lt': 12}},
        },
    )
    answer.raise_for_status()
    items = [i for i in answer.json()['features'] if i['properties']['datetime'][5:7] in ('07', '08', '09')]

    def overlap(item):
        w, s, e, n = item['bbox']
        return max(0, min(box[2], e) - max(box[0], w)) * max(0, min(box[3], n) - max(box[1], s))

    return min(items, key=lambda i: (-round(overlap(i), 4), i['properties']['eo:cloud_cover']))


def ndvi_on(scene, like, transform, crs, bounds):
    bands = []
    for name in ('red', 'nir'):
        asset = scene['assets'][name]
        with rasterio.open('/vsicurl/' + asset['href']) as source:
            w, s, e, n = transform_bounds(crs, source.crs, *bounds)
            window = from_bounds(w - 30, s - 30, e + 30, n + 30, source.transform).round_offsets().round_lengths()
            raw = source.read(1, window=window, boundless=True, fill_value=0).astype('f4')
            out = np.full(like.shape, np.nan, 'f4')
            reproject(
                raw,
                out,
                src_transform=source.window_transform(window),
                src_crs=source.crs,
                dst_transform=transform,
                dst_crs=crs,
                resampling=Resampling.bilinear,
                src_nodata=0,
                dst_nodata=np.nan,
            )
        scale = asset['raster:bands'][0]
        # Earth Search lists the -0.1 offset even where it has already taken it off the pixels.
        applied = scene['properties'].get('earthsearch:boa_offset_applied')
        bands.append(out * scale['scale'] + (0 if applied else scale['offset']))
    red, nir = bands
    return (nir - red) / (nir + red)


def measure(job):
    area, scene, feature = job
    p = feature['properties']
    geometry = transform_geom('EPSG:3005', 'EPSG:3979', feature['geometry'])
    bounds = shape(geometry).bounds
    column, row = (int(bounds[0] // SHEET), int(bounds[1] // SHEET))
    if (int(bounds[2] // SHEET), int(bounds[3] // SHEET)) != (column, row):
        return 'across two HRDEM sheets'
    sheet = f'{column + 6}_{row + 3}'
    try:
        with (
            rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='3'),
            rasterio.open(HRDEM.format(sheet, 'dsm')) as surface,
            rasterio.open(HRDEM.format(sheet, 'dtm')) as ground,
        ):
            window = from_bounds(*bounds, surface.transform).round_offsets().round_lengths()
            height = (surface.read(1, window=window, masked=True) - ground.read(1, window=window, masked=True)).filled(
                np.nan
            )
            transform = surface.window_transform(window)
            ndvi = ndvi_on(scene, height, transform, surface.crs, bounds)
    except rasterio.errors.RasterioError as error:
        return str(error)[:120]
    inside = ~geometry_mask([geometry], height.shape, transform)
    read = inside & np.isfinite(height) & np.isfinite(ndvi)
    if read.sum() < 0.8 * inside.sum():
        return 'under 80% has laser heights'
    if p['FEATURE_ID'] in SHOWN:
        write_picture(p['FEATURE_ID'], height, ndvi, inside)
    counts = lambda mask: np.histogram(height[mask], EDGES)[0].tolist()  # noqa: E731
    centre = shape(transform_geom('EPSG:3005', 'EPSG:4326', feature['geometry'])).centroid
    return {
        'id': p['FEATURE_ID'],
        'area': area,
        'cover': p['BCLCS_LEVEL_4'],
        'lng': round(centre.x, 4),
        'lat': round(centre.y, 4),
        'recordedPercent': p['SHRUB_CROWN_CLOSURE'],
        'recordedHeightMeters': p['SHRUB_HEIGHT'],
        'herbPercent': p['HERB_COVER_PCT'],
        'treePercent': p['CROWN_CLOSURE'],
        'referenceYear': p['REFERENCE_YEAR'],
        'cells': int(read.sum()),
        # Cells by height, and by height among those at least as green as each of `greenSteps`.
        'heights': counts(read),
        'green': [counts(read & (ndvi >= least)) for least in GREEN],
    }


def write_picture(identity, height, ndvi, inside):
    tall = np.where(np.isfinite(height), np.clip(np.round(height * 10), 0, 254), 255).astype('u1')
    # NDVI in steps of 0.02: finer is only the smoothing between 10 m pixels, and doubles the file.
    green = np.where(np.isfinite(ndvi), np.clip(np.floor(ndvi * 50 + 1e-6) * 5, 0, 250), 0).astype('u1')
    mask = np.where(inside, 255, 0).astype('u1')
    tall[~inside] = green[~inside] = 0
    with rasterio.open(
        OUT / f'{identity}.png',
        'w',
        driver='PNG',
        width=height.shape[1],
        height=height.shape[0],
        count=3,
        dtype='uint8',
        transform=from_origin(0, 0, 1, 1),
        ZLEVEL=9,
    ) as out:
        for band, plane in enumerate((tall, green, mask), 1):
            out.write(plane, band)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    jobs, scenes = [], {}
    for area, box in AREAS.items():
        scene = summer_scene(box)
        scenes[area] = {'id': scene['id'], 'date': scene['properties']['datetime'][:10]}
        jobs += [(area, scene, feature) for feature in inventory(box)]
    with ThreadPoolExecutor(20) as pool:
        results = list(pool.map(measure, jobs))
    plots = sorted((r for r in results if isinstance(r, dict)), key=lambda r: r['id'])
    refused = {}
    for reason in (r for r in results if isinstance(r, str)):
        refused[reason] = refused.get(reason, 0) + 1
    missing = set(SHOWN) - {p['id'] for p in plots}
    if missing:
        sys.exit(f'These examples could not be measured: {sorted(missing)}')
    document = {
        'heightStepMeters': STEP,
        'greenSteps': GREEN,
        'examples': SHOWN,
        'scenes': scenes,
        'polygonsRead': len(jobs),
        'refused': refused,
        'plots': plots,
    }
    (OUT / 'plots.json').write_text(json.dumps(document, separators=(',', ':')) + '\n')
    print(f'{len(plots)} of {len(jobs)} polygons measured; refused: {refused}')
    for stray in OUT.glob('*.aux.xml'):
        stray.unlink()


if __name__ == '__main__':
    main()
