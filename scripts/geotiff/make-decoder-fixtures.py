"""Small GeoTIFFs written by GDAL in the compressions PGMaps reads but does not write, for
`src/lib/geotiff/decoders.test.ts`: ZSTD with each predictor, LERC + ZSTD with NaN cells, and LZMA.

The cells are generated, not measured. Run from the repository root:

    python3 scripts/geotiff/make-decoder-fixtures.py
"""
import os

import numpy as np
import rasterio
from rasterio.transform import from_origin

OUT = 'src/lib/geotiff/fixtures'
W, H = 80, 72


def grid():
    r, c = np.mgrid[0:H, 0:W]
    heights = (700 + r * 0.25 + np.sin(c / 7.0) * 3).astype('float32')
    heights[(r - 30) ** 2 + (c - 40) ** 2 < 120] = np.nan
    classes = ((r // 9 + c // 11) % 6).astype('uint16')
    return heights, classes


def write(name, data, nodata, **options):
    profile = dict(driver='GTiff', width=W, height=H, count=1, dtype=data.dtype, crs='EPSG:3005',
                   transform=from_origin(1_200_000, 1_000_000, 1, 1), nodata=nodata,
                   tiled=True, blockxsize=32, blockysize=32, **options)
    with rasterio.open(os.path.join(OUT, name), 'w', **profile) as dst:
        dst.write(data, 1)


def main():
    os.makedirs(OUT, exist_ok=True)
    heights, classes = grid()
    write('zstd-float-p3.tif', heights, float('nan'), compress='zstd', predictor=3)
    write('zstd-uint16-p2.tif', classes, 65535, compress='zstd', predictor=2)
    write('lerc-zstd-float.tif', heights, float('nan'), compress='lerc_zstd', max_z_error=0.001)
    write('lerc-deflate-float.tif', heights, float('nan'), compress='lerc_deflate', max_z_error=0.001)
    write('lzma-float.tif', heights, float('nan'), compress='lzma')
    write('lzma-uint16-p2.tif', classes, 65535, compress='lzma', predictor=2)


if __name__ == '__main__':
    main()
