"""Export the three extra.py screens from merged 1 m EPSG:3153 bands.

Lossless DEFLATE Float32, -9999 missing on every band. B1 and B2 are 0/1.
B1 1 = <10 m canopy patch, 25–10000 m² inclusive, 8-connected, wholly
inside known coverage. B2 1 = apex candidate >=5 m in a complete 5 m
diameter circular neighbourhood, first row-major cell per flat maximum.
B3 = Riley TRI in metres (complete 3x3). See extra.py for references.
"""

import numpy as np
import rasterio as rio
from scipy import ndimage as ndi


def export_layers(bem, chm, gt, dest):
    if bem.ndim != 2 or bem.shape != chm.shape or min(bem.shape) < 5:
        raise ValueError("Expected aligned BEM and CHM, at least 5x5")
    if (gt.a, gt.b, gt.d, gt.e) != (1, 0, 0, -1):
        raise ValueError("Expected 1 m north-up grid")
    h, w = bem.shape
    nd = -9999
    out = {}
    king = np.ones((3, 3), bool)
    with rio.open(
        dest,
        "w",
        driver="GTiff",
        crs="EPSG:3153",
        transform=gt,
        height=h,
        width=w,
        count=3,
        dtype="float32",
        nodata=nd,
        photometric="MINISBLACK",
        interleave="band",
        tiled=True,
        compress="deflate",
        predictor=3,
        zlevel=4,
        BIGTIFF="IF_SAFER",
    ) as ds:
        ok = np.isfinite(chm)
        labels, n = ndi.label(ok & (chm < 10), structure=king)
        sizes = np.bincount(labels.ravel(), minlength=n + 1)
        accept = (sizes >= 25) & (sizes <= 10000)
        accept[0] = False
        edge = ~ndi.binary_erosion(ok, structure=king, border_value=0)
        accept[labels[edge]] = False
        band = accept[labels].astype("f")
        band[~ok] = nd
        ds.write(band, 1)
        ds.set_band_description(
            1, "Gap candidate (<10 m, 25-10000 m2, enclosed): 1 yes, 0 other"
        )
        out.update(gap_count=int(accept.sum()), gap_m2=int((band == 1).sum()))
        del labels, sizes, accept, edge

        row, col = np.ogrid[-2:3, -2:3]
        disk = row**2 + col**2 <= 2.5**2
        supported = ndi.binary_erosion(ok, structure=disk, border_value=0)
        top = ndi.maximum_filter(np.where(ok, chm, -np.inf), footprint=disk)
        cand = supported & (chm >= 5) & (chm == top)
        labels, n = ndi.label(cand, structure=king)
        idx = np.flatnonzero(cand)
        first = np.unique(labels.ravel()[idx], return_index=True)[1]
        band.fill(0)
        band[~supported] = nd
        band.ravel()[idx[first]] = 1
        ds.write(band, 2)
        ds.set_band_description(
            2, "Treetop candidate (>=5 m, 5 m diameter): 1 apex, 0 other"
        )
        out.update(peak_count=int((band == 1).sum()))
        del ok, supported, top, cand, labels, idx, first

        centre = bem[1:-1, 1:-1]
        band.fill(nd)
        tri = band[1:-1, 1:-1]
        tri.fill(0)
        for y, x in ((0, 0), (0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1), (2, 2)):
            delta = bem[y : y + h - 2, x : x + w - 2] - centre
            tri += np.square(delta, out=delta)
        np.sqrt(tri, out=tri)
        tri[~np.isfinite(tri)] = nd
        ds.write(band, 3)
        ds.set_band_description(3, "Riley terrain ruggedness index (3x3), metres")
        ds.set_band_unit(3, "m")
        out.update(tri_valid=int((tri != nd).sum()))
    return out
