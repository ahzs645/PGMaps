"""Compute native-grid product windows. Read one halo from the *joined* terrain."""

from pathlib import Path

import numpy as np
from osgeo import gdal

SLOPE = (20, 30, 35, 40, 50, 60, 85, 95)
HEIGHT = (5, 10, 15, 20, 25, 30, 35, 40)


def classes(values, breaks):
    result = np.ones(values.shape, dtype=np.uint8)
    # Eight ordered float32 comparisons, equal values stay in the lower class.
    # The boolean scratch plane is reused, avoiding a full intp search result.
    above = np.empty(values.shape, dtype=bool)
    for limit in breaks:
        np.greater(values, np.float32(limit), out=above)
        result += above
    result[~np.isfinite(values)] = 0
    return result


def terrain(bem, x, y, w, h):
    x0, y0 = max(0, x - 1), max(0, y - 1)
    width = min(bem.RasterXSize, x + w + 1) - x0
    height = min(bem.RasterYSize, y + h + 1) - y0
    a = bem.ReadAsArray(x0, y0, width, height)
    a[~np.isfinite(a)] = -9999
    mem = gdal.GetDriverByName("MEM").Create("", width, height, 1, gdal.GDT_Float32)
    gt = bem.GetGeoTransform()
    mem.SetGeoTransform((gt[0] + x0, 1, 0, gt[3] - y0, 0, -1))
    mem.SetProjection(bem.GetProjection())
    mem.GetRasterBand(1).SetNoDataValue(-9999)
    mem.GetRasterBand(1).WriteArray(a)
    return mem, (x - x0, y - y0, w, h)


def derive(source, action):
    mem, rect = source
    opts = (
        dict(azimuth=315, altitude=45)
        if action == "hillshade"
        else dict(slopeFormat="percent")
    )
    dst = gdal.DEMProcessing(
        "", mem, action, format="MEM", computeEdges=True, alg="Horn", **opts
    )
    out = dst.ReadAsArray(*rect)
    if action == "slope":
        out[out == dst.GetRasterBand(1).GetNoDataValue()] = np.nan
        np.round(out, 1, out=out)
    return out


class Products:
    """Bound each request to one native resolution window on matching project masters."""

    def __init__(self, folder):
        self.bem, self.chm = [
            gdal.Open(str(Path(folder) / (k + ".tif"))) for k in ("bem", "chm")
        ]
        self.shape = self.bem.RasterXSize, self.bem.RasterYSize
        self.gt = self.bem.GetGeoTransform()
        for ds in (self.bem, self.chm):
            if (
                (ds.RasterXSize, ds.RasterYSize) != self.shape
                or ds.GetGeoTransform() != self.gt
                or self.gt[1:3] != (1, 0)
                or self.gt[4:] != (0, -1)
                or ds.GetSpatialRef().GetAuthorityCode(None) != "3153"
                or ds.RasterCount != 1
                or ds.GetRasterBand(1).DataType != gdal.GDT_Float32
                or not np.isnan(ds.GetRasterBand(1).GetNoDataValue())
            ):
                raise ValueError(
                    "Expected aligned 1 m EPSG:3153 float32 masters with NaN gaps"
                )

    def window(self, x, y, w, h, *, shared=True, classify=classes):
        if (
            min(x, y) < 0
            or not (0 < w <= 2048 and 0 < h <= 2048)
            or x + w > self.shape[0]
            or y + h > self.shape[1]
        ):
            raise ValueError("Invalid master window")
        source = terrain(self.bem, x, y, w, h)
        slope = derive(source, "slope")
        shade = derive(source if shared else terrain(self.bem, x, y, w, h), "hillshade")
        return dict(
            slope_pct=slope,
            hillshade=shade,
            slope_class=classify(slope, SLOPE),
            chm_class=classify(self.chm.ReadAsArray(x, y, w, h), HEIGHT),
        )
