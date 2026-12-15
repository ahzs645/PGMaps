# BCTS CHM only. Keep the tile ground model, stage and compress only canopy.
"""Bound the production mosaic's memory while retaining its grid and merge rules."""
from collections import OrderedDict
from contextlib import ExitStack
import math

import numpy as np
import rasterio
from rasterio.features import geometry_mask
from rasterio.shutil import copy as raster_copy
from rasterio.transform import from_origin
from rasterio.windows import Window, bounds, transform
from shapely import box, STRtree
from shapely.prepared import prep


def mosaic_in_windows(tiles, tif_dir, polygon, buffer_m, out, format_options, *, block=1024):
    area = polygon.buffer(buffer_m)
    lx, ly, ux, uy = area.bounds
    x0, y1 = math.floor(lx), math.ceil(uy)
    w, h = math.ceil(ux) - x0, y1 - math.floor(ly)
    affine = from_origin(x0, y1, 1, 1)
    stats = {'width': w, 'height': h, 'x0': x0, 'y1': y1,
             'cells_in_area': 0, 'chm_filled': 0}
    indexed, boxes = [], []
    for tile in tiles:
        path = tif_dir / f"{tile['sheet']}_bem_chm.tif"
        if not path.exists():
            continue
        with rasterio.open(path) as ds:
            if ds.res != (1, 1) or ds.crs.to_epsg() != 3153 or ds.count != 2:
                raise ValueError(f'Unexpected tile grid for {path.name}')
            x, y = ds.transform.c, ds.transform.f
            col, row = round(x - x0), round(y1 - y)
            if abs(x - x0 - col) > 1e-7 or abs(y1 - y - row) > 1e-7:
                raise ValueError(f'Unaligned tile {path.name}')
            boxes.append(box(*ds.bounds))
            indexed.append((path, row, col, ds.height, ds.width, tile['centre']))
    index = STRtree(boxes)
    prepared = prep(area)
    descriptions = ('Canopy height (m)',)
    names = ('chm',)
    staging = [out / f'.{name}-windows.tif' for name in names]
    cache = OrderedDict()
    profile = dict(driver='GTiff', count=1, width=w, height=h, transform=affine,
                   dtype='float32', crs='EPSG:3153', nodata=np.nan, tiled=True,
                   blockxsize=512, blockysize=512, bigtiff='YES',
                   compress='deflate', predictor=3, SPARSE_OK='YES')
    with ExitStack() as manager:
        dst = [manager.enter_context(rasterio.open(path, 'w', **profile)) for path in staging]
        manager.callback(lambda: [src.close() for src in cache.values()])
        for ds, description in zip(dst, descriptions):
            ds.set_band_description(1, description)
        for top in range(0, h, block):
            height = min(block, h - top)
            for left in range(0, w, block):
                width = min(block, w - left)
                window = Window(left, top, width, height)
                boundary = box(*bounds(window, affine))
                if not prepared.intersects(boundary):
                    continue
                outside = geometry_mask([area.__geo_interface__], out_shape=(height, width),
                                        transform=transform(window, affine))
                stats['cells_in_area'] += int((~outside).sum())
                hits = sorted(index.query(boundary).tolist())
                if not hits or outside.all():
                    continue
                shape = (height, width)
                chm = np.full(shape, np.nan, np.float32)
                for position in hits:
                    path, r0, c0, th, tw, (cx, cy) = indexed[position]
                    rs, cs = max(top, r0), max(left, c0)
                    re, ce = min(top + height, r0 + th), min(left + width, c0 + tw)
                    if re <= rs or ce <= cs:
                        continue
                    if position not in cache:
                        if len(cache) >= 32:
                            _, previous = cache.popitem(last=False)
                            previous.close()
                        cache[position] = rasterio.open(path)
                    cache.move_to_end(position)
                    source = Window(cs - c0, rs - r0, ce - cs, re - rs)
                    tc = cache[position].read(2, window=source)
                    rr = slice(rs - top, re - top)
                    cc = slice(cs - left, ce - left)
                    mc = chm[rr, cc]
                    np.fmax(mc, tc, out=mc)
                for name, ds, cells in zip(names, dst, (chm,)):
                    cells[outside] = np.nan
                    valid = int(np.isfinite(cells).sum())
                    stats[f'{name}_filled'] += valid
                    if valid:
                        ds.write(cells, 1, window=window)
    for name, stage in zip(names, staging):
        target = out / f'{name}.tif'
        target.unlink(missing_ok=True)
        raster_copy(stage, target, driver='COG', blocksize=512, overview_resampling='average',
                    bigtiff='IF_SAFER', **format_options)
        stage.unlink()
    return stats
