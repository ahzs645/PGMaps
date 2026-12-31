"""Prepare co-located Sentinel-2 L2A plots. Run with a path for the source TIFF cache."""

import argparse
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import rasterio

from landscape import encode, sample, xy
from plumas import SITES

ROOT = Path(__file__).resolve().parents[2]
SPACING = 20
MISSING = -32768


def indices(data, offset, pixels):
    """Mean valid pixel ratios in each 20 m plot. Rows run south to north."""
    red, nir, swir1, swir2, scl, alpha = data.transpose(2, 0, 1).astype('f4')
    for band in (red, nir, swir1, swir2):
        band -= offset  # BOA_ADD_OFFSET for processing baseline 04.00 onwards
    valid = (alpha > 0) & np.isin(scl, [4, 5]) & (nir >= 0)
    for band in (red, swir1, swir2):
        valid &= (band >= 0) & (nir + band > 0)

    def aggregate(values):
        n = len(values) // pixels
        return values.reshape(n, pixels, n, pixels).sum(axis=(1, 3))

    support = aggregate(valid)
    channels = []
    for band in (red, swir1, swir2):
        ratios = np.divide(nir - band, nir + band, out=np.zeros_like(nir), where=valid)
        mean = aggregate(ratios) / np.maximum(support, 1)
        channels.append(np.where(support >= 0.8 * pixels**2, np.rint(1000 * mean), MISSING))
    return np.stack(channels, axis=-1)


def build(cache):
    cache.mkdir(exist_ok=True, parents=True)
    sources = json.loads(Path(__file__).with_name('sentinel-sources.json').read_text())
    for name, centre, radius in [
        *((key, value, 100) for key, value in SITES.items()),
        ('landscape', (-121.23, 39.975), 960),
        ('roadside', (-122.6456, 53.91042), 1000),
    ]:
        # Subsamples approximate pixel area, without claiming finer sensor resolution.
        step = 1 if radius == 100 else 2
        grid = xy(centre, np.arange(-radius + step / 2, radius, step))
        scenes = {}
        for key, spec in sources.items():
            if key.startswith('bc') != (name == 'roadside'):
                continue
            target = cache / (key + '.tif')
            url = spec['url']
            item = url.split('item=')[1].split('&')[0]
            stamp = item.split('_')[2]
            day = f'{stamp[:4]}-{stamp[4:6]}-{stamp[6:8]}'
            if name == 'landscape' and day == '2021-11-25':
                continue  # only used for the November flight comparison
            request = target.with_suffix('.tif.url')
            if not target.exists() or not request.exists() or request.read_text() != url:
                with urlopen(url, timeout=120) as response:
                    target.write_bytes(response.read())
                request.write_text(url)
            with rasterio.open(target) as src:
                values = indices(sample(src, grid), spec['offset'], SPACING // step)
            scenes[day] = {'item': item, 'data': encode(values, '<i2')}
            clear = values[values[:, :, 0] != MISSING]
            print(name, day, len(clear), clear.mean(axis=0).round() if len(clear) else 'masked')
        result = dict(centre=centre, size=radius * 2 // SPACING, spacing=SPACING, scenes=scenes)
        folder = 'dev-forestry' if name == 'roadside' else 'dev-lidar/change'
        path = ROOT / 'src/pages' / folder / f'{name}.sentinel.json'
        path.write_text(json.dumps(result, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    build(parser.parse_args().cache)
